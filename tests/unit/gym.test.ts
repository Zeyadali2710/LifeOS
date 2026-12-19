import { describe, expect, it } from "vitest";
import { defaultChecklist, foodInput, macroCalories, PROGRAM, programDay, suggestMacros, targetsInput } from "@/lib/gym";

describe("gym program", () => {
  it("maps dates onto the 84-day E A rest B C D rest pattern", () => {
    const start = "2026-12-21";
    expect(programDay(start, "2026-12-20")).toBeNull();
    expect(programDay(null, "2026-12-21")).toBeNull();
    expect(programDay(start, "2026-12-21")).toEqual({ day: 1, cycle: 1, intensity: "heavy", split: "E", round: 1 });
    expect(programDay(start, "2026-12-23")?.split).toBeNull();
    expect(programDay(start, "2026-12-27")?.split).toBeNull();
    expect(programDay(start, "2026-12-28")).toMatchObject({ day: 8, cycle: 1, intensity: "moderate", split: "E" });
    expect(programDay(start, "2027-01-04")).toMatchObject({ day: 15, cycle: 2, intensity: "heavy" });
    expect(programDay(start, "2027-03-14")).toMatchObject({ day: 84, cycle: 6, intensity: "moderate", split: null });
    expect(programDay(start, "2027-03-15")).toMatchObject({ day: 1, round: 2, split: "E" });
  });

  it("builds the day's checklist with that cycle's reps", () => {
    expect(defaultChecklist(programDay("2026-12-21", "2026-12-22"))[2]).toEqual({ label: "Squats", detail: "3 × 12", done: false });
    expect(defaultChecklist({ day: 71, cycle: 6, intensity: "heavy", split: "A", round: 1 })[2]!.detail).toBe("3 × 4-6");
    expect(defaultChecklist(programDay("2026-12-21", "2026-12-23"))).toEqual([]);
    for (const split of Object.values(PROGRAM)) for (const rows of Object.values(split)) for (const [, , reps] of rows) expect(reps).toHaveLength(6);
  });

  it("splits a calorie target into macros that add back up to it", () => {
    expect(suggestMacros(2200)).toEqual({ protein: 165, fat: 60, carbs: 250 });
    for (const kcal of [800, 1850, 2200, 2550, 10_000]) expect(Math.abs(macroCalories(suggestMacros(kcal)) - kcal)).toBeLessThanOrEqual(2);
    expect(targetsInput.safeParse({ calories: 10_000, ...suggestMacros(10_000) }).success).toBe(true);
  });

  it("only accepts small JPEG data URLs as photos", () => {
    const base = { date: "2026-12-21", description: "rice", calories: 200, protein: null, carbs: null, fat: null };
    expect(foodInput.safeParse({ ...base, photo: "data:image/jpeg;base64,AAAA" }).success).toBe(true);
    expect(foodInput.safeParse({ ...base, photo: "data:image/svg+xml;base64,AAAA" }).success).toBe(false);
    expect(foodInput.safeParse({ ...base, photo: null, calories: 1.5 }).success).toBe(false);
  });
});
