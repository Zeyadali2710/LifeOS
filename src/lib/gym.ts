import { z } from "zod";

// Cut Like Cutler 12-week program (training only; the diet is deliberately left out).
// 6 cycles × 2 weeks: week 1 heavy, week 2 moderate. Each week: E A rest B C D rest (owner's order; the PDF runs A B rest C D E rest).
export type Split = "A" | "B" | "C" | "D" | "E";
export type Intensity = "heavy" | "moderate";
type Row = [name: string, sets: number, reps: [string, string, string, string, string, string]];

export const SPLIT_NAME: Record<Split, string> = { A: "Legs / Calves", B: "Chest / Abs", C: "Back / Calves", D: "Shoulders / Traps", E: "Arms / Abs" };
export const REST_NOTE: Record<Intensity, string> = { heavy: "Rest 3–4 min between sets", moderate: "Rest 2–3 min between sets" };
export const WEEK_PATTERN: (Split | null)[] = ["E", "A", null, "B", "C", "D", null];
export const PROGRAM_DAYS = 84;

const same = (r: string[]) => r as Row[2];
const R = (...r: string[]) => same(r);
const cMod = R("12", "12-15", "15", "15-20", "20", "20-30");
const dMod = R("12", "12", "15", "15-20", "20", "20");
const eHeavy = R("12", "10", "10", "8-10", "8", "8");
const eMod = R("10", "12", "15", "15-20", "20", "20");

export const PROGRAM: Record<Split, Record<Intensity, Row[]>> = {
  A: {
    heavy: [
      ["Leg Extension", 4, R("12", "12", "12", "10", "10", "8-10")],
      ["Leg Curls", 4, R("12", "12", "12", "10", "10", "8-10")],
      ["Squats", 3, R("12", "10", "8", "8-6", "6", "4-6")],
      ["Leg Press", 3, R("12", "10", "8", "8-6", "6", "4-6")],
      ["Seated Calf Raises", 4, R("20", "20", "15", "15", "10", "10")],
    ],
    moderate: [
      ["Laying Leg Curls", 4, R("12", "12-15", "12-15", "15-20", "20", "30")],
      ["Walking Lunges", 4, R("20", "20", "20", "30", "30", "30")],
      ["Single Leg Extension", 4, R("12", "12-15", "12-15", "15-20", "20", "30")],
      ["Stiff Leg Deadlifts", 3, R("12", "12", "12", "15", "20", "20")],
      ["Standing Calf Raises", 3, R("12", "12", "15", "20", "20", "30")],
    ],
  },
  B: {
    heavy: [
      ["Bench Press", 3, R("12", "10", "8-10", "8-6", "6", "4-6")],
      ["Incline DB Press", 3, R("12", "10", "8-10", "8-6", "6", "4-6")],
      ["Incline DB Flyes", 3, R("10", "10", "8-10", "8-6", "6", "4-6")],
      ["Machine Press", 3, R("10", "10", "8-10", "8-6", "8", "8")],
      ["Rope Crunches", 3, R("15", "15", "15", "12", "10", "10")],
      ["Superset: Sit-Ups", 3, R("15", "15", "15", "12", "10", "10")],
    ],
    moderate: [
      ["Decline DB Press", 4, R("12", "12-15", "15", "15-20", "20", "20-25")],
      ["Cable Cross-Over", 4, R("12", "12-15", "15", "15-20", "20", "20-25")],
      ["Wide Grip Bench Press", 4, R("12", "12-15", "12", "15", "20", "20-25")],
      ["Dips (machine or free)", 4, R("12", "12-15", "12", "15", "20", "20-25")],
      ["Rope Crunches", 4, R("20", "20", "20", "30", "30", "30")],
      ["Superset: Sit-Ups", 4, R("20", "20", "20", "30", "30", "30")],
    ],
  },
  C: {
    heavy: [
      ["Pull-Ups (machine or free)", 3, R("12", "10", "10", "10", "10", "10")],
      ["Bentover Rows", 3, R("12", "10", "8", "8", "6-8", "6")],
      ["Deadlifts", 3, R("12", "10", "8", "6", "6", "4-6")],
      ["Single Arm DB Row", 3, R("12", "10", "8", "8", "8-6", "6")],
      ["Seated Calf Raises", 3, R("15", "15", "15", "15", "15", "15")],
    ],
    moderate: [
      ["Seated Row", 4, cMod],
      ["Reverse Grip Pulldowns", 4, cMod],
      ["Straight Arm Pullovers", 4, cMod],
      ["Rack Pulls", 4, cMod],
      ["Lat Pulldown", 4, cMod],
      ["Seated Calf Raises", 4, R("20", "20", "20", "30", "30", "30")],
    ],
  },
  D: {
    heavy: [
      ["Seated Military Press", 3, R("10", "10", "8", "6-8", "6", "6")],
      ["DB Side Lateral Raises", 3, R("10", "8", "8", "6-8", "8", "6")],
      ["Superset: DB Front Raises", 3, R("10", "8", "8", "6-8", "8", "6")],
      ["Upright Rows", 3, R("10", "10", "8", "6-8", "6-8", "6")],
      ["DB Shrugs", 3, R("10", "10", "8", "8", "8", "8")],
    ],
    moderate: [
      ["Arnold Press", 4, R("10", "12", "15", "15-20", "20", "20")],
      ["Reverse Pec Deck", 4, dMod],
      ["Barbell Front Raises", 4, dMod],
      ["Standing Military Press", 4, dMod],
      ["Cable Delt Raises", 4, dMod],
      ["Barbell Shrugs", 4, R("12", "12", "15", "20", "30", "30")],
    ],
  },
  E: {
    heavy: [
      ["Skull Crushers", 3, eHeavy],
      ["Triceps Pushdown", 3, eHeavy],
      ["Superset: DB Kickbacks", 3, eHeavy],
      ["Barbell Curls", 3, eHeavy],
      ["Incline DB Curl", 3, eHeavy],
      ["Hanging Leg Raises", 3, eHeavy],
      ["Standing Cable Wood Chop", 3, eHeavy],
    ],
    moderate: [
      ["Dips (free or machine)", 4, eMod],
      ["DB Overhead Extension", 4, eMod],
      ["Preacher Curls", 4, eMod],
      ["Straight Bar Curl", 4, eMod],
      ["Reverse Barbell Curl", 4, eMod],
      ["Rope Crunches", 4, R("10", "12", "15", "20", "20", "30")],
    ],
  },
};

const DAY = 86_400_000;
const ms = (ymd: string) => Date.parse(`${ymd}T00:00:00Z`);
export const addDays = (ymd: string, n: number) => new Date(ms(ymd) + n * DAY).toISOString().slice(0, 10);

export type ProgramDay = { day: number; cycle: number; intensity: Intensity; split: Split | null; round: number };

/** Where `ymd` falls in the program started on `start`; null before the start. Repeats after day 84. */
// ponytail: the program loops after 12 weeks; add a "finished" state if a new program replaces it.
export function programDay(start: string | null, ymd: string): ProgramDay | null {
  if (!start) return null;
  const i = Math.round((ms(ymd) - ms(start)) / DAY);
  if (i < 0) return null;
  const d = i % PROGRAM_DAYS;
  const week = Math.floor(d / 7);
  return { day: d + 1, cycle: Math.floor(week / 2) + 1, intensity: week % 2 ? "moderate" : "heavy", split: WEEK_PATTERN[d % 7]!, round: Math.floor(i / PROGRAM_DAYS) + 1 };
}

export type ChecklistItem = { label: string; detail: string; done: boolean };

export function defaultChecklist(p: ProgramDay | null): ChecklistItem[] {
  if (!p?.split) return [];
  return PROGRAM[p.split][p.intensity].map(([name, sets, reps]) => ({ label: name, detail: `${sets} × ${reps[p.cycle - 1]}`, done: false }));
}

export const workoutTitle = (p: ProgramDay) => p.split ? `${p.split} ${SPLIT_NAME[p.split]} · ${p.intensity === "heavy" ? "Heavy" : "Moderate"}` : "Rest day";

const ymd = z.iso.date();
export const checklistInput = z.object({
  date: ymd,
  items: z.array(z.object({ label: z.string().trim().min(1, "Name every item.").max(120), detail: z.string().trim().max(60), done: z.boolean() })).max(40),
  notes: z.string().max(2000).default(""),
  completed: z.boolean(),
});
export const foodInput = z.object({
  date: ymd,
  description: z.string().trim().min(1, "Describe the food.").max(200),
  calories: z.number().int("Calories must be a whole number.").min(0).max(10_000),
  protein: z.number().int().min(0).max(1000).nullable(),
  carbs: z.number().int().min(0).max(1000).nullable(),
  fat: z.number().int().min(0).max(1000).nullable(),
  // A client-shrunk JPEG data URL (~100 KB); capped so one row can't bloat the page.
  photo: z.string().max(400_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, "Unsupported photo.").nullable(),
});
export const scheduleInput = z.object({ start: ymd, calendarId: z.uuid({ message: "Pick a calendar." }) });
const grams = z.number({ error: "Enter every macro in grams." }).int("Use whole grams.").min(0, "Grams can't be negative.").max(1500, "Use 1,500 g or less."); // fits the suggestion at 10,000 kcal
export const targetsInput = z.object({
  calories: z.number({ error: "Use 800–10,000 kcal." }).int("Use 800–10,000 kcal.").min(800, "Use 800–10,000 kcal.").max(10_000, "Use 800–10,000 kcal."),
  protein: grams, carbs: grams, fat: grams,
});
export type Targets = z.infer<typeof targetsInput>;
export type Macros = Omit<Targets, "calories">;

/** Cutting split: 30% protein (keeps muscle in a deficit), 25% fat, carbs fill the rest to fuel lifting. */
// ponytail: share of calories, not g/kg; use bodyweight if LifeOS ever stores it.
export function suggestMacros(calories: number): Macros {
  const five = (n: number) => Math.round(n / 5) * 5;
  const protein = five((calories * 0.3) / 4), fat = five((calories * 0.25) / 9);
  return { protein, fat, carbs: Math.round((calories - protein * 4 - fat * 9) / 4) };
}
export const macroCalories = (m: Macros) => m.protein * 4 + m.carbs * 4 + m.fat * 9;
export type FoodInput = z.infer<typeof foodInput>;
