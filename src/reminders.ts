// Follow-up reminders on Android (modules/aislet-question, Reminders.kt): set from the offer under a reply when you
// say you need to do something (src/todos.ts). They live on the phone; at their time a notification shows them,
// with Done and Tomorrow.
import { requireOptionalNativeModule } from 'expo';

export interface Reminder {
  id: string;
  text: string;
  at: number;    // when it goes off, in ms
  due: boolean;  // it has gone off and isn't done yet
}

interface NativeReminders {
  remind(id: string, text: string, at: number): Promise<boolean>;
  cancelReminder(id: string): Promise<void>;
  reminders(): Reminder[];
}

const native = requireOptionalNativeModule<NativeReminders>('AisletQuestion');

/** Whether this device can set reminders (Android builds that include them). */
export const remindersSupported = native != null && typeof native.remind === 'function';

/** Sets a reminder; false if it couldn't be (too many, or a time gone by). */
export async function remind(id: string, text: string, at: number): Promise<boolean> {
  return remindersSupported ? native!.remind(id, text, at) : false;
}

export async function cancelReminder(id: string): Promise<void> {
  if (remindersSupported) await native!.cancelReminder(id);
}

/** Every reminder, soonest first. */
export function listReminders(): Reminder[] {
  try {
    return remindersSupported ? native!.reminders() : [];
  } catch {
    return [];
  }
}

/** "Thu 09:00", or "today 19:00" / "tomorrow 09:00": when a reminder goes off, briefly. */
export function whenLabel(at: number, now = new Date()): string {
  const d = new Date(at);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  if (diff === 0) return `today ${time}`;
  if (diff === 1) return `tomorrow ${time}`;
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return diff > 1 && diff < 7 ? `${days[d.getDay()]} ${time}` : `${days[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]} ${time}`;
}
