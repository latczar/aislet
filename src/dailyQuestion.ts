// The question a day on Android (modules/aislet-question): one notification a day asking something about you.
// Answers given in the notification wait on the phone until the app opens and learns from them. Tapping the
// notification opens Aislet with aislet://question plus this install's secret token, like the widget's links, so
// another app can't make Aislet open a question chat.
import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef } from 'react';
import { Linking, PermissionsAndroid, Platform } from 'react-native';

export interface NotificationAnswer {
  question: string;
  answer: string;
  at: number; // when they answered, in ms
}

interface NativeQuestion {
  configure(on: boolean, hour: number, minute: number, questions: string[]): Promise<void>;
  askNow(): Promise<boolean>;
  takeAnswers(): NotificationAnswer[];
  takeAsked(): string[];
  takeShown(): string | null;
  token(): string;
  allowed(): boolean;
  openSettings(): void;
}

const native = requireOptionalNativeModule<NativeQuestion>('AisletQuestion');
let initialChecked = false; // the link that started the app is handled once, even if the screen remounts

/** Whether this device can have a question a day (Android builds that include modules/aislet-question). */
export const questionSupported = native != null;

/** Turns it on or off at `hour`:`minute` with the next questions to ask; also puts back an alarm Android dropped. */
export async function configureQuestions(on: boolean, hour: number, minute: number, questions: string[]): Promise<void> {
  if (native) await native.configure(on, hour, minute, questions);
}

/** Shows the next question now, to see what it's like; the daily one still comes. False if it can't. */
export async function askNow(): Promise<boolean> {
  return native ? native.askNow() : false;
}

/** Answers given in the notification since the app last looked (and forgets them on the phone's side). */
export function takeAnswers(): NotificationAnswer[] {
  try {
    return native ? native.takeAnswers() : [];
  } catch {
    return [];
  }
}

/** Questions shown since the app last looked. */
export function takeAsked(): string[] {
  try {
    return native ? native.takeAsked() : [];
  } catch {
    return [];
  }
}

/** Whether Android lets Aislet show notifications. */
export function notificationsAllowed(): boolean {
  try {
    return native ? native.allowed() : false;
  } catch {
    return false;
  }
}

/** Opens Android's notification settings for Aislet. */
export function openNotificationSettings(): void {
  try {
    native?.openSettings();
  } catch {
    Linking.openSettings().catch(() => undefined);
  }
}

/**
 * Asks Android for permission to show notifications (Android 13 and later ask; earlier versions allow it unless
 * it was switched off in the phone's settings). 'blocked' means Android won't ask again: only its settings can.
 */
export async function askForNotifications(): Promise<'granted' | 'denied' | 'blocked'> {
  if (!native) return 'blocked';
  if (notificationsAllowed()) return 'granted';
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return 'blocked';
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => 'denied');
  if (result === PermissionsAndroid.RESULTS.GRANTED || notificationsAllowed()) return 'granted';
  return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? 'blocked' : 'denied';
}

/** Whether a link is the notification's, with this install's token and nothing else. */
export function isQuestionLink(url: string, token: string): boolean {
  const m = /^aislet:\/\/question\?k=([0-9a-f]{32})$/.exec(url);
  if (!m || !token || m[1].length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < token.length; i++) diff |= m[1].charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}

/** Calls `onQuestion` with the question when the app is opened from its notification, including from cold. */
export function useQuestionLinks(onQuestion: (question: string) => void) {
  const callback = useRef(onQuestion);
  callback.current = onQuestion;
  useEffect(() => {
    if (!native) return;
    const q = native;
    const open = (url: string | null | undefined) => {
      if (!url) return;
      try {
        if (!isQuestionLink(url, q.token())) return;
        const question = q.takeShown();
        if (question) callback.current(question);
      } catch {
        // the notification has gone: nothing to open
      }
    };
    if (!initialChecked) {
      initialChecked = true;
      Linking.getInitialURL().then(open).catch(() => undefined);
    }
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => sub.remove();
  }, []);
}
