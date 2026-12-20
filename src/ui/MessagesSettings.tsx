// Settings → Messages (Android): switch on reading messages, give Android's notification access, choose the apps,
// how long messages are kept, and delete them. Everything here is kept by the phone itself (modules/aislet-messages),
// not in the app's settings, so it is never synced, exported or backed up.
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Button, Checkbox, Chip, Divider, List, Switch, Text, useTheme } from 'react-native-paper';
import {
  KEEP_DAYS, type MessageApp, type MessageSettings, clearMessages, configureMessages, keptMessages, messageAccess,
  messageApps, messageSettings, openAppInfo, openMessageAccess,
} from '../messages';
import { tap } from './actions';
import { confirm } from './confirm';
import { Row } from './rows';

export function MessagesSettings({ onToast }: { onToast: (message: string) => void }) {
  const theme = useTheme();
  const [settings, setSettings] = useState<MessageSettings>(messageSettings);
  const [access, setAccess] = useState(messageAccess);
  const [apps, setApps] = useState<MessageApp[]>([]);
  const [kept, setKept] = useState(keptMessages);

  const refresh = useCallback(() => {
    setSettings(messageSettings());
    setAccess(messageAccess());
    setKept(keptMessages());
    messageApps().then(setApps).catch(() => setApps([]));
  }, []);
  // Coming back from Android's settings (where access is given) shows the new state straight away.
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const save = (next: MessageSettings) => {
    try {
      configureMessages(next);
    } catch {
      onToast("Couldn't save that. Try again.");
    }
    refresh();
  };
  const count = (n: number) => `${n} ${n === 1 ? 'message' : 'messages'}`;

  const toggle = async () => {
    tap();
    if (!settings.on) {
      save({ ...settings, on: true });
      return;
    }
    const sure = kept === 0 || await confirm('Stop reading messages?', `The ${count(kept)} kept on this phone will be deleted.`, 'Stop and delete');
    if (sure) save({ ...settings, on: false });
  };

  const choose = async (app: MessageApp) => {
    tap();
    if (app.chosen && app.kept > 0
      && !(await confirm(`Stop keeping ${app.label}?`, `The ${count(app.kept)} kept from it will be deleted.`, 'Stop and delete'))) return;
    const chosen = app.chosen ? settings.apps.filter((id) => id !== app.id) : [...settings.apps, app.id];
    save({ ...settings, apps: chosen });
  };

  const muted = { color: theme.colors.onSurfaceVariant };
  return (
    <>
      <Row
        title="Read messages"
        description="Keeps a copy of new messages from the apps you choose, on this phone only, so a chat can summarise them when you ask."
        left={(p) => <List.Icon {...p} icon="message-text-outline" />}
        right={(p) => <Switch style={p.style} value={settings.on} onValueChange={toggle} accessibilityLabel="Read messages" />}
      />
      {settings.on && !access && (
        <>
          <Divider />
          <Row
            title="Allow notification access"
            description={'Android has to allow this for Aislet. If the switch there is greyed out, open App info, tap the three dots at the top right, choose "Allow restricted settings", then come back and try again.'}
            descriptionNumberOfLines={6}
            left={(p) => <List.Icon {...p} icon="shield-key-outline" color={theme.colors.error} />}
          />
          <View style={styles.buttons}>
            <Button mode="contained-tonal" compact onPress={() => { tap(); openMessageAccess(); }}>Open notification access</Button>
            <Button mode="text" compact onPress={() => { tap(); openAppInfo(); }}>App info</Button>
          </View>
        </>
      )}
      {settings.on && access && (
        <>
          <Divider />
          <Text variant="labelLarge" style={[styles.head, muted]}>Apps to keep messages from</Text>
          {!apps.length && (
            <Text variant="bodySmall" style={[styles.note, muted]}>
              No messaging apps found yet. An app shows here once it sends a message notification.
            </Text>
          )}
          {apps.map((app) => (
            <Checkbox.Item
              key={app.id}
              label={app.kept ? `${app.label} · ${app.kept} kept` : app.label}
              status={app.chosen ? 'checked' : 'unchecked'}
              onPress={() => { void choose(app); }}
              mode="android"
              position="leading"
              labelStyle={styles.appLabel}
            />
          ))}
          {!settings.apps.length && apps.length > 0 && (
            <Text variant="bodySmall" style={[styles.note, muted]}>Nothing is kept until you tick an app.</Text>
          )}
          <Divider />
          <Text variant="labelLarge" style={[styles.head, muted]}>Keep messages for</Text>
          <View style={styles.chips}>
            {KEEP_DAYS.map((d) => (
              <Chip
                key={d} compact mode={d === settings.keepDays ? 'flat' : 'outlined'} selected={d === settings.keepDays}
                onPress={() => { tap(); save({ ...settings, keepDays: d }); }}
              >
                {d === 1 ? '1 day' : `${d} days`}
              </Chip>
            ))}
          </View>
          <Divider />
          <Row
            title="Delete kept messages"
            description={kept ? `${count(kept)} kept on this phone` : 'None kept at the moment'}
            left={(p) => <List.Icon {...p} icon="trash-can-outline" />}
            right={(p) => (
              <Button
                mode="contained-tonal" compact style={p.style} disabled={!kept}
                onPress={async () => {
                  if (!(await confirm('Delete kept messages?', `All ${count(kept)} will be deleted from this phone.`, 'Delete'))) return;
                  try {
                    clearMessages();
                    onToast('Kept messages deleted.');
                  } catch {
                    onToast("Couldn't delete them. Try again.");
                  }
                  refresh();
                }}
              >
                Delete
              </Button>
            )}
          />
        </>
      )}
    </>
  );
}

/** What Settings says under the Messages section: exactly what this reads, keeps and sends. Keep it true. */
export const MESSAGES_FOOTER =
  'Android\'s notification access lets an app see every notification. Aislet keeps only messages from the apps you tick, ' +
  'leaves out one-time codes, and reads them only when you attach them to a chat (the paperclip, then Messages). They ' +
  'stay in Aislet\'s own storage on this phone: never synced, backed up or sent online. When your laptop is answering, ' +
  'the messages you attach go to it over your private link, like the rest of that chat. Only the summary is saved.';

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  head: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 2 },
  note: { paddingHorizontal: 16, paddingVertical: 8 },
  appLabel: { textAlign: 'left' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
});
