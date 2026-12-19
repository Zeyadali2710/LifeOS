"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { checklistInput, foodInput, scheduleInput, targetsInput } from "@/lib/gym";
import { calendarById } from "./calendar/calendars";
import { db } from "./db/client";
import { auditLog, foodEntries, gymSessions, settings } from "./db/schema";
import { estimateFood, scheduleProgram, START_KEY, unbookProgram, CALENDAR_KEY, MACROS_KEY, TARGET_KEY, type FoodEstimate } from "./gym";
import { log } from "./log";
import { requireOwner } from "./session";

type Result = { ok: true } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const issue = (e: z.ZodError) => e.issues[0]?.message ?? "Check the entered values.";
const audit = (action: string, target: string | null, metadata: Record<string, unknown> = {}) => db().insert(auditLog).values({ actor: "owner", action, target, metadata });
const done = (): Result => { revalidatePath("/gym"); return { ok: true }; };

export async function saveChecklistAction(raw: unknown): Promise<Result> {
  await requireOwner();
  const p = checklistInput.safeParse(raw);
  if (!p.success) return fail(issue(p.error));
  const { date, items, notes, completed } = p.data;
  await db().transaction(async (tx) => {
    // Keep the first completion time when re-saving a finished session.
    const [prev] = await tx.select({ at: gymSessions.completedAt }).from(gymSessions).where(eq(gymSessions.date, date));
    const completedAt = completed ? prev?.at ?? new Date() : null;
    await tx.insert(gymSessions).values({ date, items, notes, completedAt })
      .onConflictDoUpdate({ target: gymSessions.date, set: { items, notes, completedAt, updatedAt: new Date() } });
    await tx.insert(auditLog).values({ actor: "owner", action: "gym.session.save", target: date, metadata: { completed } });
  });
  return done();
}

export async function estimateFoodAction(photo: unknown, note: unknown): Promise<{ ok: true; estimate: FoodEstimate } | { ok: false; error: string }> {
  await requireOwner();
  const p = foodInput.shape.photo.unwrap().safeParse(photo);
  if (!p.success) return fail("Unsupported photo. Try another picture.");
  try {
    const estimate = await estimateFood(p.data.slice(p.data.indexOf(",") + 1), typeof note === "string" ? note : "");
    if (!estimate) return fail("Calorie estimates need the Anthropic API key on the server. Enter the food by hand for now.");
    return { ok: true, estimate };
  } catch (err) {
    log.warn({ err }, "food estimate failed");
    return fail("Couldn't estimate that photo. Try again or enter it by hand.");
  }
}

export async function addFoodAction(raw: unknown): Promise<Result> {
  await requireOwner();
  const p = foodInput.safeParse(raw);
  if (!p.success) return fail(issue(p.error));
  const [row] = await db().insert(foodEntries).values(p.data).returning({ id: foodEntries.id });
  await audit("gym.food.add", row!.id, { calories: p.data.calories });
  return done();
}

export async function deleteFoodAction(id: unknown): Promise<Result> {
  await requireOwner();
  const p = z.uuid().safeParse(id);
  if (!p.success) return fail("Unknown entry.");
  const [row] = await db().delete(foodEntries).where(eq(foodEntries.id, p.data)).returning({ id: foodEntries.id });
  if (!row) return fail("That entry no longer exists.");
  await audit("gym.food.delete", row.id);
  return done();
}

export async function saveTargetsAction(raw: unknown): Promise<Result> {
  await requireOwner();
  const p = targetsInput.safeParse(raw);
  if (!p.success) return fail(issue(p.error));
  const { calories, ...macros } = p.data;
  await db().transaction(async (tx) => {
    for (const [key, value] of [[TARGET_KEY, calories], [MACROS_KEY, macros]] as const) {
      await tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
    }
    await tx.insert(auditLog).values({ actor: "owner", action: "gym.target", target: null, metadata: p.data });
  });
  return done();
}

/** Sets the program start and books 9am sessions on every remaining training day (rest days skipped). Idempotent. */
export async function scheduleProgramAction(raw: unknown): Promise<{ ok: true; created: number; failed: number } | { ok: false; error: string }> {
  await requireOwner();
  const p = scheduleInput.safeParse(raw);
  if (!p.success) return fail(issue(p.error));
  if (!(await calendarById(db(), p.data.calendarId))) return fail("That calendar no longer exists.");
  // A new start date or calendar replaces the old booking: clear its future events first so nothing is doubled.
  const [prevStart, prevCal] = await Promise.all([START_KEY, CALENDAR_KEY].map(async (key) => (await db().select({ v: settings.value }).from(settings).where(eq(settings.key, key)))[0]?.v));
  if (typeof prevStart === "string" && (prevStart !== p.data.start || prevCal !== p.data.calendarId)) {
    if (await unbookProgram(db(), prevStart, new Date())) return fail("Couldn't remove every session from the old booking. Try again.");
  }
  for (const [key, value] of [[START_KEY, p.data.start], [CALENDAR_KEY, p.data.calendarId]] as const) {
    await db().insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  }
  await audit("gym.schedule", p.data.calendarId, { start: p.data.start });
  const r = await scheduleProgram(db(), p.data.start, p.data.calendarId, new Date());
  revalidatePath("/gym");
  return { ok: true, ...r };
}
