import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, AppState, Image, Keyboard, Modal, type NativeScrollEvent, type NativeSyntheticEvent, Platform, Pressable, ScrollView,
  type ScrollViewInstance, StyleSheet, TextInput,
  type TextInputInstance, View, useWindowDimensions,
} from 'react-native';
import { ActivityIndicator, Button, Chip, Divider, Icon, IconButton, Menu, ProgressBar, Snackbar, Surface, Text, useTheme } from 'react-native-paper';
import { personalStarters, titleFrom, worthKeeping } from '../brain';
import { type DeviceAction, actionsSupported, describe, parseActions, runAction, shownText } from '../deviceActions';
import { engine } from '../engine';
import { hubExtract, localHub } from '../hub';
import type { LibraryHit } from '../library';
import { type Learnt, useStore } from '../store';
import type { Message } from '../types';
import { copy, isSpeaking, speak, stopSpeaking, tap } from './actions';
import { cameraSupported, pickDocument, pickPhoto, readBase64, readText } from './attach';
import { formatSize } from './confirm';
import { cancelDownload, startDownload, useDownload } from './downloads';
import { FeatureCard, IconBadge, Pill, SectionLabel } from './libraryBits';
import { Markdown, drafts, linkSite, openLink } from './Markdown';
import { Card } from './rows';
import { Appear } from './motion';
import { FACT_COLOURS, FONT, MINE, RADIUS, STATUS_COLOURS } from './theme';
import type { Incoming } from './share';
import { registerFocus } from './shortcuts';
import { useVoice, voiceSupported } from './voice';
import { askForNotifications, openNotificationSettings } from '../dailyQuestion';
import { cancelReminder, listReminders, remind, remindersSupported, whenLabel } from '../reminders';
import { reminderTimes, todoFrom } from '../todos';
import { messagesReady, messagesSupported } from '../messages';
import { MessagesPicker } from './MessagesPicker';
import { useBackCloses } from './back';

const SUGGESTIONS = [
  { icon: 'calendar-check-outline', title: 'Plan my day', sub: 'Turn my to-dos into a simple plan', prompt: 'Help me plan my day. Ask me what I need to get done first.' },
  { icon: 'lightbulb-on-outline', title: 'Explain something', sub: 'Any topic, in plain English', prompt: 'Explain a topic to me in plain English. Ask me which topic first.' },
  { icon: 'email-edit-outline', title: 'Draft a message', sub: 'Emails, texts or replies', prompt: "Help me draft a message. Ask me who it's for and what I want to say." },
  { icon: 'code-braces', title: 'Help with code', sub: 'Debug, explain or write it', prompt: "I need help with some code. Ask me what I'm working on." },
  { icon: 'chef-hat', title: 'Cook with what I have', sub: 'Meals from your cupboard', prompt: "Suggest something I can cook with what's in my kitchen. Ask me what I have first." },
  { icon: 'airplane', title: 'Plan a trip', sub: 'Where to go and what to see', prompt: 'Help me plan a trip. Ask me where I want to go and what I enjoy first.' },
  { icon: 'translate', title: 'Practise a language', sub: 'Chat at your level', prompt: 'Help me practise a language. Ask me which one and how much I know first.' },
  { icon: 'wallet-outline', title: 'Make a budget', sub: 'A simple monthly plan', prompt: 'Help me make a simple monthly budget. Ask me about my income and spending first.' },
  { icon: 'run', title: 'Get moving', sub: 'Exercise you can stick to', prompt: 'Help me plan some exercise I can stick to. Ask me about my goals and how much time I have first.' },
  { icon: 'head-lightbulb-outline', title: 'Brainstorm ideas', sub: 'For anything at all', prompt: "Brainstorm ideas with me. Ask me what they're for first." },
  { icon: 'spellcheck', title: 'Improve my writing', sub: 'Clearer, shorter, kinder', prompt: 'Help me improve some writing. Ask me to paste it first.' },
  { icon: 'gift-outline', title: 'Gift ideas', sub: 'Something they will like', prompt: "Help me think of a gift. Ask me who it's for and what they like first." },
  { icon: 'scale-balance', title: 'Weigh up a decision', sub: 'Pros, cons and a nudge', prompt: "Help me weigh up a decision. Ask me what I'm deciding first." },
  { icon: 'help-circle-outline', title: 'Quiz me', sub: 'Learn by answering', prompt: 'Quiz me on a topic to help me learn it. Ask me which topic first.' },
  { icon: 'hammer-wrench', title: 'Fix something at home', sub: 'Step-by-step help', prompt: "Help me fix something at home. Ask me what's wrong first." },
  { icon: 'feather', title: 'Write a short story', sub: 'Yours to steer', prompt: 'Write a short story with me. Ask me what it should be about first.' },
];
const IDEAS_SHOWN = 6;

/** A different handful of ideas each time the new-chat page opens (a quick shuffle: no model time). */
function someIdeas(): typeof SUGGESTIONS {
  const pool = [...SUGGESTIONS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, IDEAS_SHOWN);
}

function greeting(name: string): string {
  const h = new Date().getHours();
  const part = h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return name ? `${part}, ${name}` : part;
}

/** Title and live status, shown at the top of the chat. */
export function ChatHeader({ left, right }: { left?: React.ReactNode; right?: React.ReactNode }) {
  const theme = useTheme();
  const { chat, status } = useStore();
  const colour = !status || status.starting ? STATUS_COLOURS.checking : status.ready ? STATUS_COLOURS.ready : STATUS_COLOURS.problem;
  return (
    <View style={[styles.header, { borderBottomColor: theme.colors.outlineVariant }]}>
      <View style={styles.headerSide}>{left}</View>
      <View style={styles.headerMid}>
        <Text variant="titleMedium" numberOfLines={1} style={{ fontFamily: FONT.semibold }}>{chat?.title ?? 'New chat'}</Text>
        <View style={styles.statusRow}>
          <View style={[styles.dot, { backgroundColor: colour }]} />
          <Text variant="labelSmall" numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>
            {!status ? 'Starting…' : status.ready ? `${status.label} · private` : status.label}
          </Text>
        </View>
      </View>
      <View style={[styles.headerSide, styles.headerRight]}>{right}</View>
    </View>
  );
}

function ThinkingDots() {
  const theme = useTheme();
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(anim, { toValue: 3, duration: 1200, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [anim]);
  return (
    <View style={styles.dots}>
      {[0, 1, 2].map((i) => (
        <Animated.View
          key={i}
          style={[styles.thinkDot, {
            backgroundColor: theme.colors.onSurfaceVariant,
            opacity: anim.interpolate({ inputRange: [i, i + 0.5, i + 1, 3], outputRange: [0.3, 1, 0.3, 0.3], extrapolate: 'clamp' }),
          }]}
        />
      ))}
    </View>
  );
}

function SetupCard({ onOpenSettings }: { onOpenSettings: () => void }) {
  const theme = useTheme();
  const { refreshStatus, settings } = useStore();
  const model = engine.models?.chatModels().find((m) => m.id === settings.modelId) ?? engine.models?.chatModels()[0];
  const dl = useDownload(model?.id ?? '');
  if (!model) return null;
  return (
    <Surface style={[styles.setup, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]} elevation={0}>
      <Text variant="titleMedium" style={{ fontFamily: FONT.semibold }}>Set up your private AI</Text>
      <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
        Download {model.name} once ({formatSize(model.size)}, a few minutes on Wi-Fi). After that it runs entirely on this phone, even with no signal.
      </Text>
      {dl.progress !== null ? (
        <View style={styles.setupProgress}>
          <ProgressBar progress={dl.progress} style={styles.bar} />
          <View style={styles.rowBetween}>
            <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {Math.round(dl.progress * 100)}% · keep the app open
            </Text>
            <Button compact onPress={() => cancelDownload(model.id)}>Cancel</Button>
          </View>
        </View>
      ) : (
        <View style={styles.rowBetween}>
          <Button mode="text" compact onPress={onOpenSettings}>Other models</Button>
          <Button mode="contained" icon="download" onPress={() => startDownload(model.id, refreshStatus)}>Download</Button>
        </View>
      )}
      {dl.problem && <Text variant="bodySmall" style={{ color: theme.colors.error }}>{dl.problem}</Text>}
    </Surface>
  );
}

const INTERVIEW = { icon: 'account-heart-outline', title: 'Get to know me', sub: 'A quick chat so it learns about you', prompt: '' };

/** When a chat was last used, briefly: a time today, else the day. */
function when(ts: number): string {
  const d = new Date(ts);
  const today = new Date().setHours(0, 0, 0, 0);
  if (ts >= today) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (ts >= today - 86_400_000) return 'Yesterday';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

/**
 * A new chat's page: things to start from rather than an empty screen. Next steps on your own goal and project,
 * the chats you were in (on the phone; the PC lists them beside it), and a few ideas. All from what's on the device:
 * no model time is spent on it.
 */
function Welcome({ onOpenSettings }: { onOpenSettings: () => void }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { settings, status, send, memories, startInterview, libraries, chats, openChat } = useStore();
  const ready = !!status?.ready;
  const knowsLittle = memories.length < 5;
  const forYou = useMemo(() => (knowsLittle ? [] : personalStarters(settings.name, memories)), [knowsLittle, memories, settings.name]);
  const recent = useMemo(() => (width >= 900 ? [] : chats.filter((c) => !c.archived).sort((a, b) => b.updated - a.updated).slice(0, 3)), [chats, width]);
  const ideas = useMemo(someIdeas, []);
  const muted = { color: theme.colors.onSurfaceVariant };
  const card = { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant };
  // A starter made from a goal or a project wears that kind of fact's colour, as it does on the Memory page.
  const colourOf = (icon: string) => {
    const kind = icon === 'flag-outline' ? 'goals' : icon === 'briefcase-outline' ? 'projects' : '';
    return kind ? FACT_COLOURS[kind][theme.dark ? 1 : 0] : undefined;
  };
  /** One row in a card of things to start from: a badge, a title over a line, or a title with a time beside it. */
  const row = (key: string, icon: string, title: string, sub: string, onPress: () => void, disabled = false, aside = '') => (
    <Pressable
      key={key} disabled={disabled} onPress={() => { tap(); onPress(); }}
      style={({ pressed }) => [styles.homeRow, pressed && { backgroundColor: theme.colors.surfaceVariant }, disabled && styles.dim]}
    >
      <IconBadge icon={icon} colour={colourOf(icon)} size={36} />
      <View style={styles.flex}>
        <Text variant="titleSmall" numberOfLines={1} style={styles.homeTitle}>{title}</Text>
        {!!sub && <Text variant="bodySmall" numberOfLines={1} style={muted}>{sub}</Text>}
      </View>
      {!!aside && <Text variant="labelMedium" style={muted}>{aside}</Text>}
    </Pressable>
  );
  const rows = (list: React.ReactNode[]) => (
    <Card>
      {list.map((r, i) => (
        <View key={i}>
          {i > 0 && <Divider style={styles.homeInset} />}
          {r}
        </View>
      ))}
    </Card>
  );
  return (
    <View style={styles.home}>
      <View style={styles.homeHead}>
        <Image source={require('../../assets/icon.png')} style={styles.homeLogo} />
        <View style={styles.flex}>
          <Text variant="headlineSmall" style={styles.homeGreeting}>{greeting(settings.name)}</Text>
          <Text variant="bodyMedium" style={muted}>Everything stays on this device.</Text>
        </View>
      </View>
      {libraries.lostAccess && settings.useLibraries && (
        <Surface style={[styles.notice, card]} elevation={0}>
          <Text variant="bodyMedium" style={[muted, styles.flex]}>
            Your libraries aren't being searched: All files access is off.
          </Text>
          <Button compact mode="contained-tonal" onPress={onOpenSettings}>Settings</Button>
        </Surface>
      )}
      {status?.needsModel ? (
        <SetupCard onOpenSettings={onOpenSettings} />
      ) : (
        <>
          {knowsLittle && (
            <FeatureCard icon={INTERVIEW.icon} title={INTERVIEW.title} about="A short chat so it can suggest things for you">
              <Pill icon="play" label="Start" disabled={!ready} accessibilityLabel="Start Get to know me" onPress={() => { tap(); startInterview(); }} />
            </FeatureCard>
          )}
          {forYou.length > 0 && (
            <View style={styles.homeGroup}>
              <SectionLabel>For you</SectionLabel>
              {rows(forYou.map((s) => row(s.title, s.icon, s.title, s.sub, () => send(s.prompt), !ready)))}
            </View>
          )}
          {recent.length > 0 && (
            <View style={styles.homeGroup}>
              <SectionLabel>Pick up where you left off</SectionLabel>
              {rows(recent.map((c) => row(c.id, c.pinned ? 'pin-outline' : 'message-text-outline', c.title, '', () => { openChat(c.id).catch(() => undefined); }, false, when(c.updated))))}
            </View>
          )}
          <View style={styles.homeGroup}>
            <SectionLabel>Ideas</SectionLabel>
            <View style={styles.chips}>
              {ideas.map((s) => (
                <Chip key={s.title} icon={s.icon} compact mode="outlined" disabled={!ready} onPress={() => { tap(); send(s.prompt); }}
                  style={[styles.chip, card]}>
                  {s.title}
                </Chip>
              ))}
            </View>
          </View>
        </>
      )}
    </View>
  );
}

/** An alarm, timer or event the AI proposed. Nothing happens until it's tapped; then the phone's own app takes over. */
function ActionCard({ action }: { action: DeviceAction }) {
  const theme = useTheme();
  const [state, setState] = useState<'ready' | 'busy' | 'opened'>('ready');
  const [problem, setProblem] = useState('');
  const d = describe(action);
  const go = async () => {
    tap();
    setProblem('');
    setState('busy');
    try {
      await runAction(action);
      setState('opened');
    } catch (e) {
      setProblem(actionProblem(e));
      setState('ready');
    }
  };
  return (
    <Surface style={[styles.actionCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]} elevation={0}>
      <View style={styles.actionCardRow}>
        <Icon source={d.icon} size={22} color={theme.colors.onSurface} />
        <View style={styles.flex}>
          <Text variant="titleSmall" style={{ fontFamily: FONT.semibold }}>{d.title}</Text>
          {!!d.detail && <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>{d.detail}</Text>}
        </View>
        {actionsSupported && (
          <Button
            mode="contained-tonal" compact icon={state === 'opened' ? 'check' : undefined}
            loading={state === 'busy'} disabled={state !== 'ready'} onPress={go}
          >
            {state === 'opened' ? 'Opened' : d.button}
          </Button>
        )}
      </View>
      {!!d.warning && <Text variant="bodySmall" style={{ color: theme.colors.error }}>{d.warning}</Text>}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {actionsSupported
          ? `Opens your ${action.kind === 'event' ? 'calendar' : 'clock'} app to check and keep it.`
          : 'Set it from Aislet on your phone.'}
      </Text>
      {!!problem && <Text variant="bodySmall" style={{ color: theme.colors.error }}>{problem}</Text>}
    </Surface>
  );
}

/** The readable part of a native module's error, without Expo's "Call to function … rejected" wrapping. */
function actionProblem(e: unknown): string {
  const message = (e as Error)?.message ?? '';
  const reason = message.split('Caused by:').pop()?.replace(/^\s*[\w.$]+(Exception|Error):\s*/, '').trim();
  return reason || "Couldn't open it. Try again, or set it in the app yourself.";
}

/** The pages a web search found, one link per site, so it's always clear where an answer may have come from. */
function Sources({ sources }: { sources: { title: string; url: string }[] }) {
  const theme = useTheme();
  const sites = sources.flatMap((s) => { const site = linkSite(s.url); return site ? [{ site: site.replace(/^www\./, ''), url: s.url }] : []; })
    .filter((s, i, all) => all.findIndex((o) => o.site === s.site) === i);
  if (!sites.length) return null;
  return (
    <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
      Sources:{' '}
      {sites.map((s, i) => (
        <React.Fragment key={s.url}>
          {i > 0 && ' · '}
          <Text style={{ color: theme.colors.tertiary, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => openLink(s.url)}>
            {s.site}
          </Text>
        </React.Fragment>
      ))}
    </Text>
  );
}

type AssistantProps = {
  index: number; text: string; asked: string; last: boolean; streaming: boolean; busy: boolean; noted?: Learnt[]; saved: boolean;
  offerKeep?: boolean; onKeepDismiss?: (index: number) => void; // "Keep this in Notes?" under a plan or list
  // "Remind you to …?" when they said they need to do something (src/todos.ts); remindAt once it's set
  remindTodo?: string; remindAt?: number; onRemind?: (index: number, at: number) => void;
  onRemindUndo?: (index: number) => void; onRemindDismiss?: (index: number) => void;
  searched?: Message['searched']; found?: LibraryHit[]; onRetry: () => void; onSave: (index: number) => void;
  preparing?: boolean; // the phone's model is still loading or reading ahead
  onUndo: (index: number, item: Learnt) => void; onAnswerFrom: (index: number) => void;
  onLibraryChoice: (index: number, book: string, choice: 'always' | 'never') => void;
};

/** A file name that may wrap after its underscores instead of mid-word. The name itself is unchanged: the break marks are invisible. */
const wrappable = (name: string) => name.replace(/_/g, '_\u200B');

/** What a library found for this question, offered after the reply ("Ask first"): answer again using it, or not. */
function LibraryOffer({ index, hits, busy, onAnswerFrom, onLibraryChoice }: {
  index: number; hits: LibraryHit[]; busy: boolean;
  onAnswerFrom: (index: number) => void; onLibraryChoice: (index: number, book: string, choice: 'always' | 'never') => void;
}) {
  const theme = useTheme();
  const [menu, setMenu] = useState(false);
  const first = hits[0];
  const others = new Set(hits.map((h) => h.book).filter((b) => b !== first.book)).size;
  return (
    <View style={[styles.actionCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}>
      <View style={styles.actionCardRow}>
        <Icon source="bookshelf" size={18} color={theme.colors.onSurfaceVariant} />
        <Text variant="bodyMedium" style={styles.flex}>
          Found in <Text style={{ fontFamily: FONT.medium }}>{wrappable(first.book)}</Text>
          {first.title ? `: ${first.title}` : ''}{others ? ` and ${others} more` : ''}
        </Text>
      </View>
      <View style={styles.offerActions}>
        <Menu
          visible={menu}
          onDismiss={() => setMenu(false)}
          anchor={(
            <IconButton
              icon="dots-horizontal" size={18} style={styles.action} iconColor={theme.colors.onSurfaceVariant}
              accessibilityLabel="More choices for this library" onPress={() => setMenu(true)}
            />
          )}
        >
          <Menu.Item leadingIcon="check-all" title={`Always use ${first.book}`} onPress={() => { setMenu(false); onLibraryChoice(index, first.book, 'always'); }} />
          <Menu.Item leadingIcon="close" title={`Never suggest ${first.book}`} onPress={() => { setMenu(false); onLibraryChoice(index, first.book, 'never'); }} />
        </Menu>
        <Button mode="contained-tonal" compact disabled={busy} onPress={() => { tap(); onAnswerFrom(index); }}>Answer from it</Button>
      </View>
    </View>
  );
}

/** "Remind you to renew your passport?" with a few times to pick, or "Reminder set" with Undo once one is picked. */
function RemindOffer({ index, todo, at, onRemind, onUndo, onDismiss }: {
  index: number; todo: string; at?: number; onRemind?: (index: number, at: number) => void;
  onUndo?: (index: number) => void; onDismiss?: (index: number) => void;
}) {
  const theme = useTheme();
  if (at) {
    return (
      <View style={[styles.keep, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}>
        <Icon source="bell-check-outline" size={16} color={theme.colors.primary} />
        <Text variant="labelMedium" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]} numberOfLines={2}>
          Reminder set for {whenLabel(at)}
        </Text>
        <Button compact onPress={() => { tap(); onUndo?.(index); }} accessibilityLabel="Undo the reminder">Undo</Button>
      </View>
    );
  }
  const what = todo.charAt(0).toLowerCase() + todo.slice(1);
  return (
    <View style={[styles.actionCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}>
      <View style={styles.actionCardRow}>
        <Icon source="bell-outline" size={18} color={theme.colors.primary} />
        <Text variant="bodyMedium" style={styles.flex}>Remind you to {what}?</Text>
        <IconButton icon="close" size={16} style={styles.action} accessibilityLabel="No reminder" onPress={() => onDismiss?.(index)} />
      </View>
      <View style={styles.remindTimes}>
        {reminderTimes().map((t) => (
          <Button key={t.label} compact mode="contained-tonal" onPress={() => { tap(); onRemind?.(index, t.at); }} accessibilityLabel={`Remind you ${whenLabel(t.at)}`}>
            {t.label}
          </Button>
        ))}
      </View>
    </View>
  );
}

// Memoised, like UserMessage: while a reply streams, only the message that's changing redraws.
const AssistantMessage = React.memo(function AssistantMessage({
  index, text: reply, asked, last, streaming, busy, noted, saved, searched, found, preparing, onRetry, onSave, onUndo, onAnswerFrom,
  onLibraryChoice, offerKeep, onKeepDismiss, remindTodo, remindAt, onRemind, onRemindUndo, onRemindDismiss,
}: AssistantProps) {
  const theme = useTheme();
  const [speaking, setSpeaking] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => () => stopSpeaking(), []);
  // Action lines like [[alarm 07:30 | Wake up]] become cards and never show as text.
  const { text, actions, unreadable } = useMemo(() => parseActions(reply, streaming, asked), [reply, streaming, asked]);
  // With one draft (a message for them to send), Copy takes just that, not the AI's lines around it.
  const draft = useMemo(() => { const d = drafts(text); return d.length === 1 ? d[0] : null; }, [text]);
  return (
    <View style={styles.aiRow}>
      <Image source={require('../../assets/icon.png')} style={styles.avatar} />
      <View style={styles.aiBody}>
        {searched && (
          <View style={[styles.searched, { backgroundColor: theme.colors.surfaceVariant }]}>
            <Icon source={searched.ok || (streaming && !text) ? 'web' : 'web-off'} size={15} color={theme.colors.onSurfaceVariant} />
            <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant, flexShrink: 1 }} numberOfLines={2}>
              {streaming && !text && searched.ok
                ? `Searching the web for “${searched.query}”…`
                : searched.ok ? `Searched the web for “${searched.query}”` : "Couldn't search the web, so this answer may be out of date"}
            </Text>
          </View>
        )}
        {streaming && !text && preparing && (
          <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>Getting the AI ready…</Text>
        )}
        {text ? <Markdown text={text} /> : streaming ? <ThinkingDots /> : null}
        {!streaming && !!text && !!searched?.sources?.length && <Sources sources={searched.sources} />}
        {!streaming && actions.map((a, i) => <ActionCard key={i} action={a} />)}
        {!streaming && unreadable > 0 && (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            The AI suggested an alarm, timer or event that Aislet couldn't read, so it isn't shown. Try asking again with the date and time.
          </Text>
        )}
        {!!text && !streaming && (
          <View style={styles.actions}>
            <IconButton
              icon={copied ? 'check' : 'content-copy'} size={17} iconColor={theme.colors.onSurfaceVariant} style={styles.action}
              accessibilityLabel={draft ? 'Copy draft' : 'Copy'}
              onPress={async () => { await copy(draft ?? text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
            />
            <IconButton
              icon={speaking ? 'stop-circle-outline' : 'volume-high'} size={17} iconColor={theme.colors.onSurfaceVariant} style={styles.action}
              accessibilityLabel={speaking ? 'Stop reading' : 'Read aloud'}
              onPress={() => {
                if (speaking) { stopSpeaking(); setSpeaking(false); return; }
                setSpeaking(true);
                speak(text, () => setSpeaking(false));
              }}
            />
            <IconButton
              icon={saved ? 'note-check-outline' : 'note-plus-outline'} size={17} iconColor={theme.colors.onSurfaceVariant} style={styles.action}
              disabled={saved} accessibilityLabel={saved ? 'Saved to Notes' : 'Save to Notes'} onPress={() => { tap(); onSave(index); }}
            />
            {last && (
              <IconButton
                icon="refresh" size={17} iconColor={theme.colors.onSurfaceVariant} style={styles.action}
                disabled={busy} accessibilityLabel="Try again" onPress={() => { tap(); onRetry(); }}
              />
            )}
          </View>
        )}
        {offerKeep && !saved && !streaming && (
          <View style={[styles.keep, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]}>
            <Icon source="note-plus-outline" size={16} color={theme.colors.primary} />
            <Text variant="labelMedium" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>Keep this in Notes?</Text>
            <Button compact mode="contained-tonal" onPress={() => { tap(); onSave(index); }} accessibilityLabel="Keep this in Notes">Save</Button>
            <IconButton icon="close" size={16} style={styles.action} accessibilityLabel="Don't keep" onPress={() => onKeepDismiss?.(index)} />
          </View>
        )}
        {!!remindTodo && !streaming && (
          <RemindOffer index={index} todo={remindTodo} at={remindAt} onRemind={onRemind} onUndo={onRemindUndo} onDismiss={onRemindDismiss} />
        )}
        {last && !streaming && !!found?.length && (
          <LibraryOffer index={index} hits={found} busy={busy} onAnswerFrom={onAnswerFrom} onLibraryChoice={onLibraryChoice} />
        )}
        {noted?.map((item) => (
          <View key={item.id} style={[styles.noted, { backgroundColor: theme.colors.secondaryContainer }]}>
            <IconButton icon="brain" size={14} style={styles.notedIcon} iconColor={theme.colors.onSecondaryContainer} />
            <Text variant="labelMedium" style={{ color: theme.colors.onSecondaryContainer, flexShrink: 1 }}>
              {item.was ? `Updated: ${item.fact} (was: ${item.was.fact})` : `Remembered: ${item.fact}`}
            </Text>
            <Button
              compact mode="text" style={styles.undo} labelStyle={styles.undoLabel} textColor={theme.colors.onSecondaryContainer}
              accessibilityLabel={`Undo: ${item.fact}`} onPress={() => { tap(); onUndo(index, item); }}
            >
              Undo
            </Button>
          </View>
        ))}
      </View>
    </View>
  );
});

type UserProps = { message: Message; onCopied: () => void; onEdit?: (text: string) => void };

const UserMessage = React.memo(function UserMessage({ message: m, onCopied, onEdit }: UserProps) {
  const theme = useTheme();
  const shown = m.display ?? m.content;
  return (
    <View style={styles.userCol}>
      {!!m.images?.length && (
        <View style={styles.userThumbs}>
          {m.images.map((b, j) => <Image key={j} source={{ uri: `data:image/jpeg;base64,${b}` }} style={styles.userThumb} />)}
        </View>
      )}
      {m.files?.map((f, j) => (
        <View key={`f${j}`} style={[styles.fileChip, { backgroundColor: theme.colors.surfaceVariant }]}>
          <Icon source="file-document-outline" size={16} color={theme.colors.onSurfaceVariant} />
          <Text variant="labelMedium" numberOfLines={1} style={styles.fileName}>{f.name}</Text>
        </View>
      ))}
      {m.texts && (
        <View style={[styles.fileChip, { backgroundColor: theme.colors.surfaceVariant }]}>
          <Icon source="message-text-outline" size={16} color={theme.colors.onSurfaceVariant} />
          <Text variant="labelMedium" numberOfLines={1} style={styles.fileName}>Messages: {m.texts.label}</Text>
        </View>
      )}
      {!!shown && (
        <Pressable
          onLongPress={async () => { await copy(shown); onCopied(); }}
          style={[styles.userBubble, { backgroundColor: MINE.fill }]}
        >
          <Text variant="bodyLarge" style={{ color: MINE.text, lineHeight: 24 }}>{shown}</Text>
        </Pressable>
      )}
      {!!shown && onEdit && (
        <IconButton
          icon="pencil-outline" size={17} iconColor={theme.colors.onSurfaceVariant} style={styles.action}
          accessibilityLabel="Edit and ask again" onPress={() => { tap(); onEdit(shown); }}
        />
      )}
    </View>
  );
});

/** How many messages a long chat shows when it opens, and how many more each "Show earlier messages" adds. */
const PAGE = 30;
/** How long after a chat opens its height is still settling, as its messages are measured. */
const SETTLE_MS = 1000;

const NEEDS_LAPTOP = 'Reading PDFs needs your laptop. Connect it in Settings → Home, or attach a text file.';

type ComposerProps = {
  ready: boolean; incoming?: Incoming | null; onIncomingTaken?: () => void; talkRequest?: number;
  /** The last message, being reworded: Send replaces it and its reply. */
  edit?: { text: string } | null; onEditDone?: () => void;
};

// Hands-free: listen → send what was heard → read the answer aloud → listen again. The microphone is never on
// while an answer is being written or read aloud, and it all stops after a quiet moment, a tap on End, or
// when the app goes to the background.
type HandsFree = 'off' | 'listening' | 'thinking' | 'speaking';
const HANDS_FREE_LABEL: Record<HandsFree, string> = { off: '', listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…' };
const HANDS_FREE_HINT: Record<HandsFree, string> = {
  off: '', listening: 'Speak now. It stops when you go quiet.', thinking: 'Writing the answer.', speaking: 'It listens again when the answer ends.',
};
const HANDS_FREE_ICON: Record<HandsFree, string> = { off: 'waveform', listening: 'microphone', thinking: 'dots-horizontal', speaking: 'volume-high' };

function Composer({ ready, incoming, onIncomingTaken, talkRequest = 0, edit, onEditDone }: ComposerProps) {
  const theme = useTheme();
  const { busy, send, resend, stop, hub, settings, status, chat, error } = useStore();
  const [text, setText] = useState('');
  const [height, setHeight] = useState(24);
  const [images, setImages] = useState<string[]>([]);
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  const [pdfs, setPdfs] = useState<{ name: string; base64: string }[]>([]); // shared PDFs waiting for the laptop
  const [web, setWeb] = useState(false); // the globe: search the web for the next message
  const [menu, setMenu] = useState(false);
  // Messages on the phone to read for the next message (Settings → Messages), and the dialog that picks them.
  const [texts, setTexts] = useState<Message['texts']>(undefined);
  const [picking, setPicking] = useState(false);
  const [canRead, setCanRead] = useState(false);
  // Paper places a menu by the window's full height, which on a phone puts its last item under Android's own
  // navigation bar. Open it just above the paperclip instead: measure the button, and anchor the menu that far up.
  const attachRef = useRef<React.ComponentRef<typeof View>>(null);
  const [attachAt, setAttachAt] = useState({ x: 0, y: 0 });
  const openAttach = () => {
    tap();
    const readable = messagesReady();
    setCanRead(readable);
    const height = ((cameraSupported ? 3 : 2) + (messagesSupported ? 1 : 0)) * 48 + 16; // Paper's menu items are 48 high, plus padding
    // Let go of the message box first: with it still focused, the menu's own keyboard handling swallowed the tap.
    input.current?.blur();
    Keyboard.dismiss();
    setTimeout(() => {
      if (!attachRef.current) { setMenu(true); return; }
      attachRef.current.measureInWindow((x: number, y: number) => { setAttachAt({ x, y: Math.max(8, y - height - 4) }); setMenu(true); });
    }, 120);
  };
  const closeMenu = useCallback(() => setMenu(false), []);
  useBackCloses(menu, closeMenu);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const before = useRef('');
  const input = useRef<TextInputInstance>(null);
  useEffect(() => registerFocus('message', () => input.current?.focus()), []);
  const [handsFree, setHandsFreeState] = useState<HandsFree>('off');
  const phase = useRef<HandsFree>('off');
  const setHandsFree = (p: HandsFree) => { phase.current = p; setHandsFreeState(p); };
  const [heard, setHeard] = useState(''); // what hands-free is hearing, shown as it comes
  const said = useRef('');                // the final words, sent when listening ends
  const replyStarted = useRef(false);
  const voice = useVoice((words, final) => {
    if (phase.current !== 'off') {
      if (phase.current !== 'listening') return;
      setHeard(words);
      if (final) said.current = words.trim();
      return;
    }
    setText(before.current ? `${before.current} ${words}` : words);
    if (final) before.current = '';
  }, (failed) => {
    if (phase.current !== 'listening') return;
    const words = said.current;
    said.current = '';
    if (failed) return endHandsFree(); // the reason shows above the box
    if (!words) return endHandsFree('Hands-free stopped: no speech heard.');
    setHandsFree('thinking');
    replyStarted.current = false;
    send(words);
  });

  const listen = async () => {
    said.current = '';
    setHeard('');
    setHandsFree('listening');
    const started = await voice.start();
    if (phase.current !== 'listening') { if (started) voice.abort(); return; } // ended while starting: keep the mic off
    if (!started) endHandsFree();
  };

  function endHandsFree(note?: string) {
    const was = phase.current;
    if (was === 'off') return;
    setHandsFree('off');
    setHeard('');
    said.current = '';
    if (was === 'listening') voice.abort();
    if (was === 'speaking') stopSpeaking();
    if (note) setProblem(note);
  }

  const preparing = useRef(false);
  const startHandsFree = async () => {
    if (!ready || busy || phase.current !== 'off' || preparing.current) return;
    tap();
    Keyboard.dismiss();
    setProblem(null);
    // The microphone prompt (first time only) pauses the app, which ends hands-free, so ask before starting.
    preparing.current = true;
    const ok = await voice.prepare();
    preparing.current = false;
    if (ok && phase.current === 'off') listen();
  };

  // The answer is finished: read it aloud, then listen again. A failed reply ends hands-free (its error shows).
  useEffect(() => {
    if (busy) {
      if (phase.current === 'thinking') replyStarted.current = true;
      else if (phase.current !== 'off') endHandsFree(); // something else started a reply
      return;
    }
    if (phase.current !== 'thinking' || !replyStarted.current) return;
    const last = chat?.messages[chat.messages.length - 1];
    const answer = last?.role === 'assistant' ? shownText(last.content) : '';
    if (error || !answer) return endHandsFree();
    setHandsFree('speaking');
    speak(answer, async () => {
      if (phase.current !== 'speaking') return;
      // Something else is being read aloud (Read aloud on an answer): stop rather than talk over it.
      if (await isSpeaking()) return endHandsFree();
      listen();
    });
  }, [busy]);

  // Opening another chat, or leaving the chat screen or the app, ends hands-free.
  const chatId = chat?.id;
  const shownChat = useRef(chatId);
  useEffect(() => {
    if (shownChat.current !== chatId && phase.current !== 'thinking') endHandsFree();
    shownChat.current = chatId;
  }, [chatId]);
  // The widget's round button: start hands-free once the AI is ready. If that takes more than half a minute,
  // say so rather than starting to listen long after the tap.
  const handledTalk = useRef(0);
  useEffect(() => {
    if (!talkRequest || handledTalk.current === talkRequest) return;
    if (Date.now() - talkRequest > 30_000) {
      handledTalk.current = talkRequest;
      setProblem("Hands-free didn't start because the AI took a while to get ready. Tap Hands-free to start it now.");
      return;
    }
    if (!ready || busy || phase.current !== 'off') return;
    handledTalk.current = talkRequest;
    startHandsFree();
  }, [talkRequest, ready, busy]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active') endHandsFree(); });
    return () => {
      sub.remove();
      endHandsFree();
    };
  }, []);

  const hasAttachments = images.length > 0 || files.length > 0 || !!texts;
  const working = reading || pdfs.length > 0;
  const canSend = (!!text.trim() || hasAttachments) && ready && !working;
  // With nothing to send, the Send button's place offers hands-free instead.
  const offerHandsFree = voiceSupported && ready && !busy && !canSend && !working;

  const laptop = () => localHub() ?? (hub.connected ? { base: settings.hubUrl, key: settings.hubKey, kind: 'phone' as const } : null);
  const readPdf = async (name: string, base64: string) => {
    const target = laptop();
    if (!target) throw new Error(NEEDS_LAPTOP);
    const content = await hubExtract(target, name, base64);
    if (!content.trim()) throw new Error(`${name} has no readable text. It may be a scanned image; try a photo of it instead.`);
    return content;
  };

  // Something shared from another app: it fills the box, ready to send or to add a question to.
  useEffect(() => {
    if (!incoming) return;
    setText(incoming.text);
    setHeight(24);
    setImages(incoming.images);
    setFiles(incoming.files);
    setPdfs(incoming.pdfs);
    setProblem(incoming.notice ?? null);
    onIncomingTaken?.();
  }, [incoming, onIncomingTaken]);

  // Shared PDFs are read by the laptop. Just after launch, wait until we know whether it's connected.
  const settled = !!status && !status.starting;
  useEffect(() => {
    if (!pdfs.length || (!laptop() && !settled)) return;
    const list = pdfs;
    setPdfs([]);
    setReading(true);
    (async () => {
      for (const p of list) {
        try {
          const content = await readPdf(p.name, p.base64);
          setFiles((l) => [...l, { name: p.name, text: content }]);
        } catch (e) {
          setProblem((e as Error).message);
        }
      }
      setReading(false);
    })();
  }, [pdfs, hub.connected, settled]);

  // Editing the last message: its words go in the box, and Send asks again in its place.
  // When editing ends any other way (✕, or another chat opens), the box empties so the old words aren't sent as new.
  const wasEditing = useRef(false);
  useEffect(() => {
    if (!edit) {
      if (wasEditing.current) {
        wasEditing.current = false;
        setText('');
        setHeight(24);
      }
      return;
    }
    wasEditing.current = true;
    setText(edit.text);
    setImages([]);
    setFiles([]);
    setTexts(undefined);
    setPdfs([]);
    setProblem(null);
    input.current?.focus();
  }, [edit]);
  const cancelEdit = () => onEditDone?.();

  const submit = () => {
    if (!canSend || busy) return;
    if (voice.listening) voice.stop();
    tap();
    const t = text.trim();
    setText('');
    setHeight(24);
    if (edit) {
      resend(t);
      onEditDone?.();
      return;
    }
    send(t, { images, files, texts }, web && settings.webSearch);
    setWeb(false);
    setImages([]);
    setFiles([]);
    setTexts(undefined);
  };

  const addPhoto = async (camera: boolean) => {
    setMenu(false);
    setProblem(null);
    try {
      const b64 = await pickPhoto(camera);
      if (b64) setImages((list) => [...list, b64].slice(-3));
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const addFile = async () => {
    setMenu(false);
    setProblem(null);
    try {
      const doc = await pickDocument();
      if (!doc) return;
      setReading(true);
      let content: string;
      if (/\.pdf$/i.test(doc.name)) {
        if (!laptop()) throw new Error(NEEDS_LAPTOP);
        content = await readPdf(doc.name, await readBase64(doc.uri));
      } else {
        content = await readText(doc.uri);
      }
      setFiles((list) => [...list, { name: doc.name, text: content }]);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  const shownProblem = problem ?? voice.error;

  return (
    <View>
      {shownProblem && (
        <Text
          variant="bodySmall"
          style={[styles.voiceError, { color: theme.colors.error }]}
          onPress={() => { setProblem(null); voice.clearError(); }}
        >
          {shownProblem}
        </Text>
      )}
      <Surface style={[styles.composerBox, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }]} elevation={1}>
        {!!edit && (
          <View style={styles.editing}>
            <Icon source="pencil-outline" size={16} color={theme.colors.primary} />
            <Text variant="labelMedium" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
              Editing your last message. Sending replaces it and its reply.
            </Text>
            <IconButton icon="close" size={16} style={styles.action} accessibilityLabel="Stop editing" onPress={cancelEdit} />
          </View>
        )}
        {(hasAttachments || working) && (
          <View style={styles.attachRow}>
            {images.map((b, i) => (
              <View key={`i${i}`}>
                <Image source={{ uri: `data:image/jpeg;base64,${b}` }} style={styles.attachThumb} />
                <IconButton
                  icon="close" size={12} mode="contained" style={styles.attachRemove}
                  accessibilityLabel="Remove photo" onPress={() => setImages((list) => list.filter((_, j) => j !== i))}
                />
              </View>
            ))}
            {files.map((f, i) => (
              <View key={`f${i}`} style={[styles.fileChip, { backgroundColor: theme.colors.surfaceVariant }]}>
                <Icon source="file-document-outline" size={16} color={theme.colors.onSurfaceVariant} />
                <Text variant="labelMedium" numberOfLines={1} style={styles.fileName}>{f.name}</Text>
                <IconButton icon="close" size={14} style={styles.fileRemove} accessibilityLabel="Remove file" onPress={() => setFiles((list) => list.filter((_, j) => j !== i))} />
              </View>
            ))}
            {texts && (
              <View style={[styles.fileChip, { backgroundColor: theme.colors.surfaceVariant }]}>
                <Icon source="message-text-outline" size={16} color={theme.colors.onSurfaceVariant} />
                <Text variant="labelMedium" numberOfLines={1} style={styles.fileName}>Messages: {texts.label}</Text>
                <IconButton icon="close" size={14} style={styles.fileRemove} accessibilityLabel="Remove messages" onPress={() => setTexts(undefined)} />
              </View>
            )}
            {working && <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant, alignSelf: 'center' }}>Reading file…</Text>}
          </View>
        )}
        {handsFree !== 'off' ? (
        <View style={styles.composer}>
          <Pressable
            style={styles.handsFree}
            onPress={() => { tap(); endHandsFree(); }}
            accessibilityRole="button"
            accessibilityLabel={`Hands-free, ${HANDS_FREE_LABEL[handsFree]} Tap to end.`}
          >
            <View style={[styles.handsFreeIcon, { backgroundColor: theme.colors.primaryContainer }]}>
              <Icon source={HANDS_FREE_ICON[handsFree]} size={20} color={theme.colors.onPrimaryContainer} />
            </View>
            <View style={styles.flex}>
              <Text variant="labelLarge" style={{ fontFamily: FONT.semibold }}>Hands-free · {HANDS_FREE_LABEL[handsFree]}</Text>
              <Text variant="bodySmall" numberOfLines={2} style={{ color: theme.colors.onSurfaceVariant }}>
                {handsFree === 'listening' && heard ? `“${heard}”` : HANDS_FREE_HINT[handsFree]}
              </Text>
            </View>
          </Pressable>
          <Button
            mode="contained-tonal" compact onPress={() => { tap(); endHandsFree(); }}
            style={styles.handsFreeEnd} accessibilityLabel="End hands-free"
          >
            End
          </Button>
        </View>
        ) : (
        <View style={styles.composer}>
        <View ref={attachRef} collapsable={false}>
          <IconButton
            icon="paperclip" size={22} iconColor={theme.colors.onSurfaceVariant} disabled={!ready || busy || !!edit}
            accessibilityLabel="Attach a photo or file" onPress={openAttach} style={styles.composerIcon}
          />
        </View>
        {/* Our own small popup rather than Paper's Menu: after the keyboard had been open, Paper's menu measured a
            stale window and didn't show. This one sits just above the paperclip, and a tap outside or Back closes it. */}
        <Modal visible={menu} transparent animationType="fade" onRequestClose={closeMenu} statusBarTranslucent>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeMenu} accessibilityLabel="Close the attach menu" />
          <Surface
            elevation={2}
            style={[styles.attachCard, { top: attachAt.y, left: attachAt.x, backgroundColor: theme.colors.elevation.level2 }]}
          >
            <Menu.Item leadingIcon="image-outline" title="Photo" onPress={() => addPhoto(false)} />
            {cameraSupported && <Menu.Item leadingIcon="camera-outline" title="Take a photo" onPress={() => addPhoto(true)} />}
            <Menu.Item leadingIcon="file-document-outline" title="PDF or text file" onPress={addFile} />
            {messagesSupported && (
              <Menu.Item
                leadingIcon="message-text-outline" title="Messages"
                onPress={() => {
                  setMenu(false);
                  if (canRead) setPicking(true);
                  else setProblem('To read messages, switch on Read messages in Settings → Messages, allow it in Android and tick an app.');
                }}
              />
            )}
          </Surface>
        </Modal>
        <MessagesPicker visible={picking} onDismiss={() => setPicking(false)} onPick={(t) => { setPicking(false); setTexts(t); }} />
        {settings.webSearch && (
          <IconButton
            icon="web" size={22} disabled={!ready || busy} selected={web}
            iconColor={web ? theme.colors.onPrimaryContainer : theme.colors.onSurfaceVariant}
            style={[styles.composerIcon, web && { backgroundColor: theme.colors.primaryContainer }]}
            accessibilityLabel={web ? "Search the web: on for this message" : 'Search the web for this message'}
            onPress={() => { tap(); setWeb((w) => !w); }}
          />
        )}
        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          placeholder={!ready ? 'Getting ready…' : voice.listening ? 'Listening…' : 'Message'}
          placeholderTextColor={theme.colors.onSurfaceVariant}
          multiline
          editable={ready}
          // The phone grows the box with its text by itself (up to maxHeight); the PC's text area needs telling.
          onContentSizeChange={Platform.OS === 'web' ? (e) => setHeight(Math.min(160, Math.max(24, e.nativeEvent.contentSize.height))) : undefined}
          onKeyPress={(e) => {
            const ev = e.nativeEvent as unknown as { key: string; shiftKey?: boolean };
            if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
              (e as unknown as { preventDefault(): void }).preventDefault();
              submit();
            }
          }}
          style={[styles.input, { color: theme.colors.onSurface, fontFamily: FONT.regular }, Platform.OS === 'web' && ({ height, outlineStyle: 'none' } as object)]}
        />
        {voiceSupported && ready && !busy && (
          <IconButton
            icon={voice.listening ? 'microphone' : 'microphone-outline'}
            size={22}
            iconColor={voice.listening ? theme.colors.primary : theme.colors.onSurfaceVariant}
            style={[styles.composerIcon, voice.listening && { backgroundColor: theme.colors.primaryContainer }]}
            accessibilityLabel={voice.listening ? 'Stop listening' : 'Talk'}
            onPress={() => {
              tap();
              if (voice.listening) voice.stop();
              else {
                before.current = text.trim();
                voice.start();
              }
            }}
          />
        )}
        {busy ? (
          <IconButton icon="stop" mode="contained" size={20} onPress={stop} accessibilityLabel="Stop" style={styles.composerIcon} />
        ) : offerHandsFree ? (
          <IconButton
            icon="waveform" mode="contained" size={20} onPress={startHandsFree}
            accessibilityLabel="Hands-free" style={styles.composerIcon}
          />
        ) : (
          <IconButton
            icon="arrow-up" mode="contained" size={20} disabled={!canSend} onPress={submit}
            accessibilityLabel="Send" style={styles.composerIcon}
            containerColor={canSend ? theme.colors.primary : undefined}
            iconColor={canSend ? theme.colors.onPrimary : undefined}
          />
        )}
        </View>
        )}
      </Surface>
    </View>
  );
}

type ChatViewProps = { onOpenSettings: () => void; incoming?: Incoming | null; onIncomingTaken?: () => void; talkRequest?: number };

export function ChatView({ onOpenSettings, incoming, onIncomingTaken, talkRequest }: ChatViewProps) {
  const theme = useTheme();
  const {
    chat, busy, error, clearError, status, refreshStatus, noted, regenerate, notes, saveNote, undoLearnt, found, answerFromLibrary,
    dismissFound, setLibraryChoice,
  } = useStore();
  const scroll = useRef<ScrollViewInstance>(null);
  const [toast, setToast] = useState<string | null>(null);
  const showCopied = useCallback(() => setToast('Copied'), []);
  // The last message's words, while they're being edited in the message box.
  const [edit, setEdit] = useState<{ text: string } | null>(null);
  const startEdit = useCallback((text: string) => setEdit({ text }), []);
  const endEdit = useCallback(() => setEdit(null), []);
  useEffect(() => setEdit(null), [chat?.id]);
  const messages = chat?.messages ?? [];
  // A long chat opens on its newest messages, and "Show earlier messages" brings the ones before, a page at a time:
  // drawing every message of a long chat at once made it slow to open. Where it starts is set when the chat opens
  // and only moves back, so nothing leaves the screen as new messages arrive.
  const [shownFrom, setShownFrom] = useState({ id: chat?.id, from: Math.max(0, messages.length - PAGE) });
  if (shownFrom.id !== chat?.id) setShownFrom({ id: chat?.id, from: Math.max(0, messages.length - PAGE) });
  const from = shownFrom.id === chat?.id ? Math.min(shownFrom.from, Math.max(0, messages.length - 2)) : Math.max(0, messages.length - PAGE);
  const shown = useMemo(() => messages.slice(from).map((m, k) => [m, from + k] as const), [messages, from]);
  const showEarlier = useCallback(() => setShownFrom((s) => ({ ...s, from: Math.max(0, s.from - PAGE) })), []);
  // A message that arrives while the chat is on screen rises into place; the ones a chat opens with are just there.
  // (A chat that opens while a reply is being written is a new one, and its first message arrives like any other.)
  const born = useRef({ id: chat?.id, count: messages.length });
  if (born.current.id !== chat?.id) born.current = { id: chat?.id, count: busy ? 0 : messages.length };
  const ready = !!status?.ready;
  // The latest reply, which can be tried again. A question a day's chat starts with Aislet's question, which
  // isn't a reply to anything, so it has no "Try again".
  const lastAi = messages.map((m) => m.role).lastIndexOf('assistant');
  const lastReply = messages.slice(0, Math.max(lastAi, 0)).some((m) => m.role === 'user') ? lastAi : -1;
  // The last thing they said can be reworded and asked again (not in a "get to know me" chat, where it's an answer).
  const lastAsked = chat?.mode ? -1 : messages.map((m) => m.role).lastIndexOf('user');
  // An answer already in Notes (word for word) shows as saved, so it isn't saved twice.
  const noteTexts = useMemo(() => new Set(notes.map((n) => n.text)), [notes]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const saveToNotes = useCallback(async (i: number) => {
    const m = messagesRef.current[i];
    const answer = m?.role === 'assistant' ? shownText(m.content).trim() : '';
    if (!answer) return;
    const question = messagesRef.current[i - 1];
    const asked = question?.role === 'user' ? (question.display ?? question.content).trim() : '';
    try {
      await saveNote({ title: titleFrom(asked || answer), text: answer });
      setToast('Saved to Notes');
    } catch {
      setToast("Couldn't save the note. Try again.");
    }
  }, [saveNote]);
  const undo = useCallback((i: number, item: Learnt) => {
    undoLearnt(i, item).then(() => setToast('Forgotten')).catch(() => setToast("Couldn't undo. Try again."));
  }, [undoLearnt]);
  const answerFrom = useCallback((i: number) => { answerFromLibrary(i).catch(() => undefined); }, [answerFromLibrary]);
  // "Keep this in Notes?" under the last reply when it's a plan or list they asked for; ✕ hides it for that reply.
  const [noKeep, setNoKeep] = useState<Record<number, true>>({});
  useEffect(() => setNoKeep({}), [chat?.id]);
  const dismissKeep = useCallback((i: number) => setNoKeep((k) => ({ ...k, [i]: true })), []);
  const askedBefore = (i: number) => { const q = messages[i - 1]; return q?.role === 'user' ? (q.display ?? q.content) : ''; };
  // "Remind you to …?" under the latest reply when the message before it says they need to do something. Offered only
  // while the chat is fresh, so opening an old chat doesn't bring its to-dos up again; a reminder that's set shows as
  // set for as long as it's waiting. Its id is the chat's and the message's, so each message gets one at most.
  const chatId = chat?.id;
  const [reminded, setReminded] = useState<Record<string, number>>({});
  const [noRemind, setNoRemind] = useState<Record<string, true>>({});
  useEffect(() => { setReminded(Object.fromEntries(listReminders().map((r) => [r.id, r.at]))); }, [chatId]);
  const remindId = (i: number) => `${chatId}-${i}`;
  const fresh = !!chat && Date.now() - chat.updated < 30 * 60_000;
  const setReminder = useCallback(async (i: number, at: number) => {
    const q = messagesRef.current[i - 1];
    const text = q?.role === 'user' ? todoFrom(q.display ?? q.content) : null;
    if (!text || !chatId) return;
    try {
      const allowed = await askForNotifications();
      if (allowed === 'denied') { setToast('Reminders need notifications. Allow them to set one.'); return; }
      if (allowed === 'blocked') {
        setToast("Notifications are off for Aislet. Turn them on in your phone's settings, then try again.");
        openNotificationSettings();
        return;
      }
      const id = `${chatId}-${i}`;
      if (!(await remind(id, text, at))) {
        setToast(at < Date.now() ? 'That time has gone by. Pick another.' : "Couldn't set it: you have 50 reminders waiting. Clear some in Notes first.");
        return;
      }
      setReminded((r) => ({ ...r, [id]: at }));
    } catch {
      setToast("Couldn't set the reminder. Try again.");
    }
  }, [chatId]);
  const undoReminder = useCallback((i: number) => {
    const id = `${chatId}-${i}`;
    cancelReminder(id).then(() => {
      setReminded((r) => { const { [id]: _gone, ...rest } = r; return rest; });
      setToast('Reminder removed');
    }).catch(() => setToast("Couldn't remove the reminder. Try again."));
  }, [chatId]);
  const dismissReminder = useCallback((i: number) => setNoRemind((n) => ({ ...n, [`${chatId}-${i}`]: true })), [chatId]);
  const remindTodo = (i: number) => {
    const id = remindId(i);
    const offer = reminded[id] || (remindersSupported && fresh && i === lastReply && !busy && !noRemind[id]);
    return offer ? todoFrom(askedBefore(i)) ?? undefined : undefined;
  };
  // The ask before a reply and the two before that, as the app looks at when it adds the alarm instructions: "make it
  // 7:30" after "every weekday at 7" still repeats.
  const asksBefore = (i: number) => messages.slice(0, i).filter((q) => q.role === 'user').slice(-3)
    .map((q) => q.display ?? q.content).join('\n');
  const chooseLibrary = useCallback((i: number, book: string, choice: 'always' | 'never') => {
    setLibraryChoice(book, choice).catch(() => undefined);
    if (choice === 'always') answerFromLibrary(i).catch(() => undefined);
    else {
      dismissFound(i);
      setToast(`${book} won't be suggested. Change it in Settings → Libraries.`);
    }
  }, [setLibraryChoice, answerFromLibrary, dismissFound]);

  // Follow a reply as it's written only while you're at the bottom, so scrolling up to read stays put. While it
  // streams, jump without animating: an animation started 15 times a second makes the text judder.
  const atBottom = useRef(true);
  // Opening a chat lands on its newest message. A long chat's height settles in steps as its messages are measured,
  // and an animated scroll started on the first step stopped part-way down (two times in three on the S25, with 32
  // messages). So for a moment after opening, every change in height jumps straight to the end, whatever the scroll
  // position says, and it jumps once more when that moment is over.
  const opened = useRef(0);
  const settling = () => Date.now() - opened.current < SETTLE_MS;
  useEffect(() => {
    opened.current = Date.now();
    atBottom.current = true;
    const end = () => scroll.current?.scrollToEnd({ animated: false });
    end();
    const timers = [setTimeout(end, 300), setTimeout(end, SETTLE_MS)];
    return () => timers.forEach(clearTimeout);
  }, [chat?.id]);
  const count = messages.length;
  useEffect(() => { atBottom.current = true; }, [count]); // a new message always shows
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (settling()) return; // heights are still changing, so where the page is says nothing about the reader yet
    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
    atBottom.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 48;
  }, []);
  const follow = useCallback(() => {
    if (settling()) scroll.current?.scrollToEnd({ animated: false });
    else if (atBottom.current) scroll.current?.scrollToEnd({ animated: !busy });
  }, [busy]);

  return (
    <View style={styles.flex}>
      <ScrollView
        ref={scroll}
        style={styles.flex}
        contentContainerStyle={[styles.thread, !messages.length && styles.grow]}
        onContentSizeChange={follow}
        onScroll={onScroll}
        scrollEventThrottle={100}
        keyboardShouldPersistTaps="handled"
        // Earlier messages are added above what's on screen: keep what was being read where it is.
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      >
        {from > 0 && (
          <Button compact mode="text" icon="chevron-up" onPress={showEarlier} style={styles.earlier}>
            Show earlier messages
          </Button>
        )}
        {!messages.length ? (
          <Appear style={styles.grow}><Welcome onOpenSettings={onOpenSettings} /></Appear>
        ) : (
          // Each message stays a child of the list in its own right: that is what keeps your place when earlier ones are added.
          shown.map(([m, i]) => (
            <Appear key={i} skip={i < born.current.count} distance={m.role === 'user' ? 14 : 6} duration={m.role === 'user' ? 180 : 240}>
              {m.role === 'user' ? (
                <UserMessage message={m} onCopied={showCopied} onEdit={i === lastAsked && !busy && !edit ? startEdit : undefined} />
              ) : (
                <AssistantMessage
                  index={i} text={m.content} asked={asksBefore(i)} last={i === lastReply} streaming={busy && i === messages.length - 1}
                  busy={busy} noted={noted[i]} saved={noteTexts.has(shownText(m.content).trim())} searched={m.searched} preparing={m.preparing}
                  found={found[i]} onRetry={regenerate} onSave={saveToNotes} onUndo={undo} onAnswerFrom={answerFrom}
                  onLibraryChoice={chooseLibrary} onKeepDismiss={dismissKeep}
                  offerKeep={i === lastAi && !busy && !noKeep[i] && worthKeeping(askedBefore(i), m.content)}
                  remindTodo={remindTodo(i)} remindAt={reminded[remindId(i)]} onRemind={setReminder}
                  onRemindUndo={undoReminder} onRemindDismiss={dismissReminder}
                />
              )}
            </Appear>
          ))
        )}
        {error && (
          <Surface style={[styles.errorCard, { backgroundColor: theme.colors.errorContainer }]} elevation={0}>
            <Text variant="bodyMedium" style={{ color: theme.colors.onErrorContainer, flex: 1 }}>{error}</Text>
            <View style={styles.errorActions}>
              <Button compact textColor={theme.colors.onErrorContainer} onPress={clearError}>Dismiss</Button>
              {messages.length > 0 && <Button compact mode="contained-tonal" onPress={() => { clearError(); regenerate(); }}>Try again</Button>}
            </View>
          </Surface>
        )}
      </ScrollView>

      <View style={styles.bottom}>
        {status && !status.ready && !status.needsModel && (
          <View style={[styles.problem, { backgroundColor: theme.colors.surfaceVariant }]}>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, flex: 1, paddingVertical: status.starting ? 9 : 0 }}>{status.problem}</Text>
            {status.starting
              ? <ActivityIndicator size={16} style={styles.startingSpinner} accessibilityLabel="Starting" />
              : <Button compact onPress={refreshStatus}>Retry</Button>}
          </View>
        )}
        {status?.needsModel && messages.length > 0 && (
          <View style={[styles.problem, { backgroundColor: theme.colors.surfaceVariant }]}>
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, flex: 1 }}>{status.problem}</Text>
            <Button compact onPress={onOpenSettings}>Settings</Button>
          </View>
        )}
        <Composer ready={ready} incoming={incoming} onIncomingTaken={onIncomingTaken} talkRequest={talkRequest} edit={edit} onEditDone={endEdit} />
      </View>
      <Snackbar visible={!!toast} onDismiss={() => setToast(null)} duration={1500}>{toast ?? ''}</Snackbar>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  header: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  headerSide: { width: 56, alignItems: 'flex-start' },
  headerRight: { alignItems: 'flex-end' },
  headerMid: { flex: 1, alignItems: 'center', gap: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  thread: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, gap: 20, width: '100%', maxWidth: 780, alignSelf: 'center' },
  userBubble: { borderRadius: 22, borderBottomRightRadius: 6, paddingHorizontal: 16, paddingVertical: 10 },
  aiRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  avatar: { width: 28, height: 28, borderRadius: 8, marginTop: 2 },
  aiBody: { flex: 1, gap: 6 },
  actions: { flexDirection: 'row', marginLeft: -8, marginTop: -2 },
  action: { margin: 0 },
  earlier: { alignSelf: 'center' },
  editing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 14, paddingRight: 6, paddingTop: 8 },
  noted: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderRadius: 12, paddingRight: 12, maxWidth: '100%' },
  actionCard: { borderRadius: RADIUS.tile, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingLeft: 14, paddingRight: 10, gap: 6, maxWidth: 520, marginTop: 4 },
  actionCardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  notedIcon: { margin: 0 },
  keep: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.tile, paddingLeft: 12, marginTop: 2, maxWidth: 520 },
  undo: { marginVertical: 0, marginLeft: 4, minWidth: 0 },
  undoLabel: { marginVertical: 4, marginHorizontal: 8 },
  offerActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  remindTimes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 30 },
  dots: { flexDirection: 'row', gap: 5, paddingVertical: 10 },
  thinkDot: { width: 7, height: 7, borderRadius: 4 },
  searched: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5 },
  errorCard: { borderRadius: RADIUS.tile, padding: 14, gap: 8 },
  errorActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  home: { width: '100%', maxWidth: 620, alignSelf: 'center', gap: 16, paddingTop: 8, paddingBottom: 16 },
  homeHead: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingBottom: 2 },
  homeLogo: { width: 48, height: 48, borderRadius: 14 },
  homeGreeting: { fontFamily: FONT.semibold, letterSpacing: -0.2 },
  homeTitle: { fontFamily: FONT.medium },
  homeInset: { marginLeft: 62 },
  attachCard: { position: 'absolute', borderRadius: 12, paddingVertical: 8, minWidth: 220 },
  homeGroup: { gap: 6 },
  homeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9, minHeight: 56 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 999 },
  dim: { opacity: 0.5 },
  setup: { width: '100%', borderRadius: RADIUS.card, borderWidth: StyleSheet.hairlineWidth, padding: 16, gap: 12 },
  setupProgress: { gap: 6 },
  notice: {
    width: '100%', borderRadius: RADIUS.tile, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 10, paddingHorizontal: 14,
    flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  bar: { height: 6, borderRadius: 3 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bottom: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 10, gap: 8, width: '100%', maxWidth: 804, alignSelf: 'center' },
  problem: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingLeft: 14, paddingVertical: 2 },
  startingSpinner: { marginHorizontal: 16 },
  composerBox: { borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, paddingVertical: 4 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 2, paddingRight: 4 },
  attachRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  attachThumb: { width: 56, height: 56, borderRadius: 12 },
  attachRemove: { position: 'absolute', top: -10, right: -10, margin: 0, width: 22, height: 22 },
  fileChip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, paddingLeft: 10, minHeight: 34, maxWidth: 260, alignSelf: 'flex-end' },
  fileName: { flexShrink: 1, paddingRight: 10 },
  fileRemove: { margin: 0, marginLeft: -6 },
  // A little more room above your message than below it, so each question sits with its answer.
  userCol: { alignSelf: 'flex-end', alignItems: 'flex-end', gap: 6, maxWidth: '85%', marginTop: 8 },
  userThumbs: { flexDirection: 'row', gap: 6 },
  userThumb: { width: 140, height: 140, borderRadius: 16 },
  // Every icon is a 40 dp box with 2 dp around it, and the text box matches, so one line of text sits level
  // with the icons; as the text grows, the icons stay at the bottom.
  input: { flex: 1, fontSize: 16, lineHeight: 22, paddingTop: 9, paddingBottom: 9, minHeight: 40, maxHeight: 160, marginVertical: 2 },
  composerIcon: { margin: 2, width: 40, height: 40, borderRadius: 20 },
  handsFree: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 6, minHeight: 48 },
  handsFreeIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  handsFreeEnd: { alignSelf: 'center', marginHorizontal: 4 },
  voiceError: { paddingHorizontal: 8 },
});
