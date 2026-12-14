import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import seedData from '../data/books.seed.json';
import { firebaseConfig } from '../config';
import { DEV_OWNER } from './session';
import type { Book } from '../types';

export const SEED = seedData as unknown as Book[];
const CACHE_KEY = 'books.library.v1';

interface Cache {
  version: number;
  books: Book[];
}

function readCache(): Cache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Cache) : null;
  } catch {
    return null;
  }
}

function writeCache(cache: Cache | null) {
  try {
    if (cache) localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    // storage full or blocked — the list still works, just without the cache
  }
}

interface LibraryValue {
  books: Book[];
  loading: boolean;
  /** Firebase is configured but the library hasn't been imported into it yet. */
  needsImport: boolean;
  /** The database couldn't be read: the list on screen may be stale, so editing is off until a reload works. */
  error: string | null;
  /** Reads the database again, e.g. after a failed first try. */
  reload(): Promise<void>;
  save(books: Book[], deleteIds?: string[]): Promise<void>;
  importSeed(): Promise<void>;
}

const LibraryContext = createContext<LibraryValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [books, setBooks] = useState<Book[]>(() => (firebaseConfig ? readCache()?.books : null) ?? SEED);
  const [loading, setLoading] = useState(Boolean(firebaseConfig));
  const [needsImport, setNeedsImport] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Visitors pay one read for meta/library; the full list is only re-read when
  // its version differs from the cached copy.
  const load = useCallback(async () => {
    if (!firebaseConfig) return;
    setLoading(true);
    try {
      const store = await import('./firestore');
      const version = await store.fetchLibraryVersion();
      setError(null);
      if (version === null) {
        setBooks(SEED);
        setNeedsImport(true);
        writeCache(null);
        return;
      }
      setNeedsImport(false);
      const cache = readCache();
      if (cache?.version === version) {
        setBooks(cache.books);
        return;
      }
      const fresh = await store.fetchBooks();
      writeCache({ version, books: fresh });
      setBooks(fresh);
    } catch (e) {
      console.error(e);
      setError('Couldn’t reach the database — showing the last saved copy.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = useCallback(async (changed: Book[], deleteIds: string[] = []) => {
    if (!DEV_OWNER) {
      const store = await import('./firestore');
      await store.saveBooks(changed, deleteIds);
      writeCache(null);
    }
    setBooks((prev) => {
      const byId = new Map(prev.map((f) => [f.id, f]));
      for (const id of deleteIds) byId.delete(id);
      for (const f of changed) byId.set(f.id, f);
      return [...byId.values()];
    });
  }, []);

  const importSeed = useCallback(async () => {
    const store = await import('./firestore');
    await store.saveBooks(SEED);
    writeCache(null);
    await load();
  }, [load]);

  const value = useMemo(
    () => ({ books, loading, needsImport, error, reload: load, save, importSeed }),
    [books, loading, needsImport, error, load, save, importSeed],
  );
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary outside LibraryProvider');
  return ctx;
}
