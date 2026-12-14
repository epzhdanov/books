import type { Book, BookKind } from '../types';

/** Lowercase, strip accents, treat ё as е, collapse punctuation to spaces. */
export function norm(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Russian and English books show their original title only; books in any other
 * language show the original title plus the English one.
 */
export function titles(f: Book): { main: string; sub: string | null } {
  const lang = f.originalLanguage;
  const en = f.englishTitle && norm(f.englishTitle) !== norm(f.originalTitle) ? f.englishTitle : null;
  if (lang === 'ru' || lang === 'en') return { main: f.originalTitle, sub: null };
  return { main: f.originalTitle, sub: en };
}

/** Every other title the book is known by, for the details view. */
export function akaTitles(f: Book): string[] {
  const { main, sub } = titles(f);
  const shown = new Set([norm(main), norm(sub)]);
  const out: string[] = [];
  for (const t of [f.englishTitle, f.russianTitle]) {
    if (t && !shown.has(norm(t))) {
      shown.add(norm(t));
      out.push(t);
    }
  }
  return out;
}

const searchCache = new WeakMap<Book, string>();

function searchText(f: Book): string {
  let s = searchCache.get(f);
  if (s === undefined) {
    s = norm(
      [
        f.originalTitle,
        f.englishTitle,
        f.russianTitle,
        ...f.sourceText,
        ...f.authors,
        f.recommendedBy,
        f.year,
      ].join(' '),
    );
    searchCache.set(f, s);
  }
  return s;
}

/** True when every word of the query appears in one of the book's titles, notes or credits. */
export function matches(f: Book, query: string): boolean {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = searchText(f);
  return words.every((w) => hay.includes(w));
}

const KIND_LABEL: Record<BookKind, string | null> = {
  fiction: null,
  nonfiction: 'Non-fiction',
  poetry: 'Poetry',
  play: 'Play',
  comics: 'Comics',
};

export function kindLabel(kind: BookKind): string | null {
  return KIND_LABEL[kind] ?? null;
}

export function yearLabel(f: Book): string {
  return f.year ? String(f.year) : '';
}

export function slugify(s: string): string {
  return norm(s).replace(/\s+/g, '-').slice(0, 60) || 'book';
}

export function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
