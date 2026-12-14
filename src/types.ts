export type BookStatus = 'read' | 'toread';
export type BookKind = 'fiction' | 'nonfiction' | 'poetry' | 'play' | 'comics';

export interface Book {
  id: string;
  status: BookStatus;
  /** My rating, 1–10. Null = read but not rated yet. */
  myRating: number | null;
  recommendedBy: string | null;
  note: string | null;
  /** Title in the original language and script. */
  originalTitle: string;
  englishTitle: string | null;
  russianTitle: string | null;
  /** ISO 639-1 code: ru, en, fr, ja… */
  originalLanguage: string | null;
  /** Year of first publication. */
  year: number | null;
  kind: BookKind;
  genres: string[];
  /** As shown on the site: Russian names for Russian books, the usual English form otherwise. */
  authors: string[];
  pages: number | null;
  /** Open Library work id (OL45804W). */
  olId: string | null;
  /** Open Library readers' rating, 1–5. */
  olRating: number | null;
  cover: string | null;
  description: string | null;
  /** ISO timestamps. */
  addedAt: string;
  readAt: string | null;
  source: 'import' | 'ai' | 'manual';
  /** How the book was written in my notes — kept for search and for review. */
  sourceText: string[];
  needsReview: boolean;
  reviewNote: string | null;
  /** Unidentified entries: only the owner sees them, under "Needs review". */
  hidden: boolean;
}

export interface AiSettings {
  openrouterKey: string;
  model: string;
  webSearch: boolean;
}
