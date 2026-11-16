// Alarms, timers and calendar events (Android). The AI proposes one by ending its reply with an action
// line such as [[alarm 07:30 | Wake up]]. The chat hides that line and shows a card instead, and only a tap
// on the card hands it to the phone's own Clock or Calendar app (modules/aislet-actions). Nothing is set
// by the AI on its own, and nothing goes online.
import { requireOptionalNativeModule } from 'expo';

export type DeviceAction =
  | { kind: 'alarm'; hour: number; minutes: number; label: string; days: number[] }
  | { kind: 'timer'; seconds: number; label: string }
  | { kind: 'event'; title: string; begin: number; end: number; allDay: boolean };

interface NativeActions {
  setAlarm(hour: number, minutes: number, label: string, days: number[]): Promise<void>;
  setTimer(seconds: number, label: string): Promise<void>;
  addEvent(title: string, begin: number, end: number, allDay: boolean): Promise<void>;
}

// Missing on the PC and in builds made before this feature, so everything checks for null.
const native = requireOptionalNativeModule<NativeActions>('AisletActions');

/** Whether this device can hand actions to a Clock and Calendar app. */
export const actionsSupported = native != null;

// java.util.Calendar's day numbers, which Android's Clock app expects.
const DAYS: Record<string, number> = { sun: 1, mon: 2, tue: 3, wed: 4, thu: 5, fri: 6, sat: 7 };
const DAY_ORDER = [2, 3, 4, 5, 6, 7, 1];
const DAY_NAMES: Record<number, string> = { 1: 'Sun', 2: 'Mon', 3: 'Tue', 4: 'Wed', 5: 'Thu', 6: 'Fri', 7: 'Sat' };

const LINE = /^[ \t]*\[\[[ \t]*(alarm|timer|event)\b([^\]\n]*)\]\][ \t]*$/gim;
const PARTIAL = /^[ \t]*\[\[[^\n]*$/gm; // an action line still being written while the reply streams

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).trim() : t;
}

function parseTime(text: string): { hour: number; minutes: number } | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minutes = Number(m[2] ?? 0);
  return hour <= 23 && minutes <= 59 ? { hour, minutes } : null;
}

/** "45s", "10m", "1h30m", "10 min", "2 hours" → seconds. */
export function parseDuration(text: string): number | null {
  const t = text.toLowerCase().replace(/\s+/g, '');
  if (!/^(\d+(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds))+$/.test(t)) return null;
  let total = 0;
  for (const [, n, unit] of t.matchAll(/(\d+)([a-z]+)/g)) {
    total += Number(n) * (unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1);
  }
  return total > 0 ? total : null;
}

function parseDays(text: string): number[] | null {
  const t = text.toLowerCase().trim();
  if (!t) return [];
  if (/^(daily|every ?day)$/.test(t)) return DAY_ORDER;
  if (t === 'weekdays') return [2, 3, 4, 5, 6];
  if (t === 'weekends') return [7, 1];
  const days = new Set<number>();
  for (const word of t.split(/[\s,]+/).filter(Boolean)) {
    const day = DAYS[word.slice(0, 3)];
    if (!day) return null;
    days.add(day);
  }
  return DAY_ORDER.filter((d) => days.has(d));
}

function parseOne(kind: string, body: string): DeviceAction | null {
  const parts = body.split('|').map((p) => p.trim());
  if (kind === 'alarm') {
    const time = parseTime(parts[0] ?? '');
    const days = parseDays(parts[2] ?? '');
    if (!time || !days) return null;
    return { kind: 'alarm', ...time, label: clip(parts[1] ?? '', 60), days };
  }
  if (kind === 'timer') {
    const seconds = parseDuration(parts[0] ?? '');
    if (!seconds || seconds > 24 * 3600) return null;
    return { kind: 'timer', seconds, label: clip(parts[1] ?? '', 60) };
  }
  // event: "2026-11-18 15:00 | 60m | Dentist" or "2026-11-18 | all day | Birthday"
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}[:.]\d{2}))?$/.exec(parts[0] ?? '');
  const title = clip(parts[2] ?? '', 100);
  if (!m || !title) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(y, mo - 1, d);
  if (y < 2000 || y > 2100 || day.getMonth() !== mo - 1 || day.getDate() !== d) return null;
  const allDay = !m[4] || /^all\s*day$/i.test(parts[1] ?? '');
  if (allDay) {
    // Android wants all-day events as whole UTC days.
    const begin = Date.UTC(y, mo - 1, d);
    return { kind: 'event', title, begin, end: begin + 24 * 3600 * 1000, allDay: true };
  }
  const time = parseTime(m[4]);
  const length = parts[1] ? parseDuration(parts[1]) : 3600;
  if (!time || !length || length > 7 * 24 * 3600) return null;
  const begin = new Date(y, mo - 1, d, time.hour, time.minutes).getTime();
  return { kind: 'event', title, begin, end: begin + length * 1000, allDay: false };
}

/**
 * Split a reply into the text to show and the actions it proposes. Action lines are always removed from the
 * text, including one that's still being written or that can't be read; only valid ones become actions.
 */
export function parseActions(reply: string, streaming = false): { text: string; actions: DeviceAction[] } {
  const actions: DeviceAction[] = [];
  let text = reply.replace(LINE, (_, kind: string, body: string) => {
    const action = parseOne(kind.toLowerCase(), body);
    if (action && actions.length < 3) actions.push(action);
    return '';
  });
  if (streaming) text = text.replace(PARTIAL, '');
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), actions };
}

function clock(hour: number, minutes: number): string {
  return new Date(2000, 0, 1, hour, minutes).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function length(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(' ');
}

/** A heading and a detail line for the action's card. */
export function describe(a: DeviceAction): { title: string; detail: string; button: string; icon: string } {
  if (a.kind === 'alarm') {
    const days = a.days.length === 7 ? 'every day' : a.days.length ? `every ${a.days.map((d) => DAY_NAMES[d]).join(', ')}` : 'once';
    const detail = [a.label, days].filter(Boolean).join(', ');
    return { title: `Alarm at ${clock(a.hour, a.minutes)}`, detail: detail[0].toUpperCase() + detail.slice(1), button: 'Set alarm', icon: 'alarm' };
  }
  if (a.kind === 'timer') {
    return { title: `Timer for ${length(a.seconds)}`, detail: a.label, button: 'Start timer', icon: 'timer-outline' };
  }
  const start = new Date(a.begin);
  const date = (a.allDay ? new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()) : start)
    .toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const when = a.allDay
    ? `${date}, all day`
    : `${date}, ${clock(start.getHours(), start.getMinutes())} to ${clock(new Date(a.end).getHours(), new Date(a.end).getMinutes())}`;
  return { title: a.title, detail: when, button: 'Add to calendar', icon: 'calendar-plus' };
}

/** Hand the action to the phone's Clock or Calendar app. Throws with a readable message if it can't. */
export async function runAction(a: DeviceAction): Promise<void> {
  if (!native) throw new Error('Set this from the Aislet app on your phone.');
  if (a.kind === 'alarm') return native.setAlarm(a.hour, a.minutes, a.label, a.days);
  if (a.kind === 'timer') return native.setTimer(a.seconds, a.label);
  return native.addEvent(a.title, a.begin, a.end, a.allDay);
}

/** What the AI is told about actions, with today's date and time so it can work out "tomorrow at 7". */
export function actionsPrompt(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const weekday = now.toLocaleDateString('en-GB', { weekday: 'long' });
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  // Placeholders, not sample values: a small model copies sample days and times into its answer.
  return [
    "You can set alarms and timers in the phone's Clock app and add events to its calendar. When asked to, reply with " +
      'one short sentence saying it is ready, such as "Here it is: tap the card to set it.", then put each action ' +
      'alone on its own line at the end, in exactly one of these forms:',
    '[[alarm HH:MM | label]] with a 24-hour time. To repeat it, add the days they asked for: [[alarm HH:MM | label | days]], ' +
      'with days written as mon tue wed thu fri sat sun, or weekdays, weekends or daily.',
    '[[timer length | label]] with lengths like 45s, 10m or 1h30m.',
    '[[event YYYY-MM-DD HH:MM | length | title]], or for a whole day: [[event YYYY-MM-DD | all day | title]].',
    "Nothing happens until they tap the card, so never write that you've set, added or started anything. Don't work " +
      'out the weekday of a date: the card shows it. If the time or date is unclear, ask first. Only add an action ' +
      `line when they ask for one. It is now ${weekday}, ${today}, ${pad(now.getHours())}:${pad(now.getMinutes())}.`,
  ].join('\n');
}
