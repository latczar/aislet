// Motion, kept small and quick: a page, a menu or a new message arrives rather than pops, and nothing waits on an
// animation. Built on React Native's own Animated, so nothing is added to the app to draw it.
//
// Everything here stands still when the device asks for less motion (Android: Settings → Accessibility → Remove
// animations), and only ever animates opacity and position, which the phone can do without redrawing the page.
import React, { useCallback, useEffect, useRef } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle,
} from 'react-native';

/** Whether the animation can run off the JavaScript thread (not in a browser). */
export const NATIVE = Platform.OS !== 'web';
/** Quick away, gentle landing: for things arriving. */
export const EASE_OUT = Easing.bezier(0.05, 0.7, 0.1, 1);
/** Gentle start, quick away: for things leaving. */
export const EASE_IN = Easing.bezier(0.3, 0, 0.8, 0.15);

let reduced = false;
AccessibilityInfo.isReduceMotionEnabled?.().then((on) => { reduced = on; }).catch(() => undefined);
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (on) => { reduced = on; });

/** Whether the device asks for less motion. Animations then jump to their end. */
export function lessMotion(): boolean {
  return reduced;
}

/** How long an animation of `ms` should take: no time at all when the device asks for less motion. */
export function lasting(ms: number): number {
  return reduced ? 0 : ms;
}

type From = 'below' | 'above' | 'left' | 'right' | 'none';

/**
 * Fades its children in, moving a short way into place, when it first shows. Give it a `key` to play again when what
 * it holds changes (a new page). `skip` shows it at once: for what was already there, like a chat's earlier messages.
 */
export function Appear({ from = 'below', distance = 10, duration = 200, delay = 0, skip, style, children }: {
  from?: From; distance?: number; duration?: number; delay?: number; skip?: boolean;
  style?: StyleProp<ViewStyle>; children: React.ReactNode;
}) {
  const still = useRef(!!skip || reduced).current;
  const t = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) return undefined;
    const run = Animated.timing(t, { toValue: 1, duration, delay, easing: EASE_OUT, useNativeDriver: NATIVE });
    run.start();
    return () => run.stop();
  }, [t, still, duration, delay]);
  if (still) return <Animated.View style={style}>{children}</Animated.View>;
  const by = from === 'below' || from === 'right' ? distance : -distance;
  const shift = t.interpolate({ inputRange: [0, 1], outputRange: [by, 0] });
  const transform = from === 'none' ? undefined : [from === 'below' || from === 'above' ? { translateY: shift } : { translateX: shift }];
  return <Animated.View style={[style, { opacity: t, transform }]}>{children}</Animated.View>;
}

/**
 * A button that sinks a little under the finger and springs back. `style` places it (it is the outer box, so `flex`
 * goes here); `face` is what's drawn, and may depend on `pressed` as a Pressable's style can.
 */
export function Sink({ style, face, to = 0.96, onPressIn, onPressOut, children, ...props }: Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>; face?: PressableProps['style']; to?: number;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const press = useCallback((down: boolean) => {
    if (reduced) return;
    Animated.spring(scale, { toValue: down ? to : 1, speed: 40, bounciness: down ? 0 : 6, useNativeDriver: NATIVE }).start();
  }, [scale, to]);
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Pressable
        {...props}
        style={face}
        onPressIn={(e) => { press(true); onPressIn?.(e); }}
        onPressOut={(e) => { press(false); onPressOut?.(e); }}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/**
 * For a panel that slides in and out (the phone's menu): `at` runs from 0 (away) to 1 (open) as `open` changes, and
 * `shown` stays true until it has finished leaving, so the panel can be drawn while it goes.
 */
export function useSlide(open: boolean, inMs = 240, outMs = 180): { at: Animated.Value; shown: boolean } {
  const at = useRef(new Animated.Value(open ? 1 : 0)).current;
  const [shown, setShown] = React.useState(open);
  useEffect(() => {
    if (open) setShown(true);
    const run = Animated.timing(at, {
      toValue: open ? 1 : 0, duration: lasting(open ? inMs : outMs), easing: open ? EASE_OUT : EASE_IN, useNativeDriver: NATIVE,
    });
    run.start(({ finished }) => { if (finished && !open) setShown(false); });
    return () => run.stop();
  }, [at, open, inMs, outMs]);
  return { at, shown };
}
