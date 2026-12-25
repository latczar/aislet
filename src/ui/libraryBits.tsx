// Small pieces the Library page and Quiz me share: a badge that shows a file's kind at a glance, the one dark card a
// page gives its main action, a section label, and text with the words you searched for marked as a highlighter would.
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';
import type { LibraryBook } from '../library';
import { FONT } from './theme';

/** `#RRGGBB` as a see-through colour. */
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// A colour for each kind of file, so a shelf of mixed files can be read at a glance. Soft enough to sit on the app's
// greys: the badge is a pale wash of the colour with the icon in the colour itself. [light theme, dark theme]
const KINDS: Record<string, { icon: string; colour: [string, string] }> = {
  pdf: { icon: 'file-pdf-box', colour: ['#D92D20', '#F97066'] },
  epub: { icon: 'book-open-variant', colour: ['#6941C6', '#B692F6'] },
  markdown: { icon: 'language-markdown', colour: ['#175CD3', '#84CAFF'] },
  text: { icon: 'file-document-outline', colour: ['#475467', '#B4B4BD'] },
  html: { icon: 'web', colour: ['#0E9384', '#5FE9D0'] },
  zim: { icon: 'bookshelf', colour: ['#B54708', '#FEC84B'] },
};
const OTHER = { icon: 'file-outline', colour: ['#475467', '#B4B4BD'] as [string, string] };
/** Text and icons on a `FeatureCard`, which is dark in both themes. */
export const INK = '#FAFAFA';

/** The colour that stands for a kind of file, for the theme in use. */
export function kindColour(format: string, dark: boolean): string {
  return (KINDS[format] ?? OTHER).colour[dark ? 1 : 0];
}

/** A rounded tile with an icon, washed in the icon's colour (a quiet grey when none is given). */
export function IconBadge({ icon, colour, size = 40, style }: { icon: string; colour?: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const c = colour ?? OTHER.colour[theme.dark ? 1 : 0];
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.3, backgroundColor: tint(c, theme.dark ? 0.18 : 0.12) }, style]}>
      <Icon source={icon} size={Math.round(size * 0.55)} color={c} />
    </View>
  );
}

/** Three kinds of file, fanned like books leaning on a shelf: the picture for an empty library. */
export function Shelf() {
  const theme = useTheme();
  const at = theme.dark ? 1 : 0;
  return (
    <View style={styles.shelf} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <IconBadge icon={KINDS.pdf.icon} colour={KINDS.pdf.colour[at]} size={46} style={styles.shelfLeft} />
      <IconBadge icon={KINDS.epub.icon} colour={KINDS.epub.colour[at]} size={56} />
      <IconBadge icon={KINDS.markdown.icon} colour={KINDS.markdown.colour[at]} size={46} style={styles.shelfRight} />
    </View>
  );
}

/**
 * The one dark card on a page, for the thing most worth doing there (Quiz me, or Ask about a search), so it is easy
 * to find without shouting. Its buttons are `Pill`s.
 */
export function FeatureCard({ icon, title, about, corner, children }: {
  icon: string; title: string; about: string; corner?: React.ReactNode; children?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.feature, { backgroundColor: theme.dark ? '#26262B' : '#1C1C1F', borderColor: theme.dark ? 'rgba(255, 255, 255, 0.10)' : 'transparent' }]}>
      <View style={styles.featureTop}>
        <View style={styles.featureIcon}>
          <Icon source={icon} size={22} color={INK} />
        </View>
        <View style={styles.flex}>
          <Text variant="titleMedium" style={styles.featureTitle}>{title}</Text>
          <Text variant="bodySmall" style={styles.featureAbout}>{about}</Text>
        </View>
        {corner}
      </View>
      {!!children && <View style={styles.featureActions}>{children}</View>}
    </View>
  );
}

/** A button on a `FeatureCard`: filled for the main one, outlined for the other. */
export function Pill({ icon, label, onPress, outline, disabled, accessibilityLabel }: {
  icon?: string; label: string; onPress: () => void; outline?: boolean; disabled?: boolean; accessibilityLabel?: string;
}) {
  return (
    <TouchableRipple
      onPress={onPress} disabled={disabled} borderless
      style={[styles.pill, outline ? styles.pillOutline : styles.pillFilled, disabled && styles.pillOff]}
      rippleColor={outline ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.12)'}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!disabled }}
    >
      <View style={styles.pillRow}>
        {!!icon && <Icon source={icon} size={16} color={outline ? INK : '#18181B'} />}
        <Text variant="labelLarge" style={[styles.pillText, { color: outline ? INK : '#18181B' }]}>{label}</Text>
      </View>
    </TouchableRipple>
  );
}

/** A file's badge: its kind by colour and icon, or that it can't be read, or that it's still being read. */
export function FileBadge({ book, size }: { book: Pick<LibraryBook, 'format' | 'problem' | 'pending'>; size?: number }) {
  const theme = useTheme();
  if (book.problem) return <IconBadge icon="alert-circle-outline" colour={theme.dark ? '#F97066' : '#B42318'} size={size} />;
  const kind = KINDS[book.format] ?? OTHER;
  return <IconBadge icon={book.pending ? 'progress-clock' : kind.icon} colour={kind.colour[theme.dark ? 1 : 0]} size={size} />;
}

/**
 * The small label above a group of cards ("Your files · 4"). With `onPress` it folds the group away and back, and
 * shows which way it is with a chevron.
 */
export function SectionLabel({ children, count, icon, colour, folded, onPress, accessibilityLabel }: {
  children: string; count?: number; icon?: string; colour?: string; folded?: boolean; onPress?: () => void; accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const muted = theme.colors.onSurfaceVariant;
  const inner = (
    <>
      {!!icon && (colour ? <IconBadge icon={icon} colour={colour} size={24} /> : <Icon source={icon} size={16} color={muted} />)}
      <Text variant="labelLarge" style={[styles.labelText, { color: muted }]}>{children}</Text>
      {count !== undefined && (
        <View style={[styles.count, { backgroundColor: theme.colors.surfaceVariant }]}>
          <Text variant="labelSmall" style={{ color: muted }}>{count.toLocaleString('en-GB')}</Text>
        </View>
      )}
      {!!onPress && <Icon source={folded ? 'chevron-right' : 'chevron-down'} size={18} color={muted} />}
    </>
  );
  if (!onPress) return <View style={styles.label}>{inner}</View>;
  return (
    <Pressable
      style={styles.label} onPress={onPress} hitSlop={6}
      accessibilityRole="button" accessibilityState={{ expanded: !folded }} accessibilityLabel={accessibilityLabel}
    >
      {inner}
    </Pressable>
  );
}

/**
 * A passage as it reads best under its part's name: without the heading line that names the part again, and without
 * Markdown's # marks. Empty when the heading was all there was.
 */
export function plainPassage(text: string, part = ''): string {
  const lines = text.trim().split('\n');
  const first = lines[0].replace(/^#+\s*/, '').trim().toLowerCase();
  if (/^#+\s/.test(lines[0]) || (!!part && first === part.trim().toLowerCase())) lines.shift();
  return lines.join('\n').replace(/^#+\s*/gm, '').trim();
}

/**
 * A passage as the reader shows it: every word of it. Markdown loses its # marks, and a first line is left out only
 * when the heading shown above it already says the same.
 */
export function readingText(text: string, heading: string, markdown: boolean): string {
  const lines = text.trim().split('\n');
  const first = (markdown ? lines[0].replace(/^#+\s*/, '') : lines[0]).trim().toLowerCase();
  if (heading && first === heading.trim().toLowerCase()) lines.shift();
  const body = lines.join('\n');
  return (markdown ? body.replace(/^#{1,6}[ \t]+/gm, '') : body).trim();
}

/** The part of a passage around the first word searched for, so a short preview shows why it matched. */
export function excerpt(text: string, terms: string[], length = 220): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const lower = line.toLowerCase();
  const at = terms.map((w) => lower.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
  const from = at > 60 ? line.lastIndexOf(' ', at - 40) + 1 : 0;
  return `${from > 0 ? '…' : ''}${line.slice(from, from + length)}${from + length < line.length ? '…' : ''}`;
}

/** Text with the words searched for marked, as a highlighter pen would. */
export function Marked({ text, terms, ...props }: { text: string; terms: string[] } & Omit<React.ComponentProps<typeof Text>, 'children'>) {
  const theme = useTheme();
  const parts = useMemo(() => {
    const words = terms.filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return words.length ? text.split(new RegExp(`(${words.join('|')})`, 'gi')) : [text];
  }, [text, terms]);
  const mark = { backgroundColor: theme.dark ? 'rgba(250, 204, 21, 0.26)' : '#FDF0A6', color: theme.colors.onSurface, fontFamily: FONT.medium };
  return (
    <Text {...props}>
      {parts.map((p, i) => (i % 2 ? <Text key={i} style={mark}>{p}</Text> : p))}
    </Text>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  badge: { alignItems: 'center', justifyContent: 'center' },
  shelf: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', paddingBottom: 4 },
  shelfLeft: { transform: [{ rotate: '-9deg' }], marginRight: -6 },
  shelfRight: { transform: [{ rotate: '9deg' }], marginLeft: -6 },
  feature: { borderRadius: 20, padding: 16, gap: 14, borderWidth: StyleSheet.hairlineWidth },
  featureTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureIcon: {
    width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.10)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  featureTitle: { fontFamily: FONT.semibold, color: INK },
  featureAbout: { color: 'rgba(250, 250, 250, 0.72)' },
  featureActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { borderRadius: 999, minHeight: 40, justifyContent: 'center' },
  pillFilled: { backgroundColor: INK },
  pillOutline: { borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.30)' },
  pillOff: { opacity: 0.45 },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18 },
  pillText: { fontFamily: FONT.semibold },
  label: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingTop: 6, minHeight: 28 },
  labelText: { fontFamily: FONT.semibold, letterSpacing: 0.2, flexShrink: 1 },
  count: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' },
});
