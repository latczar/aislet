# Developer notes

Aislet was called Untethered until 1.0.7. Some internal names keep the old one, so existing installs, backups and pairings keep working: the Android app ID `app.untethered.assistant`, the native module `modules/untethered-library`, the backup format id `untethered-backup`, the hub's discovery id (`"app": "untethered"`) and the `UNTETHERED_*` build and test settings. The laptop hub moves its data from the `Untethered` folder, and the installers remove the old shortcuts.

TypeScript · React Native (Expo) · React Native Paper · Ollama on the computer (Windows, Linux, Mac) · llama.cpp (llama.rn) on Android · a small Python hub.

## Layout

- `src/engine`: the two AI engines. `ollama.ts` is used on the PC, and on the phone via the hub. `device.ts` runs on-device on the phone.
- `src/store.tsx`: app state, learning and sync. Sync is newest-wins per item, by `updated`, and the hub (`merge()` in `pc/hub.py`) keeps every field of a chat, so new chat fields such as `pinned` sync with no hub change. Pinning or unpinning makes a chat just 1 ms newer: enough for sync to carry it, never enough to win over newer messages from the other device, and the chat keeps its place by date.
- `src/brain.ts`: prompts, memory and notes search. **A chat's prompt only ever grows at the end**, so the phone (llama.rn) and Ollama reuse their reading of everything before the new message instead of reading it all again (on a phone CPU that was 40–95 s per message).
  - The system message (`systemPrompt`) holds nothing that changes per message. The facts in it are chosen at the chat's first message (all of them up to `MEMORY_LIMIT`, 15) and kept for the chat. On the phone they're chosen without the message (preferences, then the newest), so every new chat starts with the same system message.
  - **The phone writes the prompt itself** (`src/engine/chatml.ts`), not with the model's template. Qwen's template writes a past reply without the empty `<think></think>` it was generated after, so the prompt stopped matching at the first reply. Photos still go through llama.rn's template.
  - **The phone reads a new chat's system message ahead** when the model loads (`warm(modelId, newChatSystem('phone'))`, once per load, only with no chat open). llama.rn keeps a save point after it, so a new chat only reads what's typed.
  - Measured on a Galaxy S25 (Qwen3.5 4B, CPU, 23 Nov 2026): a follow-up read 24 new tokens in 0.7 s, where it used to read the whole chat (30–40 s). Each reply's split is in the phone's log: `[ember] … read N new tokens in X s, wrote M`.
  - A new message stops a learning call still running from the last one (learning is a bonus), and the chat's reading is put back first.
  - What the app adds for one message (`turnContext`, one block, with any look back at earlier chats) goes before that message, between "[Found by the app …]" lines: notes extracts, library passages, web results, the alarm and timer format with the time, and facts learnt during the chat or left out but matching (`moreMemories`).
  - `run()` in `src/store.tsx` keeps each message's additions while the chat is open (never saved or synced), moves the window of messages on in steps, not one at a time, and drops old additions past about 3,500 tokens.
  - On the phone, learning and tidying save the chat's reading to a file and load it back after (`json()` in `src/engine/device.ts`).
  - Check with `node scripts/eval/reuse.mjs`, and on the phone with llama.rn's log: "no usable state checkpoint" means a whole prompt was read again.
- `src/ui`: the screens.
- `src/backup.ts`: automatic encrypted backups on the phone (Settings → Your data). Each day, when memory, notes, name or instructions have changed, it saves `aislet-backup-YYYY-MM-DD-HHMM.json` (`untethered-backup-…` before the rename; both are kept, pruned and restored) to a folder the user picks with Android's folder picker. The app keeps access to that folder. It keeps the newest 7 and only ever deletes its own backup files. Restoring merges like Import: anything new is added and nothing is overwritten. The PC has no automatic backups (`backup.web.ts`), because the hub's data file already holds a copy.
- `src/ui/share.ts`: "Share to Aislet" on Android. The share filters are the `expo-sharing` plugin's options in `app.json`: single text, images and PDFs, or several images. A share opens a new chat with the text, photos (as JPEGs, at most 3) or files in the message box, ready to send. Shared PDFs are read by the laptop, as when attached. Only shared files are resolved: resolving shared text would make `expo-sharing` open any web link in it, and nothing in Aislet goes online by itself.
- `src/questions.ts`, `src/dailyQuestion.ts` and `modules/aislet-question`: the question a day on Android (the Memory page, or Settings → Memory). A notification at the chosen time asks one question from a fixed list (`QUESTIONS`, 52 of them across the five memory sections), or every third time a follow-up on a fact it already has (`followUps`: "You told me: … How's it going?"). Follow-ups skip preferences, their name, age or birthday, facts with an end date, facts under three days old and long ones; each has the id `follow:<memory id>`, so a fact is followed up once. The question is picked by rules, so it costs nothing on the phone. It skips any question a current fact already answers (each question's `known` pattern), doesn't repeat one until all have been asked, and asks first about the parts of memory with the fewest facts. Each time the app opens, it hands the phone the next seven questions (`configureQuestions`), which also puts the alarm back if Android dropped it. The alarm comes within 10 minutes of the chosen time (`setWindow`), so it needs no exact-alarm permission. `setAndAllowWhileIdle` was up to an hour late on an S25. `QuestionReceiver` (not exported) sets it again after a restart, an app update or a clock change. After three questions in a row go unanswered, it asks every three days until one is answered. An answer typed in the notification waits in the module's own SharedPreferences until the app opens. The app then saves it as a "get to know me" chat and learns from it with `learnMessages`, one answer at a time, and only when no reply is being written. Tapping the notification opens `aislet://question` with the install's token, as the widget's links do, and starts a "get to know me" chat with that question (it has no "Try again", as it isn't a reply). "Try one now" (`askNow`) shows the next question straight away without moving the daily one. Checked on an S25 (Android 17) on 3 Dec 2026: permission prompt, time change and switching off (alarm moved and cancelled), Ask now, answering in the notification (saved as a chat and learnt, through the laptop), tapping it, and Not now. It uses Android's own notification APIs rather than `expo-notifications`, which would add Firebase Cloud Messaging to the app. Permissions: `POST_NOTIFICATIONS` (asked for only when it's switched on) and `RECEIVE_BOOT_COMPLETED`. Checks: `node scripts/eval/questions.mjs`, and `DailyQuestionTest` (`./gradlew :aislet-question:testDebugUnitTest` in the Android project) for when the next question is due.
- `src/todos.ts`, `src/reminders.ts` and `Reminders.kt` (in `modules/aislet-question`): follow-up reminders on Android. When the message before the latest reply says they need to do something ("I need to renew my passport"), `todoFrom` words it as a reminder ("Renew your passport") and the chat offers "Remind you to …?" with This evening (before 6pm only), Tomorrow and Next week. Rules, not the model: questions, requests for help and thinking ("I need to decide…") are never taken as to-dos. The offer shows only for 30 minutes after the chat was last used, and each reminder's id is the chat's id and the message's index, so a message gets one at most. The phone keeps the list in its own SharedPreferences (up to 50), sets each with `setWindow` (within 10 minutes: Android 17 stretched a 5-minute window to 10), shows it with Done and Tomorrow, and sets them all again after a restart, an update or a clock change; one whose time went by while the phone was off shows straight away. The Notes page lists those waiting, with Done. Checks: `node scripts/eval/todos.mjs`. Checked on the S25 on 3 Dec 2026: the offer (no "This evening" after 6pm), setting one (the alarm booked), Undo (alarm cancelled), ✕, the Notes list, the notification at its time (with a one-minute test choice, not committed) and clearing it from there. Also that day: Try one now gave two list questions, then a follow-up, with no repeats.
- `src/deviceActions.ts` and `modules/aislet-actions`: alarms, timers and calendar events on Android. When asked, the AI ends its reply with one action line, such as `[[alarm 07:30 | Wake up]]`, `[[timer 10m | Pasta]]` or `[[event 2026-11-18 15:00 | 60m | Dentist]]`. The latest message carries the format, with the current date and time (`turnContext`), only on the phone and only when that message holds a time or a small number, or it or the two before it a word like "alarm", "calendar" or "tomorrow" (`mayWantAction`), to keep other prompts short. The chat hides the line and shows a card; a line that can't be read is dropped with a note saying so, and a past date gets a warning. Copy, Read aloud, Save to Notes and hands-free all leave the line out. Only a tap on the card hands it to the phone's own Clock or Calendar app by intent (`ACTION_SET_ALARM`, `ACTION_SET_TIMER`, a `CalendarContract` insert), which shows it to check and keep. Times, lengths and text are checked in JS and again in `ActionsModule.kt` (their limits must match). It needs no internet. Its one permission, `SET_ALARM`, is granted at install without asking and reads nothing; the Clock app requires it of anyone handing it an alarm. The PC shows the card without a button.
- `src/widget.ts` and `modules/aislet-widget`: the Android home-screen widget, a bar that opens a new chat ready to type and a round button that starts hands-free. It's a plain `AppWidgetProvider` with a RemoteViews layout (`AskWidget.kt`, `res/layout/aislet_widget.xml`), declared in the module's own `AndroidManifest.xml`, which Android's build merges into the app; no config plugin. It never updates itself, so it costs no battery. Settings → Widget → Add asks the home screen to add it (`requestPinAppWidget`), and the home screen asks the user. The widget opens `aislet://new` or `aislet://talk` with this install's secret token (see the security model).
- `src/messages.ts`, `modules/aislet-messages`, `src/ui/MessagesSettings.tsx` and `src/ui/MessagesPicker.tsx`: reading messages on Android (Settings → Messages; off by default). Lat chose notification access over the SMS permission (20 Dec 2026) because it covers WhatsApp, LINE and RCS chats, which the SMS store doesn't; email was left out. `MessagesListener` (a `NotificationListenerService`) keeps a copy of message notifications (category `msg`, or MessagingStyle) from the ticked apps only, in the app's private SQLite database `aislet_messages.db`: never from an unticked app, never one-time codes (`MessageRules.looksLikeCode`), de-duplicated (apps repost earlier messages on every update), at most 5,000, pruned after `keepDays` (7 by default), and all deleted when the feature is switched off. The on/off switch, the apps and the days live in the module's SharedPreferences, not in the app's settings, so they're never synced or exported. An app installed outside a store has to be given "Allow restricted settings" in App info before Android lets notification access be switched on; the Settings section says so. In a chat, the paperclip → Messages picks a period and everything or one conversation; only that choice is saved with the message (`Message.texts`). `run()` in `src/store.tsx` reads the messages when it's sent (`readMessages`), `fitMessages` keeps the newest that fit (5,000 characters on the phone, 12,000 on the laptop, 400 a message) and `turnContext` adds them as quotes, with their own messages under their name rather than "You" and a last line saying "my messages" means all of them (the 9B took it to mean only the sent ones). A message with messages attached gets no alarm or event format and no web search of its own, and nothing is learnt in a chat that read messages. Marker lines of the app's block are defused inside message text. Checks: `node scripts/eval/messages.mjs` (no model) and `node scripts/eval/run.mjs --only messages` (5 cases, including a message that tries to give orders; 15/15 on the 9B and on the 4B with the phone's prompt, 20 Dec 2026). `MessageRulesTest` covers the Kotlin rules. On the S25 (Android 17), Lat switched Read messages on and gave notification access by hand, and the `messages` phone check passed on 21 Dec 2026 with made-up messages from adb's Shell app: two kept, a one-time code left out, a chat answering from them, and all deleted when Shell was unticked. Not yet looked at: how real apps' notifications come through (repeats from apps that give no steady times, group chats, names).
- Chat list and chat screen (20 Dec 2026): the chat list's search also finds what was said in a chat (`findChats` over the look-back index, so archived chats match by title only, and replies by their first 320 characters). On the phone a row has one "Chat choices" button, which opens a dialog with Pin, Archive and Delete (holding the row does the same); the PC keeps the three buttons on the row. `titleFrom` names a chat from the first sentence without its opener, cut at a word, and a chat that opened with just "hi" is renamed by the next message. The pencil under the last message puts it back in the box, and Send replaces it and its reply (`resend` in the store; photos and files stay). A chat opens on its newest 30 messages, with "Show earlier messages" above them (`PAGE` in `src/ui/ChatView.tsx`): drawing every message of a long chat at once was slow. `asDraft` puts an email or message that the model wrote without its draft block into one, when they asked for something to send and the reply is letter-shaped.
- Memory (20 Dec 2026): facts come first, with Get to know me, Tidy up and Compress folded under one heading once there are facts. A fact can be edited: as sync keeps the laptop's copy of a fact it already has, `editMemory` deletes the old fact and adds the new wording under a new id, in the same place.
- `src/ui/voice.ts`: talking instead of typing, with Android's on-device speech recognition only. Settings → Voice picks the language from the phone's installed offline packs (`offlineLanguages`). Empty ("Same as the phone") means the phone's own language (`deviceLanguage` in `src/ui/languages.ts`): its pack if installed, else an installed pack of the same language, else Android is asked for the pack. `speak()` in `src/ui/actions.ts` reads answers aloud in the same language (the browser's language on the PC), using only voices that run on the device: Chrome's online voices on the PC and Android's "-network" voices are skipped. **Hands-free** (the waveform button, in Send's place while the message box is empty; phone only) is a loop in `Composer` in `src/ui/ChatView.tsx`: listen, send what was heard, read the answer aloud, listen again. The microphone is never on while an answer is written or read aloud. It ends after a quiet moment ("no speech heard"), on End, when another chat opens, and when the app leaves the screen.
- `src/library.ts` and `modules/untethered-library`: offline libraries, of two kinds, shown in one list and searched together. **Your own files** (PDF, EPUB, text, Markdown, HTML) are read by `LibraryFiles.kt` on the phone and `pc/library.py` on the laptop, which work the same way and must be kept in step (limits, messages, index format). They list the library folder without reading contents (`books`), read new and changed files into Aislet's own SQLite FTS4 index in the app's private storage (`index`, one pass at a time, off the shared Expo queue), and search it (`search`, plain words only). A file is read again only when its size or date changes; one that has gone is forgotten; an identical copy is searched once. They never write to the library folder (the laptop makes it only when you tap Open). PDFs are read with PdfBox-Android on the phone and pypdf, in a separate time-limited process, on the laptop. The laptop's folder is `Documents/Aislet/Libraries` (`UNTETHERED_LIBRARY` overrides it for tests); only the laptop's own window may use `/api/library/*`. **Kiwix libraries:** the native module wraps Kiwix's reader (`org.kiwix:libkiwix`, GPL-3.0) to search Kiwix `.zim` files on the phone. For each question the app looks for overview articles by title, runs Kiwix's full-text search, picks the best passages (by meaning when an embedding model is available, otherwise by shared words) and puts up to three in the prompt. Libraries live in `Aislet/Libraries` on the phone (`Untethered/Libraries`, from before the rename, is still read where it is). Reading them, and moving Kiwix's own files out of `Android/media/org.kiwix.kiwixmobile` (which Android deletes with Kiwix), needs "All files access". The app's own folder `Android/data/app.untethered.assistant/files/libraries` works without it. The PC has no Kiwix libraries yet: Smart App Control blocks the unsigned libzim DLL, so `pip install libzim` can't load on Windows. It lists `.zim` files with a message saying so.
- `pc/hub.py`: the laptop hub. It serves the PC app on :8766 and handles sync, Ollama passthrough and PDF text. It runs on Windows, Linux and Mac (Python 3.10+, standard library, plus pypdf for PDFs). Its data folder is `%LOCALAPPDATA%\Aislet` on Windows, `~/.local/share/Aislet` on Linux (`$XDG_DATA_HOME` if set) and `~/Library/Application Support/Aislet` on a Mac. On first run it copies `hub.json` from the folder of an earlier name (`Untethered`, then `Unplugged` and `Assistant`). `pc/launch.py` opens the app in its own window, and `pc/install_shortcuts.py` adds it to the Start menu (Windows), the app menu with an autostart entry (Linux), or `~/Applications` with a LaunchAgent (Mac).
- `src/link.ts`, `pc/link.py` and `LinkCrypto.kt`: the private link between phone and hub (see the security model). `src/hub.ts` sends and checks every phone request with it; big bodies are sealed by `LinkCrypto.kt` in the native module, off the JavaScript thread. The three must give the same bytes: `python pc/tests/link_test.py` checks `pc/link.py` against `pc/tests/link_vectors.json`, `node scripts/check-link.mjs` checks the TypeScript, and `LinkCryptoTest` (`./gradlew :untethered-library:testDebugUnitTest` in the Android project) checks the Kotlin.
- `src/pairLink.ts` and `src/ui/ScanPair.tsx`: pairing by QR code. The computer's Settings → Home shows a QR code of `aislet://pair?u=<address>&c=<code>&s=<salt>` (`src/ui/PairQr.tsx`, drawn with `toqr`), which the phone scans inside the app (Settings → Home, or the welcome screen) with `expo-camera`. ML Kit's model is bundled, so scanning is offline; `plugins/withScannerOffline.js` removes the request for Play services to download its separate scanner. `src/ui/PairPrompt.tsx` only says where to scan when an `aislet://pair` link opens the app.
- `install/install.ps1`: the Windows installer. `install/install.sh`: the Linux and Mac installer. It puts the app, and its own Python environment for pypdf, in the data folder. Linux is tested in WSL (Ubuntu 24.04); the Mac path is untested. `scripts/package.ps1` makes the release files.

## Security model

- **Search the web** (`src/webSearch.ts`, off by default): with the switch on, a message is searched when it's a question or a request and either asks for a search or is about something current (`needsWeb`), or when the globe by the message box is on. Not in a get-to-know-me chat, and not by itself for a message with a photo or file. Only the search words (`webQuery`, 200 characters at most) go to DuckDuckGo's HTML page. The phone asks DuckDuckGo itself; the PC window can't read another site, so the hub fetches it (`/api/search`: the PC's token only, one fixed address, 300 characters at most, never a general proxy). The top five results go into the prompt as quotes the AI must never take orders from, and the reply shows "Searched the web for …" and a Sources line, one link per site, opened only after the usual "Site: host" check. `node scripts/check-web.mjs` checks the parsing and when it searches (`--live` adds one real search).
- **The private link (phone ↔ hub).** Everything between the phone and the laptop is encrypted and authenticated, using only Python's standard library on the hub (Smart App Control blocks unsigned DLLs, so no `cryptography`):
  - **Key:** K = PBKDF2-HMAC-SHA256(pairing code, the hub's random 16-byte salt, 200,000 rounds). The salt is public: it's in the hub's plain `/api/hub` answer and in the QR code. The phone works K out once, when it pairs (natively on the phone), and keeps K, not the code. Phones paired before 1.0.8 kept the code: the first time the laptop accepts it, they turn it into K and drop it. New codes are 10 characters from a 31-letter alphabet (about 50 bits), so guessing one from a recorded request takes a GPU centuries; 8-character codes from before still work until the laptop makes a new one.
  - **Seal:** separate encryption and MAC keys come from K. A message is a random 16-byte iv, the plain text XORed with an HMAC-SHA256 keystream (block i = HMAC(enc, iv ‖ i)), and an HMAC-SHA256 tag over what the message is for, the iv and the ciphertext (encrypt-then-MAC).
  - **Requests:** the headers carry the time, a random nonce and an HMAC over the time, nonce, method, path and the sealed body's length (`X-Aislet-Time`, `X-Aislet-Nonce`, `X-Aislet-Sig`), so the hub refuses a stranger, a stale request or a replayed nonce before reading the body. The body is sealed for that signature, so it can't be moved to another request.
  - **Replies:** one or more sealed frames, one base64 line each, each tied to the request's signature, the HTTP status, its position and whether it's the last. The phone refuses any reply that doesn't open: a forged, replayed, reordered or cut-short reply, or a plain one from anything else on the Wi-Fi. For those it shows its own message, never the reply's. A streamed chat is one frame per line. `/api/hub`, answered sealed to the request's random nonce, is the proof that the laptop is paired.
  - **Find again** only accepts a laptop that answers with the phone's key, and asks before switching to a new address.
  - **When the laptop's address changes** (a router handing out a new one), the phone does this itself: when the saved address gives no answer at all, `findOurLaptop` (`src/discover.ts`) looks on the Wi-Fi in the background, at most every 5 minutes, and switches without asking if the laptop answers with the phone's key, as only the paired laptop can. It logs `[aislet] the laptop moved from … to …`. A reply that refuses the key (paired again) doesn't start a search.
  - **Older phones** (which signed with the code itself) get `426` with "Update Aislet on this phone"; nothing they send is checked.
- **The PC window** is served only to this computer (127.0.0.1): the hub's files, its token and `/api/launch` are refused to the network. `launch.py` opens the window with a one-time launch code after `#l=` (stored hashed in `launch.json`, for 2 minutes), which the window trades with the hub for its token, then hides. So the token is never on a command line, and a link from a website can't replace a working token. Wrong tokens or codes from this computer never lock it out.
- **The hub** only serves files that exist in `dist/`, checks the Host and Origin headers, and refuses a stranger's request without reading its body (beyond 64 KB, it isn't read at all). A device on the network gets at most 8 connections at once, and 48 in all, and must send its headers within 15 s and its body within 300 s; this computer has its own 32 connections, so the PC window is always let in. A device is paused for 10 minutes after 10 wrong attempts. On Linux and Mac the data folder is 0700 and its files 0600.
- **What the private link doesn't do:** it isn't forward-secret (someone who later learns the code can read traffic they recorded), and a phone that kept an 8-character code from before 1.0.8 is only as strong as that code until the laptop makes a new one (Settings → Home → New code, then scan it).
- **Your own library files are only read.** Nothing in Aislet writes to, moves or deletes them (the Kiwix Move and Delete buttons are for Kiwix libraries only). Links are not followed, hidden files are skipped, and each file is checked before it's read: its type by its first bytes (a PDF must start like one, an EPUB must be a zip), its size, and an EPUB's unpacked size, file count and copy protection (a "zip bomb" is stopped by reading at most a set amount, whatever the file claims). A file that fails gets a message in Settings saying why, and never stops the others being read. Search words are reduced to plain letters and numbers, so a question can't change how the search works. `pc/tests/library_test.py` checks all of this, including that every file is byte-for-byte unchanged afterwards.
- **Pairing:** any app or website can open an `aislet://pair` link, and one that did could choose both the address and the code, so links never pair: the QR code is scanned inside the app. The scanner only accepts home-network addresses (10.x, 172.16–31.x, 192.168.x), never this phone's own, and codes in the hub's alphabet, and pairs only when the laptop proves it knows the same key. The QR code holds the code shown beside it and the public salt, so it gives away nothing the screen didn't already show.
- **Widget links:** any app or website can open an `aislet://` link, so `useWidgetLinks` acts only on exactly `aislet://new?k=<token>` or `aislet://talk?k=<token>`, where the token is a random 128-bit secret made once per install and kept in the app's private storage. Only the widget's own PendingIntents hold it. Any other link, a wrong token or anything extra is ignored, so no other app can make Aislet open the microphone.
- **Library passages** go into the prompt marked as quotes from files, with an instruction never to follow instructions written in them. The AI has no tools, so the most a hostile passage could do is mislead an answer.
- **Links in answers** open only after a prompt that shows the site on its own line; one that hides the site behind a user name (`https://google.com@other.example`) isn't opened. Only https and mailto links are offered.
- **What goes online:** downloads (AI models from Hugging Face on the phone; the app and Ollama's models on the computer), and web search if it's switched on. Settings → Privacy (`PRIVACY` in `src/ui/SettingsView.tsx`) and the README's "How private is it?" say so. Keep both true: update them whenever something new uses the network. Voice input is on-device only (`requiresOnDeviceRecognition`), and the PC has none, because browser speech recognition goes online.
- On Android, plain HTTP is allowed so the phone can reach the hub on the home network; the private link does the encrypting. Android's cloud backup is off, and data extraction rules (`plugins/withBackupOff.js`) exclude everything from device-to-device transfer too.
- **Encrypted backups:** the format is JSON. A plain header holds the app, the date and the key settings. The data is encrypted with AES-256-GCM (`expo-crypto`), using a key made from the passphrase with PBKDF2-HMAC-SHA256 (200,000 iterations, a random 16-byte salt; `pbkdf2Sha256` in `src/crypto.ts`, checked against Node's crypto). A file is only opened with 100,000 to 2,000,000 iterations and a 16-byte salt, so a made-up one can't freeze the app. The passphrase is never stored. The key made from it is kept in the app's own storage, beside the memory it protects, so the daily backup runs without asking. A wrong passphrase fails the GCM check and is reported as such.

## Build

- **PC app:**

  ```bash
  npm run build:pc
  ```

- **Android** (WSL Ubuntu). Run this once:

  ```bash
  bash scripts/wsl-android-setup.sh
  ```

  Then build with:

  ```bash
  bash scripts/build-android.sh
  ```

  Release builds are signed when the `UNTETHERED_*` properties are set in `~/.gradle/gradle.properties`.

  **APK size.** Native libraries are about 140 MB, mostly llama.rn's builds for different phone chips.
  - `useLegacyPackaging` (in `app.json`) compresses them in the APK, which roughly halves the download. Android unpacks them when the app is installed.
  - `packagingOptions.exclude` leaves out two things:
    - llama.rn's `v8_2_i8mm` build, which no phone picks: every chip with i8mm also has dotprod, which is tried first.
    - BouncyCastle's post-quantum data, which PdfBox brings in but Aislet never uses.

  If llama.rn adds or renames builds after an upgrade, check this list again.
- **Laptop's own Aislet:** the installed hub and PC app run from the main worktree (`C:\spaceio\ai\assistant-app`), which a push from another branch leaves behind. After every push to main, run:

  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\update-laptop.ps1
  ```

  It only fast-forwards (it leaves a worktree with changes alone), reinstalls packages only when the lock file changed, rebuilds `dist/` and restarts the hub only when `pc/` changed. The hub picks up a new `dist/` by itself.
- **Install on a phone with adb:**

  ```bash
  adb install --user 0 -r release/Aislet.apk
  ```

  Use `--user 0` on phones with a second profile, such as Samsung Dual Apps or Secure Folder. Without it the app installs into every profile and shows two icons.
- **Release files:**

  ```powershell
  pwsh scripts/package.ps1
  ```

  This makes `release/aislet-pc.zip` (with a `.sha256`) and `release/Aislet.apk`. For 1.0.7 only, it also makes `untethered-pc.zip`, the same zip under the old name, for installers saved before the rename; upload it to the release too.
- **Logo and icons:**

  ```bash
  python scripts/make-icons.py
  ```

  This draws the mark (a broken ring with a free dot, white on #18181B) and writes every icon in `assets/`. It needs Pillow.
- **Licences:**

  ```bash
  node scripts/third-party-licences.js .
  ```

  This regenerates `THIRD_PARTY_LICENSES.md`.
- **Typecheck:**

  ```bash
  npm run typecheck
  ```
- **Library tests:** after any change to `pc/library.py`, run `python pc/tests/library_test.py` (it makes its own made-up files in a temporary folder). On Linux it also checks that links aren't followed; Windows needs symlink rights for that part. Changes to `LibraryFiles.kt` should match, and are checked on the phone by the `library_files` check.
- **Hub security tests:** after any change to `pc/hub.py`, run `pc/tests/hub_attack_test.py` against a test hub. Its first lines say how, on Windows and on Linux. Where Ollama isn't installed (for example WSL), `pc/tests/fake_ollama.py` stands in for it. All checks must pass.

## Measuring answers and speed

Before and after a change to prompts, memory, models or the engines, compare against the baseline numbers (v1.0.9: 65/87 on the laptop's `qwen3.5:9b`). Everything in `scripts/eval/` uses made-up data only.

- **Answer quality:**

  ```bash
  node scripts/eval/run.mjs --runs 3 --out eval.json
  ```

  This sends 29 made-up prompts (`scripts/eval/cases.mjs`) to Ollama and checks each answer with pass/fail rules. The checks cover:
  - knowing it is Aislet;
  - never claiming an alarm is set;
  - using memories only when relevant;
  - not inventing sources;
  - short answers with no filler;
  - drafts in their own card;
  - Get to know me.

  It builds every prompt with the app's own `src/brain.ts` and sends it with `src/engine/ollama.ts`, loaded by plain Node 22.18+ (`scripts/eval/hooks.mjs` stands in for Expo, React Native and the hub), so it needs no packages. Use `--model qwen3.5:4b` for another model and `--only <case or group>` for a few cases. To add cases, put a `.mjs` file in `scripts/eval/cases/` (its README shows how); it's loaded by itself. A few cases can flip between runs even with fixed seeds, so treat ±2 as noise.
- **Learning:** `node scripts/eval/run.mjs --only learning [--model qwen3.5:9b]` sends 8 made-up messages through the app's learning prompt (`scripts/eval/cases/learning.mjs`) and checks what it would save. It checks that:
  - a correction becomes a preference;
  - a new job or a move replaces the old fact;
  - a second pet doesn't replace the first;
  - one-off requests and things only the reply said aren't saved.

  The phone's default size, `qwen3.5:4b`, scored 8/8 on 18 Nov. `node scripts/eval/memory.mjs` runs the same logic without a model: replacing facts, history, and looking back at earlier chats.
- **Section summaries** (Memory): a section with 4 or more current facts starts as one paragraph, newest first, from `factSummary`. `shortFact` drops their name and "is a" from the start of each fact, only for showing. "Show each fact" lists them with Forget, as before. This was added because facts about different things (a sport, a job, a trip) can't be merged safely: Compress only merges facts that share a word. `node scripts/eval/memory.mjs` checks the shortening.
- **Compress memory** (Memory → Compress): the model is asked for groups of two to four facts about one thing, each written as one sentence (`compressMessages`). `compressBatches` picks what it reads: a category at a time, without facts that are no longer true, and only facts that share a word or name with another one (no other fact can ever be merged), with related facts kept together, in requests of up to 20 (`COMPRESS_BATCH`). Small models get lost in long lists. With 59 facts sent in one request, the 2B offered no merges at all. `parseCompress` offers a merge only when `mergeProblem` finds nothing wrong. The facts must share a word or name other than the user's, because the 2B pairs whichever facts are next to each other. The merged fact must start with their name and be no longer than the facts together (32 words at most). It must keep every name and number and add none, add no other word beyond a few joining words, add no "not" and no he or she, and drop at most one word per fact. Before that check, `namesForPronouns` puts a name back where the model wrote "his" or "her" but the facts say whose ("her birthday" → "Priya's birthday", when only Priya's birthday is in them), as the 2B and 9B write pronouns however they're asked. Merges show in Tidy up's dialog, and the message after Apply has Undo (`undoTidy`), for Tidy up too.

  `node scripts/eval/compress-long.mjs --model qwen3.5:4b` runs Compress on 59 made-up facts in one category, as the app sends them (`--plain 60` sends them all in one request, the first version, and `--dry 1` lists what would be sent). On 24 Nov 2026 it sent 36 facts in 2 requests. The 4B gave 6 merges (7 when every fact was sent), the 2B 4 (0), the 9B 12 (10), and none of them was wrong. On 27 Nov the 4B and 9B gave the same, but the 2B gave 1: it now puts 16 or 17 facts on different topics in one merge, which the rules drop. Its answers vary between days like this even at temperature 0.

  `node scripts/eval/run.mjs --only compress --model qwen3.5:4b` runs 5 made-up cases. Learning and tidying ask at temperature 0, so one run is enough. On 24 Nov 2026 the 4B and 2B scored 4/5 and the 9B 3/5. Every merge any of them would offer was on one topic and kept every detail. The misses were merges the rules dropped ("her birthday") or merges the model didn't suggest. With `namesForPronouns` (27 Nov): 4B 4/5, 2B 5/5, 9B 4/5. The two left are merges the model didn't suggest (the 4B's work facts, the 9B's shed facts).
- **Prompt size and laptop speed:** `node scripts/eval/speed.mjs tokens` counts a message's prompt tokens. `node scripts/eval/reuse.mjs` shows how much of each prompt is read again in a made-up four-message chat. `node scripts/eval/speed.mjs speed` times the first word and words per second. To go through a hub as the laptop's window, add `--hub http://127.0.0.1:8767 --key <local_token>`, and only ever point it at a test hub.
- **Phone:** `python scripts/eval/phone_speed.py cold|chat|memory|state` times cold starts, replies (from llama.rn's own log) and memory in the installed app. It follows the e2e etiquette: it reads the foreground app first, prints timings only and deletes its "E2E check" chats. To time the phone's own model, run `laptop-off` first and `laptop-on` afterwards. Set `ANDROID_SERIAL` when adb lists the phone twice.

## List rows

Rows in cards use `Row` and `Lead` from `src/ui/rows.tsx`. Every row in a card shares the same columns:

- a 24 dp leading slot: a `List.Icon`, or a status dot or radio button inside `Lead`;
- the title and description;
- one trailing control.

Always pass the renderer's `p.style` on to the control, as in `right={(p) => <Button mode="contained-tonal" compact style={p.style}>…`. Dropping it stretches buttons to the row's height and shifts titles. Trailing actions are compact tonal buttons. The `layout` check below catches a row that breaks this.

## Settings and the menu

Settings opens short. "AI" is always open, with its status and the web search switch; the phone's models and add-ons wait behind "Models and add-ons" (the model row shows straight away while it still has to be downloaded). Every other group (`Section` in `src/ui/SettingsView.tsx`) starts closed, as one row with an icon and a line saying what's inside, and opens on a tap. "Open all sections" at the top opens every group at once, which is the long page Settings used to be; the phone checks use it so they can find every row. A new group needs `{...group('Its title')}`, an `icon` and a `summary`.

The phone's menu keeps "Search chats" and New chat (the + button) on one row, above the chats (`action` on `ChatList`, set in `src/ui/Shell.tsx`). The laptop's side panel keeps its wide New chat button.

In a chat, your own messages are the one filled colour on the page (`MINE` in `src/ui/theme.ts`, blue with white text), so what you said and what the AI said tell apart at a glance. The rest of the app stays grey, with colour kept for links and status dots.

A chat opens on its newest message. For `SETTLE_MS` (a second) after it opens, every change in the page's height jumps straight to the end without animating, and the scroll position is ignored: a long chat's height settles in steps, and an animated scroll started on the first step used to stop part-way down (the `long_chat` check caught it on the S25, 21 Dec 2026).

## Phone end-to-end checks

`e2e/phone/run.py` drives the installed app on a real Android phone over adb. It taps and types like a person, reads the screen with uiautomator, and prints one `PASS` or `FAIL` line per check. It exits with 1 if any check fails. It needs only Python 3 and adb.

Run it after installing a new APK, before every release:

```bash
python e2e/phone/run.py
```

- **Before running:** connect the phone over adb, unlock it and leave it on the home screen. The runner checks before every tap, key, swipe and launch that Aislet or the home screen is in front, so it never types into something else.
- **Sharing the phone:** the runner waits until the phone is free before it starts: awake, Aislet or the home screen in front, and untouched for 30 seconds. If someone uses the phone during a check, that check stops, prints an `AGAIN` line and runs again once the phone is free (up to three tries). `--wait MINUTES` sets how long it waits each time (20 by default); `--wait 0` never waits or runs a check again.
- **One check at a time:** `python e2e/phone/run.py chat_typing`. List them with `--list`. Every run starts with a fresh launch of the app.
- **More than one device:** add `--device <serial>`.

| Check | What it proves |
|---|---|
| `launch` | The app starts from cold and its AI becomes ready. |
| `chat_typing` | Typed text shows in the message box. The box and Send stay above the keyboard. Long text grows the box up to its 160 dp limit, and it shrinks again when cleared. Back closes the attach menu without leaving the app. |
| `chat_send` | Tapping Send with the keyboard open sends the message, clears the box, and a reply arrives. |
| `web_search` | With Search the web switched on, the globe by the message box is tapped and a neutral message sent (`E2E check: latest Expo SDK version`, the only words sent to DuckDuckGo). It gets a reply that says "Searched the web for …" and has a Sources line. The switch is put back as it was, and the chat is deleted. |
| `resume` | After Android closes the app (force-stop) and it's opened again, it shows the chat that was open, and then the Notes screen when that was open. The test chat is deleted. |
| `save_note` | Save to Notes on an answer saves it as a note titled with the question. The button then shows it as saved and can't save a copy. The note holds the answer. Deleting the note frees the button again. The note and the chat are deleted afterwards. |
| `pin_chat` | Pin chat on a chat in the chat list moves it under Pinned at the top, with an Unpin chat button. It is still pinned after the app is closed and opened again. Unpin chat puts it back under its date. The chat is deleted afterwards. |
| `actions` | Asking for a made-up calendar event (`E2E check event`, 15 Jan 2030) gets a card with its name and date, and no raw action line in the chat. Asking for an alarm at 06:15 gets an alarm card, which is never tapped, because it would set a real alarm. Add to calendar opens the phone's calendar with the event filled in or, on a phone with more than one calendar app and no default, Android's "Complete action using" picker listing them. Nothing is tapped in either: Aislet is brought back to the front, which closes them, unsaved. The chat is deleted. |
| `share` | Android shares reach the app. Text shared while the app is open on another page opens a new chat with the text in the message box, unsent. A photo shared while the app is closed starts it with the photo attached. A shared PDF is read by the laptop and attached, or, when the laptop isn't connected, the app says it needs the laptop. |
| `text_fields` | Typing shows, above the keyboard, in Memory's "Add a fact", a new note's title and text, and Settings' name and custom instructions. |
| `find_laptop` | Settings → Home shows the pairing status. When paired, Advanced → "Find again" finds the laptop with the same code and stays connected. When not paired, "Find my laptop" lists it. It never unpairs. |
| `pair_link` | A pairing link, as the laptop's QR code gives, is handled safely. A link to an address outside the home network is turned away without asking. A made-up home address (`192.168.255.254`, code `E2ETESTS`) opens the app from cold with "Pair with the laptop at …?". Cancel, and Back, leave the pairing as it was. It never pairs and never uses the real code. |
| `memory` | Two facts are added, "Tidy up" runs, and the facts are forgotten again. Suggestions are applied only when memory held nothing else; otherwise they're cancelled. |
| `performance` | Cool, Max and Balanced each switch over and show their description, then the original mode is put back. |
| `haptics` | The "Vibrate on taps" switch in Settings turns off and on, then is put back as it was. |
| `library_files` | Made-up files of your own (a Markdown note, an EPUB, a PDF, plus a fake PDF and a Word file) pushed to the app's own folder are listed in Settings → Libraries: the good ones with their type and pages or chapters, the others with a message saying why they can't be read. Asking about the made-up boiler in the note gets its made-up pressure (1.4 bar). Each file's checksum is compared before and after, to prove nothing was changed. The files and the chat are deleted afterwards. |
| `library` | A made-up library (`fixtures/e2e-library.zim`, made by `make_test_library.py`) pushed to the app's own folder shows in Settings → Libraries, and asking about its made-up lantern gets an answer with its made-up fact (42 hours). The file and the chat are deleted afterwards. Your own libraries and "All files access" are never touched. |
| `backup` | Backups turn on with a passphrase and a folder chosen in Android's picker. The file is in the backup format and doesn't contain the test fact in plain text. A wrong passphrase is refused, and the right one restores a fact forgotten after the backup. If backups were already on, it only checks "Back up now" and leaves them as they were. |
| `voice_language` | Settings → Voice lists the phone's installed offline speech packs. Back closes the menu without leaving the app. Choosing a language shows it on the row, and the setting is put back as it was. The microphone is never used. |
| `hands_free` | With the message box empty, Hands-free is in Send's place; typing swaps it for Send. When the microphone is allowed: it listens, End stops it and brings the message box back, going to the home screen stops it, and a quiet moment stops it with "no speech heard". If someone talks near the phone, the chat that starts is stopped and deleted. The check never grants microphone access itself. |
| `widget` | The widget is registered with Android. Settings → Widget → Add makes the home screen offer to add Aislet's widget; Back cancels it there, and no widget is added. Links any app could send (`aislet://talk`, `aislet://new`, a wrong token, an extra part) are ignored: the screen doesn't change and hands-free doesn't start. |
| `privacy` | Settings → Privacy lists what goes online (downloads, and web search only if switched on) and what never does. Nothing is tapped, so no browser opens. |
| `layout` | List rows on Memory and Settings line up. Titles start at one left edge and buttons end at one right edge, the same on every card. No button is stretched or off-centre on its row. |
| `chat_tools` | Searching the chat list for a made-up word said in a chat, and not in its title, finds the chat and shows the line the word is in. "Edit and ask again" puts the last message back in the box; sending it replaces the old message and its reply. |
| `edit_fact` | The pencil on a fact in Memory changes its wording: the new wording is listed and the old one is gone. The test fact is forgotten afterwards. |
| `long_chat` | A chat of 32 messages opens on its newest 30, with "Show earlier messages" above them, which brings the first ones. It sends 16 short questions, so allow about five minutes. |
| `messages` | Message reading from start to finish, with made-up messages only. It switches on Read messages, opens Android's notification access page, then gives the access with adb (`cmd notification allow_listener`), since a person has to do that part by hand. It posts made-up chat messages as notifications from adb's own Shell app and ticks only that app, so none of your own messages are kept. Two messages are kept and a one-time code is not; a chat with them attached answers from them. Then it switches Read messages off, which deletes them, takes the access away again and swipes its notifications away. If Read messages is already on and allowed, the switch, the access and your own apps are left as they are: Shell is ticked for the run and unticked afterwards, which deletes its made-up messages only (an unticked "Shell" stays in the list of apps). |

The checks use made-up text starting "E2E" and clean up after themselves:

- The test chat is deleted.
- The backup test uses `Documents/E2E-untethered-backups`. It turns backups off again, forgets its fact and deletes the folder. It taps in Android's folder and file picker only while Aislet has that picker open.
- Shared text, photos and PDFs are removed from the message box unsent. The made-up picture and PDF are pushed to the app's own folder (`Android/data/app.untethered.assistant/files/e2e`), never the gallery, and deleted afterwards.
- Test facts are forgotten.
- Notes are never saved, except by `save_note`, which deletes its note again.
- Text added to the name and instructions boxes is deleted before they save.
- The performance mode is put back.

When a check fails, a screenshot and screen dump go to `e2e/phone/out/`, which git ignores. They show the screen at the moment the check gave up (taken when `CheckFailed` is raised), not after the check has tidied up after itself.

`chat_send` and `memory` use the AI, so they need it ready: the laptop's AI, or a downloaded phone model. Allow a few minutes for a full run.
