import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { and, asc, eq, gt, inArray, like, sql } from "drizzle-orm";
import { z } from "zod";
import { addDays, defaultChecklist, PROGRAM, PROGRAM_DAYS, programDay, REST_NOTE, suggestMacros, workoutTitle, type ChecklistItem, type Macros, type ProgramDay, type Targets } from "@/lib/gym";
import { sydneyYmd } from "@/lib/project-rules";
import type { CalendarDTO } from "@/lib/calendar-types";
import { createEvent, deleteEvent } from "./calendar/events";
import { providerFor } from "./calendar/providers";
import { pickDefaultCalendar, writableCalendars } from "./calendar/queries";
import type { DB } from "./db/client";
import { calendarEvents, foodEntries, gymSessions, settings } from "./db/schema";
import { env } from "./env";
import { sydneyInstant } from "./time";

export const START_KEY = "gym.program_start";
export const TARGET_KEY = "gym.calorie_target";
export const CALENDAR_KEY = "gym.calendar_id";
export const MACROS_KEY = "gym.macro_targets";
export const DEFAULT_TARGET = 2500;
export const FOOD_MODEL = "claude-haiku-5-5";

export type GymDay = { date: string; program: ProgramDay | null; completed: boolean; done: number; total: number; calories: number };
export type FoodEntry = { id: string; description: string; calories: number; protein: number | null; carbs: number | null; fat: number | null; photo: string | null; at: string };
export type GymData = {
  today: string;
  month: string; // YYYY-MM
  start: string | null;
  targets: Targets;
  days: GymDay[];
  selected: { date: string; program: ProgramDay | null; title: string; rest: string | null; items: ChecklistItem[]; notes: string; completed: boolean; saved: boolean };
  food: FoodEntry[];
  calendars: CalendarDTO[];
  defaultCalendar: string | null;
};

async function setting<T>(h: DB, key: string): Promise<T | null> {
  const [r] = await h.select({ v: settings.value }).from(settings).where(eq(settings.key, key));
  return (r?.v as T | undefined) ?? null;
}

export async function loadGym(h: DB, now: Date, opts: { month?: string; date?: string } = {}): Promise<GymData> {
  const today = sydneyYmd(now);
  const date = opts.date ?? today;
  const month = opts.month ?? date.slice(0, 7);
  const [start, target, macros, sessions, totals, food, session, calendars, defaultCalendar] = await Promise.all([
    setting<string>(h, START_KEY),
    setting<number>(h, TARGET_KEY),
    setting<Macros>(h, MACROS_KEY),
    h.select().from(gymSessions).where(like(gymSessions.date, `${month}-%`)),
    h.select({ date: foodEntries.date, kcal: sql<number>`sum(${foodEntries.calories})::int` }).from(foodEntries).where(like(foodEntries.date, `${month}-%`)).groupBy(foodEntries.date),
    h.select().from(foodEntries).where(eq(foodEntries.date, date)).orderBy(asc(foodEntries.createdAt)),
    h.select().from(gymSessions).where(eq(gymSessions.date, date)),
    writableCalendars(h),
    pickDefaultCalendar(h),
  ]);
  const calories = target ?? DEFAULT_TARGET;
  const first = `${month}-01`;
  const count = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const days = Array.from({ length: count }, (_, i): GymDay => {
    const d = addDays(first, i);
    const s = sessions.find((r) => r.date === d);
    return { date: d, program: programDay(start, d), completed: !!s?.completedAt, done: s?.items.filter((x) => x.done).length ?? 0, total: s?.items.length ?? 0, calories: totals.find((t) => t.date === d)?.kcal ?? 0 };
  });
  const program = programDay(start, date);
  const row = session[0];
  return {
    today, month, start, targets: { calories, ...(macros ?? suggestMacros(calories)) }, days, calendars, defaultCalendar,
    selected: {
      date, program, title: program ? workoutTitle(program) : "No program day",
      rest: program?.split ? REST_NOTE[program.intensity] : null,
      items: row?.items ?? defaultChecklist(program), notes: row?.notes ?? "", completed: !!row?.completedAt, saved: !!row,
    },
    food: food.map((f) => ({ id: f.id, description: f.description, calories: f.calories, protein: f.protein, carbs: f.carbs, fat: f.fat, photo: f.photo, at: f.createdAt.toISOString() })),
  };
}

// ---- food photo → calories ----
const estimate = z.object({
  description: z.string().trim().min(1).max(200),
  calories: z.number().min(0).max(10_000).transform(Math.round),
  protein: z.number().min(0).max(1000).transform(Math.round),
  carbs: z.number().min(0).max(1000).transform(Math.round),
  fat: z.number().min(0).max(1000).transform(Math.round),
});
export type FoodEstimate = z.infer<typeof estimate>;

const FOOD_TOOL = {
  name: "record_food",
  description: "Record the estimated nutrition of the food in the photo.",
  input_schema: {
    type: "object" as const,
    properties: {
      description: { type: "string", description: "Short description of the food and portion, e.g. '200 g chicken breast, 1 cup white rice'." },
      calories: { type: "number", description: "Total kcal for everything visible." },
      protein: { type: "number", description: "Grams of protein." },
      carbs: { type: "number", description: "Grams of carbohydrate." },
      fat: { type: "number", description: "Grams of fat." },
    },
    required: ["description", "calories", "protein", "carbs", "fat"],
  },
};

/** Estimates a meal photo's calories and macros with a vision model. Null when no Anthropic key is set. */
export async function estimateFood(jpegBase64: string, note: string, client?: Pick<Anthropic, "messages">): Promise<FoodEstimate | null> {
  const key = env().ANTHROPIC_API_KEY;
  if (!client && !key) return null;
  const c = client ?? new Anthropic({ apiKey: key });
  const m = await c.messages.create({
    model: FOOD_MODEL,
    max_tokens: 400,
    system: "You estimate the calories and macronutrients of food from a photo. Judge portion size from plate and utensil scale. If the photo shows no food, return calories 0 and say so in the description.",
    tools: [FOOD_TOOL],
    tool_choice: { type: "tool", name: FOOD_TOOL.name },
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBase64 } },
      { type: "text", text: note ? `Owner's note about this meal: ${note.slice(0, 200)}` : "Estimate this meal." },
    ] }],
  }, { timeout: 45_000 });
  const use = m.content.find((b) => b.type === "tool_use");
  const parsed = estimate.safeParse(use?.type === "tool_use" ? use.input : null);
  if (!parsed.success) throw new Error("food estimate: bad model output");
  return parsed.data;
}

// ---- calendar: 9am sessions for every training day ----
/** Deterministic UUID per program start + day, so re-running adopts events already created. */
const dayKey = (start: string, day: number) => {
  const h = createHash("sha256").update(`gym:${start}:${day}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const remoteIds = (start: string) => Array.from({ length: PROGRAM_DAYS }, (_, i) => dayKey(start, i)).flatMap((k) => [`lifeos${k.replaceAll("-", "")}`, `${k}@lifeos`]);

/** Removes the future sessions booked for an earlier program start (past ones are kept as history). */
export async function unbookProgram(h: DB, start: string, now: Date): Promise<number> {
  const rows = await h.select({ id: calendarEvents.id, etag: calendarEvents.etag }).from(calendarEvents)
    .where(and(inArray(calendarEvents.remoteId, remoteIds(start)), gt(calendarEvents.startAt, now)));
  let failed = 0;
  for (const r of rows) {
    try {
      const out = await deleteEvent(h, { eventId: r.id, etag: r.etag, scope: "all", instanceStart: null }, { actor: "owner", providerFor, now: () => new Date() });
      if (!out.ok && out.error !== "not_found") failed++;
    } catch { failed++; }
  }
  return failed;
}

export async function scheduleProgram(h: DB, start: string, calendarId: string, now: Date): Promise<{ created: number; failed: number }> {
  const today = sydneyYmd(now);
  let created = 0, failed = 0;
  for (let i = 0; i < PROGRAM_DAYS; i++) {
    const date = addDays(start, i);
    const p = programDay(start, date)!;
    if (!p.split || date < today) continue;
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    const at = sydneyInstant(y, m, d, 9);
    const exercises = PROGRAM[p.split][p.intensity].map(([name, sets, reps]) => `• ${name}: ${sets} × ${reps[p.cycle - 1]}`).join("\n");
    try {
      const r = await createEvent(h, {
        calendarId,
        idKey: dayKey(start, i),
        input: {
          title: `Gym · ${workoutTitle(p)}`,
          start: at.toISOString(),
          end: new Date(at.getTime() + 60 * 60_000).toISOString(),
          allDay: false, timeZone: "Australia/Sydney", location: "", showAs: "busy",
          description: `Cut Like Cutler · Day ${p.day} of 84 · Cycle ${p.cycle}\n${REST_NOTE[p.intensity]}\n\n${exercises}`,
        },
      }, { actor: "owner", providerFor, now: () => new Date() });
      if (r.ok) created++; else failed++;
    } catch { failed++; }
  }
  return { created, failed };
}

