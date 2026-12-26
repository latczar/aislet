// Checks for pinned books, bookmarks and "Carry on reading" (src/bookmarks.ts). Made-up files only, no model.
//   node scripts/eval/bookmarks.mjs
import './hooks.mjs';

const b = await import('../../src/bookmarks.ts');
let failed = 0;
let passed = 0;
function is(name, got, expected) {
  if (JSON.stringify(got) === JSON.stringify(expected)) passed++;
  else {
    failed++;
    console.log(`FAIL ${name}: got ${JSON.stringify(got)}, not ${JSON.stringify(expected)}`);
  }
}
const book = (path, more = {}) => ({ path, title: path, description: '', articles: 9, size: 1, searchable: true, format: 'epub', ...more });
const mark = (rank, more = {}) => ({ rank, into: 0, of: 100, title: `Part ${rank}`, text: `Words at ${rank}`, ...more });

// Pins
is('a pin goes on top', b.withPin(['a'], 'b', true), ['b', 'a']);
is('pinning twice keeps one', b.withPin(['b', 'a'], 'a', true), ['b', 'a']);
is('unpinning takes only that one', b.withPin(['b', 'a'], 'b', false), ['a']);
const same = ['a'];
is('unpinning one that is not pinned changes nothing', b.withPin(same, 'z', false) === same, true);
is('pinned files show in pin order', b.pinnedBooks(['c', 'a'], [book('a'), book('b'), book('c')]).map((x) => x.path), ['c', 'a']);
is('a pinned file that has gone is not shown', b.pinnedBooks(['gone', 'a'], [book('a')]).map((x) => x.path), ['a']);
is('damaged pins are ignored', b.cleanPins(['a', 3, null, 'a', 'b']), ['a', 'b']);
is('pins that are not a list are ignored', b.cleanPins({ a: 1 }), []);

// Bookmarks
let all = b.withBookmark({}, 'a', mark(40));
all = b.withBookmark(all, 'a', mark(5));
all = b.withBookmark(all, 'other', mark(7));
is('bookmarks are in reading order', all.a.map((m) => m.rank), [5, 40]);
is('marking the same place twice keeps one', b.withBookmark(all, 'a', mark(5, { text: 'New' })).a.map((m) => m.text), ['New', 'Words at 40']);
is('removing one leaves the rest', b.withoutBookmark(all, 'a', 5).a.map((m) => m.rank), [40]);
is('a file with none left is not kept', Object.keys(b.withoutBookmark(b.withoutBookmark(all, 'a', 5), 'a', 40)), ['other']);
is('removing one that is not there changes nothing', b.withoutBookmark(all, 'a', 6) === all, true);
is('other files are left alone', b.withoutBookmark(all, 'a', 5).other, all.other);
is('the bookmark on screen is found', b.bookmarkOnScreen(all.a, 38, 41)?.rank, 40);
is('one at the edge of the screen counts', b.bookmarkOnScreen(all.a, 5, 8)?.rank, 5);
is('one off the screen does not', b.bookmarkOnScreen(all.a, 6, 39), undefined);
is('damaged bookmarks are ignored', b.cleanBookmarks({ a: [mark(1), mark(2, { into: 7 }), { rank: -1 }, 'x', null], b: 'no', c: [{}] }), { a: [mark(1)] });
is('bookmarks that are not a record are ignored', b.cleanBookmarks([1, 2]), {});

// The words a bookmark is known by: from where you were, not the top of a passage that may be off the screen
const passage = 'The kettle is by the stove. Fill it from the tank. Light the ring and wait.\nThen rinse the pot.';
is('from the top', b.wordsFrom(passage, 0), passage);
is('from the next sentence', b.wordsFrom(passage, 0.1), 'Fill it from the tank. Light the ring and wait.\nThen rinse the pot.');
is('from the next line', b.wordsFrom(passage, 0.7), 'Then rinse the pot.');
is('from the next word when no sentence starts after it', b.wordsFrom(passage, 0.85), 'rinse the pot.');
is('at the very end, the whole passage', b.wordsFrom(passage, 1), passage);
is('one long run of letters', b.wordsFrom('abcdefghij', 0.5), 'abcdefghij');

// How far, and what to carry on with
is('nothing read yet', b.percentRead(0, 3, 100), 0);
is('part way', b.percentRead(50, 53, 101), 50);
is('never 100 until the end has been on screen', b.percentRead(99, 99, 101), 99);
is('the end', b.percentRead(97, 100, 101), 100);
is('an empty file', b.percentRead(0, 0, 0), 0);
is('a place with no percentage still counts', b.percentAt({ a: [50, 101] }, 'a'), 50);
is('a file not started', b.percentAt({}, 'a'), null);
const places = { a: [10, 100, 10], b: [50, 100, 50], c: [99, 100, 100] };
const three = [book('a'), book('b'), book('c')];
is('the last one not finished', [b.carryOn(places, three)?.book.path, b.carryOn(places, three)?.percent], ['b', 50]);
is('one no longer in the library is passed over', b.carryOn(places, [book('a'), book('c')])?.book.path, 'a');
is('one that cannot be read is passed over', b.carryOn(places, [book('a'), book('b', { problem: 'Locked' })])?.book.path, 'a');
is('one being read again is passed over', b.carryOn(places, [book('a'), book('b', { pending: true })])?.book.path, 'a');
is('one only opened, at 0%, is passed over', b.carryOn({ a: [0, 100, 0] }, three), null);
is('nothing read', b.carryOn({}, three), null);

// "Ask about this page": what's on screen, as the passages the question is answered from (pageHits in src/library.ts).
const { pageHits } = await import('../../src/library.ts');
const check = (name, ok, detail = '') => is(detail ? `${name} (${detail})` : name, !!ok, true);
const file = { title: 'Kettle manual', path: '/made-up/Kettle manual.md' };
const on = (rank, title, text) => ({ book: file.path, bookTitle: file.title, path: `#${rank}`, title, rank, text });
let page = pageHits(file, [on(4, 'Descaling', 'Use vinegar.'), on(5, 'Descaling', 'Rinse twice.'), on(6, 'Safety', 'Let it cool.')]);
check('a page: neighbours in one part are joined', page.length === 2 && page[0].text === 'Use vinegar.\n\nRinse twice.' && page[1].text === 'Let it cool.', JSON.stringify(page));
check('a page: each part opens the reader at its first passage', page[0].at === 4 && page[1].at === 6 && page.every((h) => h.file === file.path && h.book === 'Kettle manual'));
page = pageHits(file, [on(0, 'kettle manual ', 'Welcome.'), on(1, 'A', 'a'), on(2, 'B', 'b'), on(3, 'C', 'c'), on(4, 'D', 'd')]);
check("a page: the file's name isn't given twice", page[0].title === '');
check('a page: three parts at most, the first ones', page.length === 3 && page.map((h) => h.title).join() === ',A,B', page.map((h) => h.title).join());
page = pageHits(file, [on(0, 'Long', 'x'.repeat(3000)), on(1, 'Long', 'y'.repeat(3000)), on(2, 'After', 'z')]);
check('a page: a long one is cut so the AI has room to answer', page.length === 1 && page[0].text.length <= 3602 && page[0].text.endsWith('y'), String(page[0]?.text.length));
check('a page: nothing on screen gives nothing', pageHits(file, []).length === 0 && pageHits(file, [on(0, 'A', '   ')]).length === 0);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
