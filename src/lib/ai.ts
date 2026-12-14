// AI enrichment through OpenRouter, called straight from the owner's browser.
// The key lives in Firestore under private/settings, readable only by the owner.
// Flow: the model identifies book(s) from text and/or a screenshot (with web
// search for new or obscure titles) → Open Library confirms the work and supplies
// the readers' rating, page count and cover. "Wrong book?" asks the same model for
// up to five alternatives to a bad match.
import { metaById, searchMeta, wikipediaCover, type Meta } from './meta';
import { norm, slugify } from './text';
import type { AiSettings, Book, BookKind, BookStatus } from '../types';

const OPENROUTER = 'https://openrouter.ai/api/v1';

const KINDS = ['fiction', 'nonfiction', 'poetry', 'play', 'comics'] as const;

export interface AiBook {
  original_title: string;
  english_title: string;
  russian_title: string;
  original_language: string;
  year: number;
  kind: BookKind;
  authors: string[];
  authors_english: string[];
  genres: string[];
  description: string;
  recommended_by: string;
  note: string;
  confidence: number;
}

const GENRES =
  'Literary Fiction, Classics, Sci-Fi, Fantasy, Mystery, Thriller, Horror, Romance, Historical Fiction, Short Stories, Humor, Children, Young Adult, Poetry, Drama, Comics, Biography, Memoir, History, Philosophy, Psychology, Science, Technology, Business, Economics, Politics, Society, Self-Help, Health, Travel, Art, Religion, Essays, True Crime';

const RULES = `Rules:
- original_title: the title in the book's original language AND script (Мастер и Маргарита, ノルウェイの森, Cien años de soledad, L'Étranger). No subtitle unless the book is known by it.
- english_title: the title of the published English translation, or of the original if it was written in English. russian_title: the title of the published Russian translation if one exists, else "".
- original_language: ISO 639-1 code of the language the book was written in (ru, en, fr, de, it, es, ja, zh…).
- year: year of first publication in the original language.
- kind: fiction | nonfiction | poetry | play | comics.
- authors: for a book written in Russian, the names in Russian (Михаил Булгаков); otherwise the form usual in English (Haruki Murakami, Gabriel García Márquez). Authors only, no translators or editors.
- authors_english: the same authors in Latin script, as English-language catalogues spell them (Mikhail Bulgakov).
- genres: 1–3 from this list only: ${GENRES}.
- description: 1–2 spoiler-free sentences in English, max 220 characters, saying what the book is about.
- recommended_by: who recommended it if the input says so (e.g. "от Маши", "(seb cao)", "мама", "Anya from coliving"); keep their name as written but capitalized. Otherwise "".
- note: other useful remarks from the input (which translation, "audiobook", "for work") in the input's language. Otherwise "".
- confidence: 0–1, how sure you are this is the book the person meant.`;

const IDENTIFY_PROMPT = `You identify books for a personal reading list.
The input is free text (often Russian, sometimes misspelled, nicknames or half-remembered titles, sometimes only an author), a pasted message, a link, and/or a screenshot or photo (cover, bookshelf, bookstore page, e-reader, chat, social post).
Find every book it refers to and return JSON matching the schema.

${RULES}
If the input is a link or a picture of a single book, return that one book. A series named as a whole counts as its first book. Skip anything that is not a book (films, podcasts, articles). Return {"books": []} if nothing matches.`;

const OPTIONS_PROMPT = `You help find the right book for an entry in a personal reading list that was identified wrongly or not at all.
The input says how the person wrote the book down (often a Russian translation title, a nickname or a half-remembered title), their hint, and the match they rejected.
Return up to 5 different books they might mean, most likely first, as JSON matching the schema. Never return the rejected match.
Translated titles often differ from the original (Над пропастью во ржи = The Catcher in the Rye), so consider Russian titles as well as original ones, books of the same name by other authors, and other books by the same author. A detail in the hint (author, country, language, year, plot) outweighs a closer title match. Use web search to check each candidate.

${RULES}`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['books'],
  properties: {
    books: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'original_title', 'english_title', 'russian_title', 'original_language', 'year', 'kind',
          'authors', 'authors_english', 'genres', 'description', 'recommended_by', 'note', 'confidence',
        ],
        properties: {
          original_title: { type: 'string' },
          english_title: { type: 'string' },
          russian_title: { type: 'string' },
          original_language: { type: 'string' },
          year: { type: 'integer' },
          kind: { type: 'string', enum: KINDS },
          authors: { type: 'array', items: { type: 'string' } },
          authors_english: { type: 'array', items: { type: 'string' } },
          genres: { type: 'array', items: { type: 'string' } },
          description: { type: 'string' },
          recommended_by: { type: 'string' },
          note: { type: 'string' },
          confidence: { type: 'number' },
        },
      },
    },
  },
};

export class AiError extends Error {}

function explain(status: number, body: string): string {
  if (status === 401) return 'OpenRouter rejected the API key. Check it in Settings.';
  if (status === 402) return 'Your OpenRouter balance is empty. Add credits at openrouter.ai/settings/credits.';
  if (status === 429) return 'OpenRouter rate limit hit. Wait a moment and try again.';
  try {
    const msg = JSON.parse(body)?.error?.message;
    if (msg) return `OpenRouter: ${msg}`;
  } catch {
    // not JSON
  }
  return `OpenRouter error ${status}.`;
}

function parseJson(content: string): { books?: AiBook[] } {
  try {
    return JSON.parse(content);
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (match) return JSON.parse(match[0]);
    throw new AiError('The model did not return valid JSON. Try again or switch models in Settings.');
  }
}

/** Dev-only stand-in for the model (see DEV_OWNER): one "Title / Author" per line, resolved via Open Library. */
function mockBooks(text: string): AiBook[] {
  return text
    .split('\n')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => {
      const [title, author = ''] = t.split('/').map((x) => x.trim());
      const authors = author ? [author] : [];
      return {
        original_title: title, english_title: title, russian_title: '', original_language: 'en', year: 0, kind: 'fiction' as const,
        authors, authors_english: authors, genres: [], description: `(mock description for ${title})`,
        recommended_by: '', note: '', confidence: 0.9,
      };
    });
}

export async function identifyBooks(
  input: { text: string; image: string | null },
  settings: AiSettings,
  signal?: AbortSignal,
): Promise<AiBook[]> {
  if (!settings.openrouterKey) throw new AiError('Add your OpenRouter API key in Settings first.');
  if (import.meta.env.DEV && settings.openrouterKey === 'mock') return mockBooks(input.text);
  const content: unknown[] = [{ type: 'text', text: input.text.trim() || 'Identify the book(s) in this picture.' }];
  if (input.image) content.push({ type: 'image_url', image_url: { url: input.image } });
  return ask(IDENTIFY_PROMPT, content, settings, signal);
}

/** One line for the prompt: «Мастер и Маргарита» (The Master and Margarita), 1967, by Михаил Булгаков */
function describe(f: Book): string {
  const title = f.englishTitle && norm(f.englishTitle) !== norm(f.originalTitle) ? ` (${f.englishTitle})` : '';
  return [`«${f.originalTitle}»${title}`, f.year, f.authors.length ? `by ${f.authors.join(', ')}` : '']
    .filter(Boolean)
    .join(', ');
}

/**
 * "Wrong book?": up to five books the person may have meant instead of the current match.
 * `shown` are earlier suggestions they passed over.
 */
export async function suggestBooks(
  book: Book,
  input: { text: string; hint: string; shown: Book[] },
  settings: AiSettings,
  signal?: AbortSignal,
): Promise<AiBook[]> {
  if (!settings.openrouterKey) throw new AiError('Add your OpenRouter API key in Settings first.');
  if (import.meta.env.DEV && settings.openrouterKey === 'mock') return mockBooks(input.hint || input.text);
  const lines = [`Written down as: ${input.text.trim() || book.originalTitle}`];
  if (input.hint.trim()) lines.push(`Hint: ${input.hint.trim()}`);
  // Without an Open Library match the current details may be right and only unconfirmed, so they are not ruled out.
  if (book.olId) lines.push(`Rejected match: ${describe(book)}`);
  else if (!book.hidden) lines.push(`Current details, not confirmed in Open Library: ${describe(book)}`);
  if (book.reviewNote) lines.push(`Earlier note: ${book.reviewNote}`);
  if (input.shown.length) {
    lines.push(
      'Suggested before and not picked (prefer other books unless the hint clearly means one of these):',
      ...input.shown.map((f) => `- ${describe(f)}`),
    );
  }
  return ask(OPTIONS_PROMPT, [{ type: 'text', text: lines.join('\n') }], settings, signal);
}

async function ask(system: string, content: unknown[], settings: AiSettings, signal?: AbortSignal): Promise<AiBook[]> {
  const res = await fetch(`${OPENROUTER}/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      Authorization: `Bearer ${settings.openrouterKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': location.origin,
      'X-Title': 'books.ezhdanov.com',
    },
    body: JSON.stringify({
      model: settings.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
      plugins: settings.webSearch ? [{ id: 'web', max_results: 5 }] : undefined,
      response_format: { type: 'json_schema', json_schema: { name: 'books', strict: true, schema: SCHEMA } },
      max_tokens: 4000,
    }),
  });
  const body = await res.text();
  if (!res.ok) throw new AiError(explain(res.status, body));
  const content0 = JSON.parse(body)?.choices?.[0]?.message?.content;
  if (typeof content0 !== 'string') throw new AiError('Empty answer from the model. Try again.');
  return (parseJson(content0).books ?? []).filter((f) => f?.original_title);
}

/** Checks the key without spending anything. Returns a short status line. */
export async function checkKey(key: string): Promise<string> {
  const res = await fetch(`${OPENROUTER}/key`, { headers: { Authorization: `Bearer ${key}` } });
  const body = await res.text();
  if (!res.ok) throw new AiError(explain(res.status, body));
  const data = JSON.parse(body)?.data ?? {};
  const used = typeof data.usage === 'number' ? `$${data.usage.toFixed(2)} used` : 'key works';
  const limit = typeof data.limit === 'number' ? ` of $${data.limit.toFixed(2)} limit` : '';
  return `Key works — ${used}${limit}.`;
}

/**
 * Finds the AI's pick in Open Library. A translated book is usually filed under its original
 * title, with the English title on a few stray duplicates, so both are searched; an exact
 * title beats a longer one (a single volume, a study guide), then the work with more editions wins.
 */
export async function findMeta(ai: AiBook): Promise<Meta | null> {
  const english = ai.authors_english[0] || null;
  const shown = ai.authors[0] || english;
  const sameTitle = norm(ai.english_title) === norm(ai.original_title);
  const found = await Promise.all([
    shown ? searchMeta(ai.original_title, shown) : null,
    english && !sameTitle ? searchMeta(ai.english_title, english) : null,
    english && english !== shown ? searchMeta(ai.original_title, english) : null,
  ]);
  const best = found.filter((m): m is Meta => Boolean(m)).sort((a, b) => Number(b.exact) - Number(a.exact) || b.editions - a.editions)[0];
  if (best) return best;
  // The author's name is spelled differently there, or unknown: an exact title is enough.
  for (const title of sameTitle ? [ai.original_title] : [ai.original_title, ai.english_title]) {
    const meta = await searchMeta(title, null, ai.authors_english);
    if (meta) return meta;
  }
  return null;
}

export interface Draft {
  book: Book;
  confidence: number;
  matched: boolean;
}

/** Builds a book record from the AI answer plus Open Library data. */
export async function buildDraft(
  ai: AiBook,
  opts: { status: BookStatus; rating: number | null; recommendedBy: string; sourceText: string },
): Promise<Draft> {
  const meta = await findMeta(ai);
  const cover = meta?.cover ?? (await wikipediaCover(ai.english_title || ai.original_title));
  const now = new Date().toISOString();
  const read = opts.status === 'read';
  const book: Book = {
    id: meta?.olId ?? `${slugify(ai.original_title)}-${ai.year || 'x'}`,
    status: opts.status,
    myRating: read ? opts.rating : null,
    recommendedBy: opts.recommendedBy.trim() || ai.recommended_by.trim() || null,
    note: ai.note.trim() || null,
    originalTitle: ai.original_title.trim(),
    englishTitle: ai.english_title.trim() || null,
    russianTitle: ai.russian_title.trim() || (ai.original_language === 'ru' ? ai.original_title.trim() : null),
    originalLanguage: ai.original_language || null,
    year: ai.year || meta?.year || null,
    kind: KINDS.includes(ai.kind) ? ai.kind : 'fiction',
    genres: ai.genres,
    authors: ai.authors.length ? ai.authors : (meta?.authors.slice(0, 3) ?? []),
    pages: meta?.pages ?? null,
    olId: meta?.olId ?? null,
    olRating: meta?.rating ?? null,
    cover,
    description: ai.description.trim() || null,
    addedAt: now,
    readAt: read ? now : null,
    source: 'ai',
    sourceText: opts.sourceText.trim() ? [opts.sourceText.trim().slice(0, 300)] : [],
    needsReview: !meta,
    reviewNote: meta ? null : 'Not found in Open Library — check the details.',
    hidden: false,
  };
  return { book, confidence: ai.confidence ?? 0.5, matched: Boolean(meta) };
}

/** Re-reads the rating, page count and cover for a book that has an Open Library id. */
export async function refreshFromOpenLibrary(book: Book): Promise<Book> {
  if (!book.olId) return book;
  const meta = await metaById(book.olId);
  if (!meta) return book;
  return {
    ...book,
    olRating: meta.rating ?? book.olRating,
    pages: meta.pages ?? book.pages,
    cover: book.cover ?? meta.cover,
  };
}
