# Gym

`/gym` (More → Gym) runs the 12-week Cut Like Cutler training program. The program's diet is deliberately not included.

- **Program** (`src/lib/gym.ts`): 6 cycles × 2 weeks; week 1 heavy, week 2 moderate. Each week is E Arms/Abs, A Legs/Calves, rest, B Chest/Abs, C Back/Calves, D Shoulders/Traps, rest (reordered from the PDF at the owner's request; started 2026-12-17). Reps change per cycle. After day 84 the program loops (shown as Round 2).
- **Start + calendar**: "Book 9am sessions" stores `gym.program_start` / `gym.calendar_id` and creates a 9:00–10:00 Sydney event on every remaining training day (rest days stay free). Event ids are derived from the start date and day, so running it again adopts existing events. A new start date or calendar first deletes the old booking's future events.
- **Checklist** (`gym_sessions`, one row per date): defaults to that day's exercises with sets × reps for the cycle; items can be ticked, added and removed, plus notes and Finish session. Ticks save immediately.
- **Food** (`food_entries`): Snap food opens the phone camera (file input, so the `camera=()` Permissions-Policy is unaffected). The photo is shrunk to a ≤768 px JPEG in the browser and sent to Anthropic (`claude-haiku-5-5`, forced tool call) for a calorie and macro estimate, which the owner edits before logging. Needs `ANTHROPIC_API_KEY`; without it, add food by hand. Photos are stored as data URLs (max ~300 KB each). Daily targets are `gym.calorie_target` (default 2500 kcal) and `gym.macro_targets`; until macros are saved they are derived from calories (30% protein, 25% fat, rest carbs).
- **Rings**: concentric rings for calories, protein, carbs and fat on the selected day, with the amount left or over beside each. Rings stop at full; the text shows the overshoot.
