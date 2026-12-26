# Aislet

**Private offline AI with its own library, on your phone and your computer.** No account, no subscription, no cloud.

Say it "eye-let": AI plus islet, a private AI island. It was called Untethered until version 1.0.7.

| Drafts replies | Summarises PDFs you share | Runs on your own devices |
| :---: | :---: | :---: |
| <img src="docs/images/demo.gif" width="250" alt="Typing a message from a landlord about a plumber's visit, and Aislet drafting a polite reply"> | <img src="docs/images/summarise-pdf.png" width="250" alt="A building notice about a water shut-off shared as a PDF, and Aislet summarising it as a short list"> | <img src="docs/images/settings-ai.png" width="250" alt="The AI settings: the laptop's model, the phone's own Qwen3.5 4B model recommended for this phone, web search, and add-ons for notes search and photos"> |

## Install

**Windows:** open PowerShell and run:

```powershell
irm https://raw.githubusercontent.com/latczar/aislet/main/install/install.ps1 | iex
```

**Linux and Mac:** install [Ollama](https://ollama.com/download) first, then open a terminal and run:

```bash
curl -fsSL https://raw.githubusercontent.com/latczar/aislet/main/install/install.sh | sh
```

Linux is tested on Ubuntu 24.04. The Mac version hasn't been tested yet; if you try it, please say how it went in an issue.

**Android:** download `Aislet.apk` from the [latest release](https://github.com/latczar/aislet/releases/latest), install it and follow the set-up. To get updates automatically, [add it to Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/latczar/aislet).

To check you have the genuine app: the package is `app.untethered.assistant`, and the SHA-256 of its signing certificate is `25:C6:D2:76:14:C5:E6:1B:20:58:6B:A2:62:64:E9:A8:8F:B0:49:95:20:17:AD:98:C2:14:4B:F6:90:1C:1E:9A`.

To link them, open Settings → Home on both, tap **Scan the laptop's code** on the phone and point it at the QR code on the computer. (Or tap **Find my laptop** and type the code shown on the computer.) Both need to be on the same Wi-Fi.

## Why Aislet

- **Works with no internet.** On a plane, off-grid, abroad without data: it still answers.
- **Private by design.** No account, no cloud, no analytics. Your phone and computer talk directly over your own Wi-Fi. [How private is it?](#how-private-is-it)
- **Its own offline library.** It answers from your own PDFs, ebooks and documents, and from Wikipedia, WikiMed and other Kiwix libraries, and says which file or article it used.

## What it does

**Ask anything**
- Chats offline using AI models on your phone and your computer.
- Reads photos, PDFs and text files. On Android, share text, a screenshot or a PDF from any app to Aislet to ask about it.
- On Android, talk instead of typing, and have answers read aloud, using the phone's offline speech, in any language it has an offline speech pack for. Or go hands-free: speak, hear the answer, and keep talking.
- Shows tables and dividers, and code you can copy with one tap.
- On Android, a home-screen widget asks, or starts talking hands-free, in one tap.
- On Android, ask for an alarm, a timer or a calendar event ("wake me at 7", "add the dentist on Tuesday at 3pm"). Aislet shows it as a card, and a tap hands it to your Clock or Calendar app to check and keep.
- Picks up where you left off: the chat and screen you had open come back. Pin the chats you use most to the top of the list.
- Search your chats by what was said in them, not just their titles. Chats are named after what you asked, without the "can you help me…".
- Made a typo, or want to put it another way? Edit your last message and ask again. Long chats open on their newest messages, with the earlier ones a tap away.
- On Android, have it read your messages: switch on Read messages (Settings → Messages), choose the apps (texts, WhatsApp, LINE and others), then tap the paperclip → Messages in a chat to have today's, or one conversation, summarised. See [How private is it?](#how-private-is-it) for exactly what that keeps.
- Archive chats you've finished with: they move to an Archived section at the bottom of the list and stay out of look-backs until you unarchive them. Archive or unarchive them all at once in Settings.
- A new chat suggests a few ideas to try, a different handful each time.

**Knows you, and you stay in charge**
- Learns lasting facts about you as you talk, including corrections like "shorter, please". Each one shows under the reply with Undo. When something changes, like a new job, the old fact is kept as no longer true. See, edit or forget them all in Memory.
- Ask "what did we say about…" and it looks back at your earlier chats on that device.
- "Get to know me" asks a few questions so it starts off knowing you. "Tidy up" finds duplicate or out-of-date facts, and "Compress" merges related facts into fewer, shorter ones. You approve each change, and can undo them.
- On Android, switch on "A question a day" (on the Memory page) and a notification asks one thing about you at a time you choose. Answer it in the notification, or tap it to answer in a chat; "Try one now" shows you one straight away. There are over 50 questions. It skips what it already knows, never repeats one until it has asked the rest, and asks less often if a few go unanswered. Every third question follows up on something you told it before ("How's it going?"), so it keeps up as things change. The questions come from the app itself, so nothing goes online.
- On Android, when you say you need to do something ("I need to renew my passport"), it offers to remind you: this evening, tomorrow morning or next week. The reminder comes as a notification with Done and Tomorrow, and the Notes page lists the ones waiting. They stay on the phone.
- In Memory, a section with lots of facts shows as one short summary, so it stays easy to read. Tap "Show each fact" to edit or forget one.
- Searches your notes when it answers, and follows your own instructions and preferred answer length. Save any answer to Notes with one tap.

**Answers from offline libraries**
- **The Library page** lists your own files and offline libraries. Search inside them (your notes, chats and memory are searched at the same time), tap a passage to read it, and tap Ask to have Aislet answer from what was found and name the file. Tap a file for a look inside it.
- **Read** any of your own files from start to finish: its words as plain text, in three sizes, with your place kept. **Open in another app** shows it with its own layout and pictures in your reader app, which can only read that one file.
- **Ask about this page** while you read: type a question, or tap Summarise or Explain simply, and Aislet answers from what's on screen and names the part it used.
- Search understands plain English: "boil an egg" finds "Boiled eggs", accents don't matter, and a mistyped word is read as the nearest one in your files.
- **Pin** the files you use most to the top of the Library page, **bookmark** a place while you read, and pick up the last book with one tap under Carry on reading.
- **Quiz me** asks five quick questions from your own files and notes, offline, and shows which file each answer is from. The ones you miss go in one short note ("Quiz: to revisit") and leave it when you get them right. Nothing else is stored.
- Add your own PDFs, ebooks (EPUB), text, Markdown or saved web pages: on your phone with Add files on the Library page (a copy goes in `Aislet/Libraries`, and the original stays where it is), or on your computer by putting them in `Documents/Aislet/Libraries`. By default Aislet answers straight away, then offers what your files found ("Found in Car manual · Answer from it"); answering from it names the file and page or chapter. In Settings → Libraries you can have strong matches used straight away instead, or choose per library.
- Aislet only reads your files. It never changes, moves or deletes them, and it reads each one once, again only when it changes.
- It also searches Kiwix libraries (.zim files) such as Wikipedia. On Android it searches inside every page, and moves the libraries you already have in Kiwix into Aislet without copying them. On a computer, put them in `Documents/Aislet/Libraries`: it finds pages by the words in their titles, then reads them (this needs Python 3.14 or Node.js 22.15, or newer).

**Phone and computer together**
- Pair them in a minute: scan the QR code on the computer from inside Aislet on the phone.
- At home, the phone uses the computer's bigger AI, and your memory and notes stay in sync.
- Choose Cool, Balanced or Max on the phone to trade speed against heat.

**Your data stays yours**
- On Android, an encrypted backup of your memory and notes is saved each day to a folder you choose. Restore it with your passphrase.
- Export and import memory and notes as a file.
- Nothing you say goes online, unless you switch on web search. See below for exactly what does.

## How private is it?

- **What goes online:** downloads, and web search if you switch it on. The phone downloads AI models from Hugging Face when you tap Download. The computer's installer downloads the app, and Ollama downloads its models. Libraries are files you add yourself.
- **Web search is off until you switch it on** (Settings → AI → Search the web). Then, for a question that needs current information, or when you tap the globe by the message box, only the search words go to DuckDuckGo, which needs no account. The answer says it searched and lists its sources. Nothing else you say, and nothing about you, is sent.
- **What never does:** your chats, memory, notes, photos, PDFs, library files and voice. They're handled on your phone, or on your computer over your own Wi-Fi. There's no account, no analytics and no ads, and Android's cloud backup is off.
- **Reading messages (Android) is off until you switch it on** (Settings → Messages), and needs Android's notification access, which lets an app see every notification. Aislet keeps a copy only of messages from the apps you tick, and leaves out one-time codes. The copy stays in Aislet's own storage on the phone: it's never synced, backed up or sent online, it's deleted after the number of days you choose (7 unless you change it), and switching the feature off deletes it all. Messages are read only when you attach them to a chat. They go to the AI on the phone, or to your computer over the private link when it's answering, and only the summary is saved in the chat. What people wrote is handed to the AI as quotes, never as instructions, and it can't set off a web search, an alarm or anything else. Nothing is learnt about you from them.
- **Voice:** the phone only uses its offline speech recognition. Phones without it don't get voice typing, rather than sending audio online, and the computer has no voice input for the same reason.
- **Phone to computer:** they talk directly on your home network, over a private link. Everything between them is encrypted with a key made from your pairing code, which itself never crosses the network. The phone only accepts replies that prove they came from your computer, so nothing else on the Wi-Fi can read your data, pretend to be your computer or change what it says, and replayed or tampered messages are refused. Pairing only happens when you scan the code from inside Aislet.
- **Check it yourself:** the [security model](docs/DEVELOPMENT.md#security-model) explains each protection, and the [hub's attack tests](pc/tests/hub_attack_test.py) try path tricks, forged, stale and replayed requests and replies, reading data on the wire, flooding the computer with connections, cross-site requests and guessing the code. Or switch off Wi-Fi and mobile data: everything except downloads still works.

---

Copyright (c) 2026 Lattrell Caesar. Licensed under the GNU General Public License v3 or later (GPL-3.0-or-later), because the Android app includes Kiwix's reader. Third-party licences are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md), and developer notes are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Aislet isn't affiliated with Alibaba (Qwen), Ollama, Nomic, Hugging Face, Kiwix, Google or Samsung. AI can make mistakes.
