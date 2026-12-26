// Matching words the way people mean them, for searches with no AI in them: "boil an egg" finds "Boiled eggs",
// "creme brulee" finds "Crème brûlée" and "wifi" finds "Wi-Fi". Plain English rules, worked out here once: the phone's
// and the laptop's readers are given every form to look for (see `fileQuery`), so they can't disagree.
// Checks: node scripts/eval/words.mjs (each rule) and node scripts/eval/search.mjs (how well questions find passages).

/** Lower case, without accents. */
export function fold(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]+/g, '');
}

/** The words of a text as the files' index has them: "Wi-Fi" is two. */
export function wordsOf(text: string): string[] {
  return fold(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Words that only look like a plural or an -ing or -ed form. */
const AS_IS = new Set(`news evening during morning nothing something anything everything thing king ring wing string spring ceiling
  species series always perhaps lens gas bus plus yes this his does was has bed red need feed seed speed hundred indeed`.split(/\s+/));

/** Different words for one thing, and forms no rule gives. Each line is one group. */
const SAME = `wifi|wi fi
email|e mail
tv|tvs|telly|television|televisions
fridge|fridges|refrigerator
phone|phones|telephone|telephones
bike|bikes|bicycle|bicycles
photo|photos|photograph|photographs
child|children
person|people
man|men
woman|women
foot|feet
tooth|teeth
mouse|mice
buy|buys|buying|bought
pay|pays|paying|paid
feed|feeds|feeding|fed
build|builds|building|built
send|sends|sending|sent
keep|keeps|keeping|kept
freeze|freezes|freezing|froze|frozen
break|breaks|breaking|broke|broken
grow|grows|growing|grew|grown
write|writes|writing|wrote|written
drive|drives|driving|drove|driven
leave|leaves|leaving|left
sleep|sleeps|sleeping|slept`.split('\n').map((line) => line.split('|'));
const SAME_AS = new Map(SAME.flatMap((group) => group.map((w) => [w, group] as const)));

const SIBILANT = /(?:s|x|z|ch|sh|o)$/;
const SHORT = /^[^aeiou]*[aeiou][^aeiouwxy]$/; // one short syllable: "skip" doubles its last letter ("skipping")

/** The words this one may be a form of: "descaling" → "descale", "tomatoes" → "tomato", "skipped" → "skip". */
function bases(word: string): string[] {
  if (word.length < 4 || AS_IS.has(word) || /\d/.test(word)) return [word];
  const out: string[] = [];
  const cut = (n: number) => word.slice(0, -n);
  const unended = (stem: string) => { // without -ing or -ed
    if (!/[aeiouy]/.test(stem)) return;
    if (/([^aeiou])\1$/.test(stem)) out.push(stem.slice(0, -1), stem);
    else if (SHORT.test(stem)) out.push(`${stem}e`); // "baking" is "bake", never "bak"
    else out.push(stem, `${stem}e`);
  };
  if (/[^aeiou]ies$/.test(word)) out.push(`${cut(3)}y`);
  else if (/ves$/.test(word)) out.push(`${cut(3)}f`, `${cut(3)}fe`, cut(1));
  else if (/(?:s|x|z|ch|sh|o)es$/.test(word)) out.push(cut(2), cut(1));
  else if (/[^sui]s$/.test(word)) out.push(cut(1));
  else if (/[^aeiou]ied$/.test(word)) out.push(`${cut(3)}y`);
  else if (/ing$/.test(word) && word.length > 5) unended(cut(3));
  else if (/ed$/.test(word) && word.length > 4) unended(cut(2));
  if (/ations?$/.test(word) && word.length > 7) { // "vaccination" → "vaccinate", "installation" → "install"
    const stem = word.replace(/ations?$/, '');
    out.push(`${stem}ate`, stem, `${stem}e`);
  }
  return out.length ? out : [word];
}

/** A plain word's own forms: "skip" → "skips", "skipping", "skipped". */
function formsOf(base: string): string[] {
  if (base.length < 2 || /\d/.test(base)) return [base];
  const out = [base];
  const y = /[^aeiou]y$/.test(base);
  if (y) out.push(`${base.slice(0, -1)}ies`, `${base.slice(0, -1)}ied`);
  else if (SIBILANT.test(base)) out.push(`${base}es`, `${base}s`);
  else out.push(`${base}s`);
  if (/(?:[^f]f|fe)$/.test(base)) out.push(`${base.replace(/fe?$/, '')}ves`);
  if (base.length < 3) return out;
  if (/e$/.test(base)) out.push(`${base}d`, `${base.slice(0, -1)}ing`);
  else {
    if (!y) out.push(`${base}ed`);
    out.push(`${base}ing`);
    if (SHORT.test(base) || /[aeiou]l$/.test(base)) out.push(`${base}${base[base.length - 1]}ed`, `${base}${base[base.length - 1]}ing`);
  }
  if (/[^aeiou]ate$|[aeiou][^aeiou]+ate$/.test(base)) out.push(`${base.slice(0, -1)}ion`, `${base.slice(0, -1)}ions`);
  return out;
}

const known = new Map<string, string[]>();

/** A word and the other forms it may be written in, itself first. Some won't be real words, which find nothing. */
export function wordForms(word: string): string[] {
  const parts = wordsOf(word);
  const plain = parts.join(' ');
  const had = known.get(plain);
  if (had) return had;
  let forms: string[];
  if (parts.length > 1) forms = [plain, parts.join('')]; // "wi-fi" → "wi fi", "wifi"
  else {
    // What it may be a form of comes first; then its own forms, in case it only looks like one ("nosebleed" isn't a past).
    forms = [plain, ...bases(plain).flatMap(formsOf), ...formsOf(plain)];
  }
  for (const w of [...forms]) forms.push(...(SAME_AS.get(w) ?? []));
  forms = [...new Set(forms.filter(Boolean))].slice(0, 30);
  if (known.size > 500) known.clear();
  known.set(plain, forms);
  return forms;
}

/** Words in nearly every question and file: they say little about which passage answers, so they count for less. */
const GENERAL = new Set(`best better good great bad new old right wrong big small long short high low full whole main next last first second
  time times day days today tomorrow yesterday week month year now soon still again always never ever rid
  way ways thing things lot bit kind type name number place part side end life home house work job idea ideas problem reason example
  get getting got go going gone make making made take taking put keep keeps keeping use using used stop start change find found look
  looking work works working fix fixing do doing done know think mean means say said see try want need run back out over up down off
  too very more most less much many some every each other another just only really happen happens people someone person`.split(/\s+/));
const LITTLE = 0.3;

/** A question's words, ready to compare with passages. */
export interface Asked {
  words: string[];
  weights: number[];
  single: Map<string, number>; // each one-word form → which word of the question it's a form of
  phrases: [string, number][]; // forms of two words ("wi fi")
}

export function asked(words: string[]): Asked {
  const list = [...new Set(words.map((w) => wordsOf(w).join(' ')).filter(Boolean))];
  const out: Asked = { words: list, weights: list.map((w) => (GENERAL.has(w) ? LITTLE : 1)), single: new Map(), phrases: [] };
  list.forEach((w, i) => {
    for (const form of wordForms(w)) {
      if (form.includes(' ')) out.phrases.push([form, i]);
      else if (!out.single.has(form)) out.single.set(form, i);
    }
  });
  return out;
}

export interface Match {
  share: number;    // of the question's words, in any form, how much is there: 0 to 1
  telling: boolean; // at least one of them says something ("kettle"), not only "time" or "best"
  pairs: number;    // words that are next to each other in the question and in the text ("front tyre")
}

/** How much of a question a text holds. */
export function matchOf(q: Asked, text: string): Match {
  const there = new Set<number>();
  const pairs = new Set<number>();
  const words = wordsOf(text);
  let before = -1;
  for (const w of words) {
    const i = q.single.get(w) ?? -1;
    if (i >= 0) {
      there.add(i);
      if (before >= 0 && i === before + 1) pairs.add(i);
    }
    before = i;
  }
  if (q.phrases.some(([, i]) => !there.has(i))) {
    const line = ` ${words.join(' ')} `;
    for (const [phrase, i] of q.phrases) if (line.includes(` ${phrase} `)) there.add(i);
  }
  const all = q.weights.reduce((sum, w) => sum + w, 0);
  const held = [...there].reduce((sum, i) => sum + q.weights[i], 0);
  return { share: all ? held / all : 0, telling: [...there].some((i) => q.weights[i] === 1), pairs: pairs.size };
}
