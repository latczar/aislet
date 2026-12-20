// Reading messages on Android (modules/aislet-messages): with Android's notification access, the phone keeps a
// private copy of new messages from the apps you choose (texts, WhatsApp, LINE and so on), so a chat can summarise
// them when you ask. Off until you switch it on. Nothing here leaves the phone by itself: the copy lives in the
// app's own storage, is never synced or backed up, and is deleted when you switch this off.
import { requireOptionalNativeModule } from 'expo';
import type { PhoneMessage } from './brain';

export interface MessageSettings {
  on: boolean;
  apps: string[];   // the apps (Android package ids) whose messages are kept
  keepDays: number; // older messages are deleted
}

export interface MessageApp {
  id: string;
  label: string;
  chosen: boolean;
  kept: number; // messages kept from it now
}

export interface Conversation {
  app: string;
  appLabel: string;
  name: string;
  count: number;
  latest: number; // ms
}

interface NativeMessages {
  access(): boolean;
  openAccessSettings(): void;
  openAppInfo(): void;
  settings(): MessageSettings;
  configure(on: boolean, apps: string[], keepDays: number): void;
  apps(): Promise<MessageApp[]>;
  conversations(since: number): Promise<Conversation[]>;
  read(app: string, name: string, since: number, limit: number): Promise<PhoneMessage[]>;
  count(): number;
  clear(): void;
}

const native = requireOptionalNativeModule<NativeMessages>('AisletMessages');

/** Whether this device can read messages (Android builds that include the module). */
export const messagesSupported = native != null && typeof native.read === 'function';

const OFF: MessageSettings = { on: false, apps: [], keepDays: 7 };
export const KEEP_DAYS = [1, 3, 7, 30];

/** Android's notification access is switched on for Aislet. */
export function messageAccess(): boolean {
  try {
    return messagesSupported && native!.access();
  } catch {
    return false;
  }
}

export function messageSettings(): MessageSettings {
  try {
    return messagesSupported ? native!.settings() : OFF;
  } catch {
    return OFF;
  }
}

/** Reading is switched on, Android allows it and at least one app is chosen: the chat can offer it. */
export function messagesReady(): boolean {
  const s = messageSettings();
  return s.on && s.apps.length > 0 && messageAccess();
}

/** Saves the choices. Switching off, or unticking an app, deletes what was kept from it. */
export function configureMessages(s: MessageSettings): void {
  if (messagesSupported) native!.configure(s.on, s.apps, s.keepDays);
}

export function openMessageAccess(): void {
  if (messagesSupported) native!.openAccessSettings();
}

/** Aislet's App info page, where Android has "Allow restricted settings" for apps not from a store. */
export function openAppInfo(): void {
  if (messagesSupported) native!.openAppInfo();
}

export async function messageApps(): Promise<MessageApp[]> {
  return messagesSupported ? native!.apps() : [];
}

export async function conversations(since: number): Promise<Conversation[]> {
  return messagesSupported ? native!.conversations(since) : [];
}

/** The newest `limit` messages since a time, oldest first. `app` '' is every chosen app; `name` '' every conversation. */
export async function readMessages(app: string, name: string, since: number, limit = 300): Promise<PhoneMessage[]> {
  return messagesSupported ? native!.read(app, name, since, limit) : [];
}

export function keptMessages(): number {
  try {
    return messagesSupported ? native!.count() : 0;
  } catch {
    return 0;
  }
}

export function clearMessages(): void {
  if (messagesSupported) native!.clear();
}

export type Period = 'today' | 'yesterday' | 'week';
export const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Since yesterday' },
  { id: 'week', label: 'Last 7 days' },
];

/** When a period starts, in ms: midnight today, midnight yesterday, or seven days ago. */
export function periodStart(period: Period, now = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (period === 'today') return midnight;
  if (period === 'yesterday') return midnight - 86_400_000;
  return now.getTime() - 7 * 86_400_000;
}
