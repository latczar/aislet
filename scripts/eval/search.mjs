// How reliably a question finds the right passage in your own files: the app's own code from the question to the
// passages, over a made-up library of 320 files read and searched by the laptop's reader (pc/library.py, which the
// phone's LibraryFiles.kt must match). No model, unless --meaning asks Ollama's nomic-embed-text to judge as a chat
// does when it's there.
//   node scripts/eval/search.mjs [--show] [--meaning]     --show lists every miss
import './hooks.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ASKED, FILES, LATER, LATER_FILES, LATER_UNRELATED, MISTYPED, UNRELATED, noise } from './search/library.mjs';

const lib = await import('../../src/library.ts');
const show = process.argv.includes('--show');
const meaning = process.argv.includes('--meaning');
const MISSES_ALLOWED = 6; // what it misses today, all in the later set (see --show): it fails when search gets worse
const pc = fileURLToPath(new URL('../../pc', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'aislet-search-'));
const BRIDGE = `
import json, sys, time
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from library import FileLibrary
root = Path(sys.argv[2])
files = FileLibrary(root / "index.db", [root / "Libraries"], lambda p: [])
files.index()
print(json.dumps({"ready": len(files.visible)}), flush=True)
for line in sys.stdin:
    ask = json.loads(line)
    began = time.perf_counter()
    got = files.near(ask["words"]) if "words" in ask else files.search(ask["query"], ask["limit"], ask.get("book", ""))
    print(json.dumps({"got": got, "ms": (time.perf_counter() - began) * 1000}), flush=True)
`;

mkdirSync(join(root, 'Libraries'));
const all = [...noise(300), ...FILES, ...LATER_FILES];
for (const [name, ...parts] of all) writeFileSync(join(root, 'Libraries', `${name}.md`), parts.map(([h, t]) => `## ${h}\n\n${t}\n`).join('\n'));

const python = spawn('python', ['-X', 'utf8', '-c', BRIDGE, pc, root], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: python.stdout })[Symbol.asyncIterator]();
const times = [];
async function call(ask) {
  if (ask) python.stdin.write(`${JSON.stringify(ask)}\n`);
  const { value, done } = await lines.next();
  if (done) throw new Error('the reader stopped');
  const answer = JSON.parse(value);
  if (ask?.query) times.push(answer.ms);
  return answer.got;
}
/** The laptop's reader, as the app sees it (src/libraryNative.web.ts). */
const files = {
  search: (query, limit, book = '') => call({ query, limit, book }),
  near: (words) => call({ words }),
};

try {
  await call();
  // The Library page (findInLibrary in src/store.tsx) and a chat's offer (searchLibraries there).
  const page = async (question) => {
    const found = await lib.findInFiles(files, lib.searchQuery(question));
    return lib.libraryCandidates(found.instead ?? question, found.pages, 12).filter((h) => (h.match ?? 0) > 0);
  };
  let judge = (candidates) => candidates.filter(lib.worthOffering);
  if (meaning) {
    const { brain, createOllamaEngine } = await import('./app.mjs');
    const engine = createOllamaEngine({ send: (method, path, body, signal) => fetch(`http://127.0.0.1:11434${path}`, { method, body, signal }), where: 'laptop', label: 'eval' });
    judge = async (candidates, question) => {
      const [vec] = await engine.embed([question], 'query');
      const vectors = await engine.embed(candidates.map((c) => `${c.title}\n${c.text}`), 'document');
      return candidates.map((c, i) => ({ ...c, score: brain.similarity(vec, vectors[i]) })).filter((c) => lib.worthOfferingByMeaning(c.score, c)).sort((a, b) => b.score - a.score);
    };
  }
  const chat = async (question) => {
    const candidates = lib.libraryCandidates(question, await files.search(lib.fileQuery(lib.searchQuery(question)), 20), 4);
    return candidates.length ? (await judge(candidates, question)).slice(0, 3) : [];
  };

  const right = (hits, [, file, words]) => hits.findIndex((h) => h.book === file && h.text.includes(words));
  const score = async (name, cases, find, within) => {
    const missed = [];
    for (const c of cases) {
      const hits = await find(c[0]);
      const at = right(hits, c);
      if (at < 0 || at >= within) missed.push([c, hits]);
    }
    console.log(`${name}: ${cases.length - missed.length}/${cases.length}`);
    if (show) for (const [c, hits] of missed) console.log(`  missed "${c[0]}" (${c[1]}); got ${hits.slice(0, 3).map((h) => `${h.book} ${h.title}`).join(', ') || 'nothing'}`);
    return missed.length;
  };
  let missed = await score('Library page, right passage first', ASKED, page, 1);
  missed += await score('Library page, in the first three', ASKED, page, 3);
  missed += await score('Library page, mistyped, in the first three', MISTYPED, page, 3);
  missed += await score(`In a chat${meaning ? ', judged by meaning' : ''}, right passage offered`, ASKED, chat, 3);
  const wrong = [];
  for (const q of UNRELATED) {
    const offered = await chat(q);
    if (offered.length) wrong.push([q, offered]);
  }
  console.log(`In a chat, unrelated questions left alone: ${UNRELATED.length - wrong.length}/${UNRELATED.length}`);
  if (show) for (const [q, offered] of wrong) console.log(`  offered for "${q}": ${offered.map((h) => `${h.book} ${h.title}: ${h.text.slice(0, 70)}`).join(' | ')}`);
  // A second set, written after the rules were settled and never used to adjust them.
  missed += await score('Later questions: Library page, in the first three', LATER, page, 3);
  missed += await score('Later questions: in a chat, right passage offered', LATER, chat, 3);
  let laterWrong = 0;
  for (const q of LATER_UNRELATED) {
    const offered = await chat(q);
    if (offered.length) {
      laterWrong++;
      if (show) console.log(`  offered for "${q}": ${offered.map((h) => `${h.book} ${h.title}`).join(' | ')}`);
    }
  }
  console.log(`Later questions: unrelated left alone: ${LATER_UNRELATED.length - laterWrong}/${LATER_UNRELATED.length}`);
  missed += laterWrong;
  times.sort((a, b) => a - b);
  console.log(`Time to search ${all.length} files: ${times[times.length >> 1].toFixed(0)} ms, slowest ${times[times.length - 1].toFixed(0)} ms`);
  process.exitCode = missed + wrong.length > (meaning ? 99 : MISSES_ALLOWED) ? 1 : 0;
} finally {
  python.stdin.end();
  await new Promise((done) => python.on('close', done));
  rmSync(root, { recursive: true, force: true });
}
