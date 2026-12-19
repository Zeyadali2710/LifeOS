import { eq, inArray } from "drizzle-orm";
import { expect, test } from "@playwright/test";
import { E2E_DB_URL, seedHeartbeat, signIn } from "./owner";
import { createDb } from "@/server/db/client";
import { foodEntries, gymSessions, settings } from "@/server/db/schema";

test.beforeAll(seedHeartbeat);
const DATE = "2026-01-05"; // day 2 (A heavy) of a program started the day before (E heavy)
const START = "2026-01-04";

async function reset() {
  const conn = createDb(E2E_DB_URL);
  try {
    await conn.db.delete(gymSessions).where(eq(gymSessions.date, DATE));
    await conn.db.delete(foodEntries).where(eq(foodEntries.date, DATE));
    await conn.db.delete(settings).where(inArray(settings.key, ["gym.program_start", "gym.calorie_target", "gym.macro_targets"]));
  } finally { await conn.pool.end(); }
}
test.beforeEach(reset);
test.afterEach(reset);

test("gym requires sign-in", async ({ page }) => {
  await page.goto("/gym");
  await expect(page).toHaveURL(/\/login/);
});

test("program checklist ticks and saves; food logged by hand counts toward the day", async ({ page }) => {
  const conn = createDb(E2E_DB_URL);
  try { await conn.db.insert(settings).values({ key: "gym.program_start", value: START }); } finally { await conn.pool.end(); }
  await signIn(page);
  await page.goto(`/gym?date=${DATE}`);
  const list = page.getByRole("region", { name: /Checklist/ });
  await expect(list.getByRole("heading", { name: "A Legs / Calves · Heavy" })).toBeVisible();
  await list.getByRole("checkbox", { name: /Squats/ }).check();
  await expect(list.getByText("1/5")).toBeVisible();
  await expect.poll(async () => {
    const c = createDb(E2E_DB_URL);
    try { return (await c.db.select().from(gymSessions).where(eq(gymSessions.date, DATE)))[0]?.items.find((i) => i.label === "Squats")?.done ?? false; } finally { await c.pool.end(); }
  }).toBe(true);
  await page.reload();
  await expect(page.getByRole("region", { name: /Checklist/ }).getByRole("checkbox", { name: /Squats/ })).toBeChecked();

  const food = page.getByRole("region", { name: /Food/ });
  await food.getByRole("button", { name: "Add by hand" }).click();
  await food.getByRole("textbox", { name: "Food", exact: true }).fill("Chicken and rice");
  await food.getByRole("textbox", { name: "kcal", exact: true }).fill("650");
  await food.getByRole("button", { name: "Log food" }).click();
  const targets = food.getByRole("list", { name: "Daily targets" });
  await expect(targets.getByText("650 / 2500 kcal")).toBeVisible();
  await expect(food.getByText("Chicken and rice")).toBeVisible();

  // Targets: change calories, recalculate the macros, save, and see what is left.
  await food.getByRole("textbox", { name: "Calories target (kcal)" }).fill("2200");
  await food.getByRole("button", { name: "Calculate macros for a cut" }).click();
  await expect(food.getByText("These macros add up to 2200 kcal.")).toBeVisible();
  await food.getByRole("button", { name: "Save targets" }).click();
  await expect(targets.getByText("1550 kcal left")).toBeVisible();
  await expect(targets.getByText("165 g left")).toBeVisible();
  await expect(targets.getByText("250 g left")).toBeVisible();
  await expect(targets.getByText("60 g left")).toBeVisible();
  await expect(food.getByText("1 entry has missing macros")).toBeVisible();
});
