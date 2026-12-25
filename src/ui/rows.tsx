// The pieces every page is built from, so the app reads as one thing: a card, a row inside it, the tile that leads a
// row, a row that says "show more", and what a page says when it has nothing yet.
//
// Rows line up. Every row in a card shares the same columns: a 36 dp leading slot (an icon on its tile, a status dot
// or a radio button), the text, then one trailing control centred on the row, 16 dp from the card's edge.
//
// Paper hands each left/right renderer a `style` that sets those margins and centres the control.
// Dropping it is what made buttons stretch to the full row height and titles start at different
// places, so always pass it on: `right={(p) => <Button style={p.style} … />}`.
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, List, Surface, Text, useTheme } from 'react-native-paper';
import { IconBadge } from './libraryBits';
import { FONT, RADIUS } from './theme';

type RowProps = React.ComponentProps<typeof List.Item>;

/** The width of a row's leading slot. */
const LEAD = 36;

/** A white card with a hairline border: what rows, forms and notices sit in. */
export function Card({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <Surface elevation={0} style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.outlineVariant }, style]}>
      {children}
    </Surface>
  );
}

/**
 * A list row in the app's own type (Paper's row falls back to the device's font) with room for a four-line
 * description. Tighter than Paper's row, so a card of rows fits more on a phone screen.
 */
export function Row({ style, titleStyle, descriptionStyle, contentStyle, descriptionNumberOfLines = 4, ...props }: RowProps) {
  return (
    <List.Item
      {...props}
      style={[styles.row, style]}
      contentStyle={[props.left ? styles.afterLead : undefined, contentStyle]}
      titleStyle={[styles.title, titleStyle]}
      descriptionStyle={[styles.description, descriptionStyle]}
      descriptionNumberOfLines={descriptionNumberOfLines}
    />
  );
}

/**
 * A row's leading icon, on a soft tile. Takes what Paper hands a `left` renderer: `left={(p) => <RowIcon {...p} icon="web" />}`.
 * Grey unless a colour is given, so a page of rows stays calm and colour is kept for what it means.
 */
export function RowIcon({ icon, color, style }: { icon: string; color?: string; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const plain = !color || color === theme.colors.onSurfaceVariant;
  return <IconBadge icon={icon} colour={plain ? undefined : color} size={LEAD} style={[style, styles.lead]} />;
}

/** The leading slot for anything that isn't an icon (a status dot, a radio button), sized and placed exactly like one. */
export function Lead({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  return <View style={[style, styles.lead, styles.leadBox]}>{children}</View>;
}

/** The last row of a card when there is more to see: "Show all 12", "Show each fact (6)". */
export function MoreRow({ label, icon, onPress }: { label: string; icon: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <List.Item
      style={styles.more}
      title={label}
      titleStyle={[styles.moreTitle, { color: theme.colors.onSurfaceVariant }]}
      onPress={onPress}
      right={(p) => <View style={p.style}><Icon source={icon} size={20} color={theme.colors.onSurfaceVariant} /></View>}
    />
  );
}

/** What a page or a card says when there is nothing in it yet: a picture, a line, and what to do about it. */
export function Empty({ icon, colour, title, about, children }: {
  icon: string; colour?: string; title: string; about?: string; children?: React.ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <IconBadge icon={icon} colour={colour} size={52} />
      <Text variant="titleMedium" style={styles.emptyTitle}>{title}</Text>
      {!!about && <Text variant="bodyMedium" style={[styles.emptyAbout, { color: theme.colors.onSurfaceVariant }]}>{about}</Text>}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.card, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  row: { paddingVertical: 3, paddingRight: 16 },
  afterLead: { paddingLeft: 12 },
  title: { fontFamily: FONT.medium, fontSize: 15, lineHeight: 21 },
  description: { fontFamily: FONT.regular, fontSize: 13, lineHeight: 18 },
  lead: { marginLeft: 14 },
  leadBox: { width: LEAD, alignItems: 'center', justifyContent: 'center' },
  more: { paddingVertical: 0, paddingRight: 16 },
  moreTitle: { fontFamily: FONT.medium, fontSize: 14 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28, paddingHorizontal: 20 },
  emptyTitle: { fontFamily: FONT.semibold, textAlign: 'center', marginTop: 4 },
  emptyAbout: { textAlign: 'center' },
});
