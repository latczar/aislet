// The question a day's switch and time (Android), in Settings → Memory and on the Memory page.
import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { Button, Divider, List, Menu, Switch } from 'react-native-paper';
import { askForNotifications, askNow, notificationsAllowed, openNotificationSettings } from '../dailyQuestion';
import { QUESTION_TIMES, parseTime } from '../questions';
import { useStore } from '../store';
import { useBackCloses } from './back';
import { Row } from './rows';

/** "today at 19:00" or "tomorrow at 19:00": when the first question comes. */
function firstAsk(time: string, now = new Date()): string {
  const { hour, minute } = parseTime(time);
  const later = hour * 60 + minute > now.getHours() * 60 + now.getMinutes();
  return `${later ? 'today' : 'tomorrow'} at ${time}`;
}

/** Only shown where questionSupported is true. */
export function QuestionRows({ onToast }: { onToast: (message: string) => void }) {
  const { settings, setDailyQuestion } = useStore();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useBackCloses(open, close);
  const on = settings.dailyQuestion;

  const toggle = async (value: boolean) => {
    try {
      if (value) {
        const allowed = await askForNotifications();
        if (allowed === 'denied') {
          onToast('It needs to show notifications to ask. Turn it on again whenever you like.');
          return;
        }
        if (allowed === 'blocked') {
          onToast("Notifications are off for Aislet. Turn them on in your phone's settings, then switch this on again.");
          openNotificationSettings();
          return;
        }
      }
      await setDailyQuestion(value);
      onToast(value ? `The first question comes ${firstAsk(settings.questionTime)}.` : 'No more daily questions.');
    } catch {
      onToast("Couldn't change that just now. Try again.");
    }
  };

  const choose = async (time: string) => {
    setOpen(false);
    try {
      await setDailyQuestion(true, time);
    } catch {
      onToast("Couldn't change the time just now. Try again.");
    }
  };

  return (
    <>
      <Row
        title="A question a day"
        description={on
          ? `A notification at ${settings.questionTime} asks one thing about you. Answer it there, or tap it to answer in a chat.`
          : 'A notification asks one thing about you each day, so it gets to know you a little at a time.'}
        left={(p) => <List.Icon {...p} icon="bell-ring-outline" />}
        right={(p) => <Switch style={p.style} value={on} onValueChange={toggle} />}
      />
      {on && (
        <>
          <Divider />
          <Row
            title="When it asks"
            description={`At ${settings.questionTime}. Answers are learnt from when you next open Aislet.`}
            left={(p) => <List.Icon {...p} icon="clock-outline" />}
            right={(p) => (
              <View style={p.style}>
                <Menu
                  visible={open}
                  onDismiss={close}
                  anchorPosition="bottom"
                  anchor={<Button mode="contained-tonal" compact onPress={() => setOpen(true)}>Change</Button>}
                >
                  {QUESTION_TIMES.map((t) => (
                    <Menu.Item key={t} title={t} trailingIcon={settings.questionTime === t ? 'check' : undefined} onPress={() => choose(t)} />
                  ))}
                </Menu>
              </View>
            )}
          />
          <Divider />
          <Row
            title="Try one now"
            description="Sends the next question straight away, to see what it's like"
            left={(p) => <List.Icon {...p} icon="bell-outline" />}
            right={(p) => (
              <Button
                mode="contained-tonal" compact style={p.style}
                onPress={async () => {
                  const sent = await askNow().catch(() => false);
                  if (!sent) {
                    onToast(notificationsAllowed()
                      ? 'No new questions just now. Check back in a few days.'
                      : "Notifications are off for Aislet. Turn them on in your phone's settings.");
                  }
                }}
              >
                Ask now
              </Button>
            )}
          />
        </>
      )}
    </>
  );
}
