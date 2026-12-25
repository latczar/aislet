// Choosing which messages a chat should read (the paperclip → Messages): a period, then everything in it or one
// conversation. Only the choice goes with the message; the messages themselves are read when it's sent.
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Chip, Dialog, Divider, Portal, Text, useTheme } from 'react-native-paper';
import { Row, RowIcon } from './rows';
import { type Conversation, PERIODS, type Period, conversations, periodStart } from '../messages';
import type { Message } from '../types';
import { FONT } from './theme';

type Texts = NonNullable<Message['texts']>;

export function MessagesPicker({ visible, onDismiss, onPick }: {
  visible: boolean; onDismiss: () => void; onPick: (texts: Texts) => void;
}) {
  const theme = useTheme();
  const [period, setPeriod] = useState<Period>('today');
  const [list, setList] = useState<Conversation[] | null>(null);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    if (!visible) return undefined;
    let live = true;
    setList(null);
    setProblem(false);
    conversations(periodStart(period))
      .then((found) => { if (live) setList(found); })
      .catch(() => { if (live) { setList([]); setProblem(true); } });
    return () => { live = false; };
  }, [visible, period]);

  const when = PERIODS.find((p) => p.id === period)!.label.toLowerCase();
  const total = list?.reduce((n, c) => n + c.count, 0) ?? 0;
  const count = (n: number) => `${n} ${n === 1 ? 'message' : 'messages'}`;
  const pick = (app: string, name: string, label: string) => onPick({ app, name, since: periodStart(period), label });
  const muted = { color: theme.colors.onSurfaceVariant };

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialog}>
        <Dialog.Title style={styles.title}>Read messages</Dialog.Title>
        <View style={styles.periods}>
          {PERIODS.map((p) => (
            <Chip key={p.id} compact mode={p.id === period ? 'flat' : 'outlined'} selected={p.id === period} onPress={() => setPeriod(p.id)}>
              {p.label}
            </Chip>
          ))}
        </View>
        <Dialog.ScrollArea style={styles.scroll}>
          <ScrollView>
            {list === null ? (
              <ActivityIndicator style={styles.wait} accessibilityLabel="Looking for messages" />
            ) : problem ? (
              <Text variant="bodyMedium" style={[styles.empty, muted]}>Couldn't read the kept messages. Close this and try again.</Text>
            ) : !list.length ? (
              <Text variant="bodyMedium" style={[styles.empty, muted]}>
                No messages kept for {when}. Aislet only has messages that arrived after Read messages was switched on, from
                the apps chosen in Settings → Messages.
              </Text>
            ) : (
              <>
                <Row
                  title="Everything"
                  titleStyle={styles.rowTitle}
                  description={`${count(total)} in ${list.length} ${list.length === 1 ? 'chat' : 'chats'}`}
                  left={(p) => <RowIcon {...p} icon="message-text-outline" color={theme.colors.primary} />}
                  onPress={() => pick('', '', `all chats, ${when}`)}
                />
                {list.map((c) => (
                  <View key={`${c.app}|${c.name}`}>
                    <Divider />
                    <Row
                      title={c.name || 'Unnamed chat'}
                      titleNumberOfLines={1}
                      description={`${c.appLabel} · ${count(c.count)}`}
                      left={(p) => <RowIcon {...p} icon="account-outline" />}
                      onPress={() => pick(c.app, c.name, `${c.appLabel}, ${c.name || 'unnamed chat'}, ${when}`)}
                    />
                  </View>
                ))}
              </>
            )}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss}>Cancel</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  dialog: { maxWidth: 480, width: '92%', alignSelf: 'center', maxHeight: '80%' },
  title: { fontFamily: FONT.semibold },
  periods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 24, paddingBottom: 12 },
  scroll: { paddingHorizontal: 0 },
  rowTitle: { fontFamily: FONT.medium },
  wait: { padding: 24 },
  empty: { paddingHorizontal: 24, paddingVertical: 16 },
});
