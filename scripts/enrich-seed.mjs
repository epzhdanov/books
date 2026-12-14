// Builds src/data/books.seed.json from the hand-curated data/curated.json.
// For every entry it finds the work in Open Library (same matching as src/lib/meta.ts)
// and takes the readers' rating, page count and cover from it.
// Usage: npm run enrich   (responses are cached in scripts/.cache)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const CACHE_DIR = new URL('./.cache/', import.meta.url);
const CURATED = new URL('../data/curated.json', import.meta.url);
const OUT = new URL('../src/data/books.seed.json', import.meta.url);
const IMPORT_TIME = Date.parse('2026-12-14T12:00:00Z');
const FIELDS = 'key,title,author_name,first_publish_year,cover_i,ratings_average,ratings_count,number_of_pages_median,edition_count';
const MIN_VOTES = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cachedJson(url) {
  await mkdir(CACHE_DIR, { recursive: true });
  const file = new URL(createHash('sha1').update(url).digest('hex') + '.json', CACHE_DIR);
  if (existsSync(file)) return JSON.parse(await readFile(file, 'utf8'));
  for (let attempt = 0; attempt < 6; attempt++) {
    await sleep(attempt ? 3000 : 300);
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = await res.json();
      await writeFile(file, JSON.stringify(data));
      return data;
    } catch {
      // dropped connection — try again
    }
  }
  throw new Error(`Open Library did not answer: ${url}`);
}

const norm = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const slug = (s) => norm(s).replace(/\s+/g, '-').slice(0, 60) || 'book';

/** Best work for one title + author query; an exact title beats a longer or translated one. */
async function search(title, author) {
  const query = new URLSearchParams({ title, author, fields: FIELDS, limit: '10' });
  const data = await cachedJson(`https://openlibrary.org/search.json?${query}`);
  const want = norm(title);
  let best = null;
  (data?.docs ?? []).forEach((doc, rank) => {
    if (!/OL\d+W/.test(doc.key ?? '')) return;
    const name = norm(doc.title);
    const exact = name === want;
    const subtitle = name.startsWith(want + ' ') || want.startsWith(name + ' ');
    const score = (exact ? 3 : subtitle ? 1 : 0) + 1.5 * Math.log10(1 + (doc.edition_count ?? 0)) - rank * 0.1;
    if (!best || score > best.score) best = { score, doc, exact };
  });
  return best;
}

const curated = JSON.parse(await readFile(CURATED, 'utf8'));
const books = [];
const report = [];

for (const [idx, e] of curated.entries()) {
  const authors = e.a ?? [];
  const english = e.ae ?? authors;
  const base = {
    status: e.s === 'read' ? 'read' : 'toread',
    myRating: e.r ?? null,
    recommendedBy: e.by ?? null,
    note: e.note ?? null,
    originalTitle: e.orig,
    englishTitle: e.en ?? (e.lang === 'en' ? e.orig : null),
    russianTitle: e.ru ?? (e.lang === 'ru' ? e.orig : null),
    originalLanguage: e.lang ?? null,
    year: e.y ?? null,
    kind: e.kind ?? 'fiction',
    genres: e.genres ?? [],
    authors,
    pages: null,
    olId: null,
    olRating: null,
    cover: null,
    description: e.d ?? null,
    addedAt: new Date(IMPORT_TIME - (curated.length - 1 - idx) * 60_000).toISOString(),
    readAt: null,
    source: 'import',
    sourceText: [e.src].flat().filter(Boolean),
    needsReview: Boolean(e.rev),
    reviewNote: e.rev ?? null,
    hidden: Boolean(e.hide),
  };
  const label = `${String(idx).padStart(3)} ${base.status.padEnd(6)}`;

  if (e.hide) {
    books.push({ id: slug(e.orig), ...base });
    report.push(`${label} ${e.orig} — HIDDEN`);
    continue;
  }

  const queries = new Map();
  for (const [title, author] of [[e.orig, authors[0]], [e.en, english[0]], [e.orig, english[0]], [e.q, english[0]]]) {
    if (title && author) queries.set(`${title}|${author}`, [title, author]);
  }
  const found = [];
  for (const [title, author] of queries.values()) {
    const hit = await search(title, author);
    if (hit) found.push(hit);
  }
  const match = found.sort((a, b) => Number(b.exact) - Number(a.exact) || (b.doc.edition_count ?? 0) - (a.doc.edition_count ?? 0))[0]?.doc;

  if (!match) {
    books.push({
      id: `${slug(e.orig)}-${e.y ?? 'x'}`,
      ...base,
      needsReview: true,
      reviewNote: base.reviewNote ?? 'Not found in Open Library — check the details.',
    });
    report.push(`${label} !! NO MATCH: ${e.orig} (${e.y ?? '?'})`);
    continue;
  }

  const olId = match.key.match(/OL\d+W/)[0];
  const rated = match.ratings_average && (match.ratings_count ?? 0) >= MIN_VOTES;
  const book = {
    id: olId,
    ...base,
    year: e.y ?? match.first_publish_year ?? null,
    pages: match.number_of_pages_median ?? null,
    olId,
    olRating: rated ? Math.round(match.ratings_average * 10) / 10 : null,
    cover: match.cover_i ? `https://covers.openlibrary.org/b/id/${match.cover_i}-M.jpg` : null,
  };
  books.push(book);
  report.push(
    `${label} ${e.orig} => ${olId} “${match.title}” ${(match.author_name ?? []).slice(0, 2).join(', ')} | ${match.edition_count} ed.` +
      ` | OL ${book.olRating ?? '-'} | ${book.pages ?? '-'} p.${book.cover ? '' : ' | NO COVER'}`,
  );
}

const ids = new Map();
for (const b of books) {
  if (ids.has(b.id)) report.push(`!! DUPLICATE id ${b.id}: ${ids.get(b.id)} / ${b.originalTitle}`);
  ids.set(b.id, b.originalTitle);
}

await writeFile(OUT, JSON.stringify(books, null, 1) + '\n');
console.log(report.join('\n'));
console.log(`\n${books.length} books written (${books.filter((b) => b.status === 'read').length} read, ${books.filter((b) => b.status === 'toread' && !b.hidden).length} to read, ${books.filter((b) => b.hidden).length} hidden)`);
