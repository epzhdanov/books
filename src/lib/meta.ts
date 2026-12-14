// Book metadata from open, CORS-enabled sources:
//  - Open Library: work id, readers' rating, page count, cover
//  - Wikipedia: cover fallback for books Open Library has no image for
import { norm } from './text';

const OPEN_LIBRARY = 'https://openlibrary.org';
const FIELDS = 'key,title,author_name,first_publish_year,cover_i,ratings_average,ratings_count,number_of_pages_median,edition_count';
/** Below this many votes an average says nothing. */
const MIN_VOTES = 5;

export interface Meta {
  olId: string;
  title: string;
  authors: string[];
  year: number | null;
  /** Readers' rating, 1–5. */
  rating: number | null;
  pages: number | null;
  cover: string | null;
  /** How many editions Open Library files under this work: the real one has many, stray duplicates one or two. */
  editions: number;
  /** The work's own title is the one searched for, not a longer or translated one. */
  exact: boolean;
}

interface OlDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  cover_i?: number;
  ratings_average?: number;
  ratings_count?: number;
  number_of_pages_median?: number;
  edition_count?: number;
}

/** Null on a 404 or when the request fails twice; one retry covers a dropped connection. */
async function getJson<T>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url);
      return res.ok ? ((await res.json()) as T) : null;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
  }
  return null;
}

const workId = (key?: string) => key?.match(/OL\d+W/)?.[0] ?? null;

function toMeta(d: OlDoc, exact = true): Meta {
  const rated = d.ratings_average && (d.ratings_count ?? 0) >= MIN_VOTES;
  return {
    olId: workId(d.key) as string,
    title: d.title ?? '',
    authors: d.author_name ?? [],
    year: d.first_publish_year ?? null,
    rating: rated ? Math.round(d.ratings_average! * 10) / 10 : null,
    pages: d.number_of_pages_median ?? null,
    cover: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : null,
    editions: d.edition_count ?? 0,
    exact,
  };
}

async function search(params: Record<string, string>): Promise<OlDoc[]> {
  const query = new URLSearchParams({ ...params, fields: FIELDS, limit: '10' });
  const data = await getJson<{ docs?: OlDoc[] }>(`${OPEN_LIBRARY}/search.json?${query}`);
  return (data?.docs ?? []).filter((d) => workId(d.key));
}

export async function metaById(olId: string): Promise<Meta | null> {
  const docs = await search({ q: `key:/works/${olId}` });
  return docs[0] ? toMeta(docs[0]) : null;
}

/** Latin-script name parts cut to four letters, so Mikhail/Michail Bulgakov/Boulgakov compare close. */
const nameParts = (name: string) =>
  norm(name)
    .split(' ')
    .filter((p) => /^[a-z]{3,}$/.test(p))
    .map((p) => p.slice(0, 4));

/**
 * False when both sides name authors in Latin script and none of them match: a book with
 * the same title by someone else. A surname may sit anywhere in the other name.
 */
export function sameAuthors(a: string[], b: string[]): boolean {
  const x = a.map(nameParts).filter((p) => p.length);
  const y = b.map(nameParts).filter((p) => p.length);
  if (!x.length || !y.length) return true;
  return x.some((p) => y.some((q) => q.includes(p[p.length - 1]) || p.includes(q[q.length - 1])));
}

/**
 * Searches Open Library by title (and author, when given) and picks the best match.
 * Without an author only an exact title counts, and its author is checked against `expect`.
 */
export async function searchMeta(title: string, author: string | null, expect: string[] = []): Promise<Meta | null> {
  const want = norm(title);
  if (!want) return null;
  const docs = await search(author ? { title, author } : { title });
  let best: { score: number; doc: OlDoc; exact: boolean } | null = null;
  docs.forEach((doc, rank) => {
    const name = norm(doc.title);
    const exact = name === want;
    const subtitle = name.startsWith(want + ' ') || want.startsWith(name + ' ');
    if (!author) {
      if (!exact || !sameAuthors(expect, doc.author_name ?? [])) return;
    }
    // With an author, a work under another title is the same book in its original language
    // (One Hundred Years of Solitude → Cien años de soledad). The edition count tells the real
    // work from stray duplicates and from companions such as "Dune Messiah" or study guides.
    const score = (exact ? 3 : subtitle ? 1 : 0) + 1.5 * Math.log10(1 + (doc.edition_count ?? 0)) - rank * 0.1;
    if (!best || score > best.score) best = { score, doc, exact };
  });
  const found = best as { doc: OlDoc; exact: boolean } | null;
  return found ? toMeta(found.doc, found.exact) : null;
}

/** Wikipedia's lead image is the first-edition cover for most book articles. */
export async function wikipediaCover(title: string, lang = 'en'): Promise<string | null> {
  for (const page of [`${title} (novel)`, `${title} (book)`, title]) {
    const data = await getJson<{ type?: string; description?: string; thumbnail?: { source: string } }>(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(page.replace(/ /g, '_'))}`,
    );
    const aboutBook = /novel|book|memoir|poem|play\b|story|stories|essay|non-fiction|manga|роман|книга|повесть|рассказ|поэма|пьеса/i.test(
      data?.description ?? '',
    );
    if (data?.thumbnail?.source && data.type !== 'disambiguation' && aboutBook) return data.thumbnail.source;
  }
  return null;
}
