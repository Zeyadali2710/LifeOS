"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { addDays, type ChecklistItem } from "@/lib/gym";
import type { FoodEntry, GymData } from "@/server/gym";
import { addFoodAction, deleteFoodAction, estimateFoodAction, saveChecklistAction, saveTargetAction, scheduleProgramAction } from "@/server/gym-actions";
import { useShell } from "@/features/shell/shell-provider";
import { Button, IconButton } from "@/ui/button";
import { Checkbox, SelectField, TextArea, TextField } from "@/ui/controls";
import { Progress, Status } from "@/ui/display";
import { Alert } from "@/ui/feedback";
import { Page, PageHeader, Section } from "@/ui/layout";
import s from "./gym.module.css";

type Res = { ok: boolean; error?: string };
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const monthLabel = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", year: "numeric", timeZone: "UTC" });
const shiftMonth = (m: string, n: number) => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** Runs one server action at a time with a toast/refresh on success. */
function useAction() {
  const router = useRouter();
  const { toast } = useShell();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  async function run<T extends Res>(fn: () => Promise<T>, message?: string): Promise<T | null> {
    if (lock.current) return null;
    lock.current = true; setBusy(true); setError(null);
    try {
      const r = await fn();
      if (!r.ok) { setError(r.error ?? "Could not save that. Try again."); return null; }
      if (message) toast(message);
      router.refresh();
      return r;
    } catch { setError("Could not save that. Try again."); return null; }
    finally { lock.current = false; setBusy(false); }
  }
  return { busy, error, run, setError };
}

function MonthCalendar({ data }: { data: GymData }) {
  const router = useRouter();
  const lead = (new Date(`${data.month}-01T12:00:00Z`).getUTCDay() + 6) % 7;
  const go = (q: string) => router.push(`/gym?${q}`, { scroll: false });
  return <Section id="gym-calendar" label={monthLabel(data.month)} meta={<span className={s.monthNav}>
    <IconButton icon="chevron_left" label="Previous month" onClick={() => go(`month=${shiftMonth(data.month, -1)}&date=${data.selected.date}`)} />
    <Button variant="ghost" size="sm" onClick={() => go(`date=${data.today}`)}>Today</Button>
    <IconButton icon="chevron_right" label="Next month" onClick={() => go(`month=${shiftMonth(data.month, 1)}&date=${data.selected.date}`)} />
  </span>}>
    <div className={s.grid} aria-label={`Gym calendar, ${monthLabel(data.month)}`} role="group">
      {WEEKDAYS.map((d) => <div key={d} className={s.weekday} aria-hidden>{d}</div>)}
      {Array.from({ length: lead }, (_, i) => <div key={`pad-${i}`} aria-hidden />)}
      {data.days.map((d) => {
        const p = d.program;
        const label = p ? (p.split ? `${p.split} ${p.intensity === "heavy" ? "H" : "M"}` : "Rest") : "";
        const cls = [s.day, p?.split ? s.train : p ? s.rest : "", d.date === data.today ? s.today : "", d.date === data.selected.date ? s.selected : "", d.completed ? s.complete : ""].filter(Boolean).join(" ");
        return <button key={d.date} type="button" className={cls} aria-pressed={d.date === data.selected.date}
          aria-label={`${longDate(d.date)}${p ? `, ${p.split ? `workout ${label}` : "rest day"}` : ""}${d.completed ? ", done" : ""}${d.calories ? `, ${d.calories} kcal` : ""}`}
          onClick={() => go(`month=${data.month}&date=${d.date}`)}>
          <span className={s.dayNum}>{+d.date.slice(8)}</span>
          {label && <span className={s.dayTag}>{label}</span>}
          {d.completed ? <span className={s.dayDone}>✓</span> : d.total > 0 ? <span className={s.dayMeta}>{d.done}/{d.total}</span> : null}
          {d.calories > 0 && <span className={s.dayMeta}>{d.calories} kcal</span>}
        </button>;
      })}
    </div>
  </Section>;
}

function Checklist({ data }: { data: GymData }) {
  const sel = data.selected;
  const [items, setItems] = useState<ChecklistItem[]>(sel.items);
  const [notes, setNotes] = useState(sel.notes);
  const [label, setLabel] = useState("");
  const [detail, setDetail] = useState("");
  const { busy, error, run } = useAction();
  const save = (next: ChecklistItem[], completed = sel.completed, message?: string) => {
    const prev = items;
    setItems(next);
    void run(() => saveChecklistAction({ date: sel.date, items: next, notes, completed }), message).then((r) => { if (!r) setItems(prev); });
  };
  const doneCount = items.filter((i) => i.done).length;
  return <Section id="gym-checklist" label={`Checklist · ${longDate(sel.date)}`} meta={items.length ? `${doneCount}/${items.length}` : undefined}>
    <div className={s.workoutHead}>
      <h3 className={s.workoutTitle}>{sel.title}</h3>
      {sel.program && <span className={s.meta}>Day {sel.program.day} of 84 · Cycle {sel.program.cycle}{sel.program.round > 1 ? ` · Round ${sel.program.round}` : ""}{sel.rest ? ` · ${sel.rest}` : ""}</span>}
      {sel.completed && <Status tone="working" glyph="✓">Session done</Status>}
    </div>
    {items.length > 0 && <Progress value={Math.round((doneCount / items.length) * 100)} label={`${doneCount} of ${items.length} done`} />}
    <ul className={s.list}>
      {items.map((it, i) => <li key={`${i}-${it.label}`} className={s.item}>
        <Checkbox checked={it.done} disabled={busy} label={<span className={it.done ? s.itemDone : undefined}>{it.label}{it.detail && <span className={s.detail}> {it.detail}</span>}</span>}
          onChange={(e) => save(items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} />
        <IconButton icon="close" small label={`Remove ${it.label}`} disabled={busy} onClick={() => save(items.filter((_, j) => j !== i))} />
      </li>)}
    </ul>
    {!items.length && <p className={s.meta}>{sel.program?.split === null ? "Rest day. Add items if you train anyway." : "No checklist yet. Add what you plan to do."}</p>}
    <form className={s.addRow} onSubmit={(e) => { e.preventDefault(); if (!label.trim()) return; save([...items, { label: label.trim(), detail: detail.trim(), done: false }], sel.completed, "Item added"); setLabel(""); setDetail(""); }}>
      <TextField label="Add item" value={label} maxLength={120} disabled={busy} placeholder="e.g. 10 min incline walk" onChange={(e) => setLabel(e.target.value)} />
      <TextField label="Sets × reps" value={detail} maxLength={60} disabled={busy} placeholder="3 × 12" onChange={(e) => setDetail(e.target.value)} />
      <Button type="submit" disabled={busy || !label.trim()}>Add</Button>
    </form>
    <TextArea label="Notes (weights, how it felt)" value={notes} maxLength={2000} rows={3} disabled={busy} onChange={(e) => setNotes(e.target.value)} />
    <div className={s.actions}>
      <Button variant="primary" disabled={busy} onClick={() => save(items, !sel.completed, sel.completed ? "Session reopened" : "Session done")}>{sel.completed ? "Reopen session" : "Finish session"}</Button>
      <Button disabled={busy || (notes === sel.notes && sel.saved)} onClick={() => save(items, sel.completed, "Saved")}>Save</Button>
    </div>
    {error && <Alert>{error}</Alert>}
  </Section>;
}

/** Shrinks a photo to a ≤768 px JPEG data URL so uploads stay small. */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 768 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL("image/jpeg", 0.72);
}

function Food({ data }: { data: GymData }) {
  const { busy, error, run, setError } = useAction();
  const camera = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [form, setForm] = useState<{ description: string; calories: string; protein: string; carbs: string; fat: string } | null>(null);
  const [note, setNote] = useState("");
  const [analysing, setAnalysing] = useState(false);
  const attempt = useRef(0); // a reset or newer estimate makes older responses stale
  const [target, setTarget] = useState(String(data.target));
  const total = data.food.reduce((t, f) => t + f.calories, 0);
  const macros = (k: "protein" | "carbs" | "fat") => data.food.reduce((t, f) => t + (f[k] ?? 0), 0);
  const blank = { description: "", calories: "", protein: "", carbs: "", fat: "" };

  async function analyse(url: string) {
    const mine = ++attempt.current;
    setAnalysing(true); setError(null);
    try {
      const r = await estimateFoodAction(url, note);
      if (mine !== attempt.current) return;
      if (!r.ok) { setError(r.error); setForm((f) => f ?? blank); return; }
      const e = r.estimate;
      setForm({ description: e.description, calories: String(e.calories), protein: String(e.protein), carbs: String(e.carbs), fat: String(e.fat) });
    } catch { if (mine === attempt.current) { setError("Couldn't estimate that photo. Enter it by hand."); setForm((f) => f ?? blank); } }
    finally { if (mine === attempt.current) setAnalysing(false); }
  }
  async function onPhoto(file: File | undefined) {
    if (!file) return;
    try { const url = await shrink(file); setPhoto(url); setForm(null); await analyse(url); }
    catch { setError("Couldn't read that photo."); }
  }
  function reset() { attempt.current++; setAnalysing(false); setPhoto(null); setForm(null); setNote(""); if (camera.current) camera.current.value = ""; }
  async function add() {
    if (!form) return;
    const r = await run(() => addFoodAction({ date: data.selected.date, description: form.description, calories: num(form.calories) ?? NaN, protein: num(form.protein), carbs: num(form.carbs), fat: num(form.fat), photo }), "Food logged");
    if (r) reset();
  }

  return <Section id="gym-food" label={`Food · ${longDate(data.selected.date)}`} meta={`${total} / ${data.target} kcal`}>
    <Progress value={Math.min(100, Math.round((total / data.target) * 100))} tone={total > data.target ? "approval" : undefined} label={`${total} of ${data.target} kcal`} />
    <p className={s.meta}>Protein {macros("protein")} g · Carbs {macros("carbs")} g · Fat {macros("fat")} g · {Math.max(0, data.target - total)} kcal left</p>
    <div className={s.actions}>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-hidden tabIndex={-1} onChange={(e) => void onPhoto(e.target.files?.[0])} />
      <Button variant="primary" icon="photo_camera" disabled={busy || analysing} onClick={() => camera.current?.click()}>{analysing ? "Estimating…" : "Snap food"}</Button>
      <Button disabled={busy || analysing} onClick={() => { setPhoto(null); setForm(blank); }}>Add by hand</Button>
    </div>
    {(photo || form) && <div className={s.entryForm}>
      {photo && <img src={photo} alt="Meal photo" className={s.preview} />}
      <div className={s.fields}>
        {photo && <div className={s.noteRow}><TextField label="Note for the estimate (optional)" value={note} maxLength={200} placeholder="e.g. 250 g chicken, cooked in oil" disabled={analysing} onChange={(e) => setNote(e.target.value)} /><Button size="sm" disabled={analysing} onClick={() => void analyse(photo)}>Re-estimate</Button></div>}
        {form && <>
          <TextField label="Food" value={form.description} maxLength={200} disabled={busy || analysing} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <div className={s.macroRow}>
            {(["calories", "protein", "carbs", "fat"] as const).map((k) => <TextField key={k} label={k === "calories" ? "kcal" : `${k[0]!.toUpperCase()}${k.slice(1)} (g)`} inputMode="numeric" value={form[k]} disabled={busy || analysing} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />)}
          </div>
          <div className={s.actions}><Button variant="primary" disabled={busy || analysing || !form.description.trim() || form.calories.trim() === ""} onClick={() => void add()}>Log food</Button><Button disabled={busy} onClick={reset}>Cancel</Button></div>
        </>}
      </div>
    </div>}
    {error && <Alert>{error}</Alert>}
    <ul className={s.foodList}>
      {data.food.map((f: FoodEntry) => <li key={f.id} className={s.foodItem}>
        {f.photo ? <img src={f.photo} alt="" className={s.thumb} /> : <span className={s.thumb} aria-hidden />}
        <span className={s.foodText}><strong>{f.description}</strong><span className={s.meta}>{new Date(f.at).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney" })}{f.protein !== null ? ` · P ${f.protein} g · C ${f.carbs ?? 0} g · F ${f.fat ?? 0} g` : ""}</span></span>
        <span className={s.kcal}>{f.calories} kcal</span>
        <IconButton icon="delete" small label={`Delete ${f.description}`} disabled={busy} onClick={() => void run(() => deleteFoodAction(f.id), "Entry deleted")} />
      </li>)}
    </ul>
    {!data.food.length && <p className={s.meta}>Nothing logged for this day.</p>}
    <form className={s.addRow} onSubmit={(e) => { e.preventDefault(); void run(() => saveTargetAction(Number(target)), "Target saved"); }}>
      <TextField label="Daily calorie target" inputMode="numeric" value={target} disabled={busy} onChange={(e) => setTarget(e.target.value)} />
      <Button type="submit" disabled={busy || target === String(data.target)}>Save target</Button>
    </form>
  </Section>;
}

function nextMonday(today: string) {
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  return dow === 0 ? today : addDays(today, 7 - dow);
}

function Program({ data }: { data: GymData }) {
  const [start, setStart] = useState(data.start ?? nextMonday(data.today));
  const [calendarId, setCalendarId] = useState(data.defaultCalendar ?? "");
  const { busy, error, run } = useAction();
  const { toast } = useShell();
  return <Section id="gym-program" label="Program" meta="Cut Like Cutler · 12 weeks">
    <p className={s.meta}>6 cycles of 2 weeks: a heavy week then a moderate week. Each week runs E Arms/Abs, A Legs/Calves, rest, B Chest/Abs, C Back/Calves, D Shoulders/Traps, rest.
      {data.start ? ` Started ${longDate(data.start)}.` : " Not started yet."}</p>
    <form className={s.addRow} onSubmit={(e) => {
      e.preventDefault();
      void run(() => scheduleProgramAction({ start, calendarId })).then((r) => {
        if (r?.ok && "created" in r) toast(r.failed ? `${r.created} sessions booked, ${r.failed} failed. Run it again to retry.` : `${r.created} gym sessions booked at 9am`);
      });
    }}>
      <TextField label="Program start (day 1)" type="date" value={start} disabled={busy} onChange={(e) => setStart(e.target.value)} />
      <SelectField label="Calendar" value={calendarId} disabled={busy} onChange={(e) => setCalendarId(e.target.value)}>
        <option value="">Choose a calendar…</option>
        {data.calendars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </SelectField>
      <Button type="submit" variant="primary" disabled={busy || !start || !calendarId}>{busy ? "Booking…" : "Book 9am sessions"}</Button>
    </form>
    <p className={s.meta}>Books a 9:00–10:00 event on every training day from today to day 84; rest days stay free. Safe to run again.</p>
    {!data.calendars.length && <Alert tone="warn">Connect a writable calendar in Settings to book sessions.</Alert>}
    {error && <Alert>{error}</Alert>}
  </Section>;
}

export function GymView({ data }: { data: GymData }) {
  const p = data.days.find((d) => d.date === data.today)?.program;
  return <Page label="Gym">
    <PageHeader title="Gym" sub={data.start ? (p ? `Today: ${p.split ? `${p.split} ${p.intensity}` : "rest day"} · Day ${p.day} of 84` : `Program starts ${longDate(data.start)}`) : "Set a start date below to begin the program"} />
    <div className={s.layout}>
      <div className={s.col}><MonthCalendar data={data} /><Program data={data} /></div>
      <div className={s.col}><Checklist key={`${data.selected.date}:${JSON.stringify(data.selected.items)}:${data.selected.completed}`} data={data} /><Food key={data.selected.date} data={data} /></div>
    </div>
  </Page>;
}
