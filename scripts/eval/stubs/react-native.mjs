// Stand-in for React Native when the app's code runs under plain Node.
export const Platform = { OS: 'web', select: (o) => o.web ?? o.default };
export const Linking = {
  getInitialURL: async () => null,
  addEventListener: () => ({ remove() {} }),
  openSettings: async () => undefined,
};
export const PermissionsAndroid = {
  PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
  RESULTS: { GRANTED: 'granted', DENIED: 'denied', NEVER_ASK_AGAIN: 'never_ask_again' },
  request: async () => 'denied',
};
