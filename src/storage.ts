import AsyncStorage from '@react-native-async-storage/async-storage';

// Everything is stored on this device only.
export const KEYS = {
  settings: 'settings',
  memories: 'memories',
  notes: 'notes',
  noteIndex: 'note-index',
  memoryIndex: 'memory-index', // meaning vectors for facts, to pick the relevant ones
  chats: 'chats',
  chat: (id: string) => `chat:${id}`,
  lastChat: 'last-chat', // the chat that was open, to come back to it
  lastView: 'last-view', // the screen that was open (Chat, Memory, Notes or Settings)
  chatIndex: 'chat-index', // earlier chats as short text, so a question about the past can find what was said
  librariesSeen: 'libraries-seen', // libraries have been readable here, so losing access is worth saying
  questionsAsked: 'questions-asked', // ids of the questions a day already asked, oldest first
  questionAnswers: 'question-answers', // answers given in the notification, still to learn from
  reading: 'reading', // the reader: text size, and how far into each file you are
  pinnedBooks: 'pinned-books', // files kept at the top of the Library page
  bookmarks: 'bookmarks', // places marked in your own files
};

export async function load<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function save(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function remove(key: string): Promise<void> {
  await AsyncStorage.removeItem(key);
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}
