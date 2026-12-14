import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Book, BookStatus } from './types';
import { SITE } from './config';
import { LibraryProvider, useLibrary } from './lib/library';
import { SessionProvider, useSession } from './lib/session';
import { matches, titles } from './lib/text';
import { BookCard } from './components/BookCard';
import { ReadList } from './components/ReadList';
import { BookDialog } from './components/BookDialog';
import { AddDialog } from './components/AddDialog';
import { ReadDialog } from './components/ReadDialog';
import { RateDialog } from './components/RateDialog';
import { EditDialog } from './components/EditDialog';
import { FixDialog } from './components/FixDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { SignInDialog } from './components/SignInDialog';
import { Button, Chip, Icon, Spinner, cx, fieldClass, useToast } from './components/ui';

type Tab = 'read' | 'toread';
const TAB_HASH: Record<Tab, string> = { read: '#/read', toread: '#/to-read' };

type DialogState =
  | { type: 'add'; text?: string; status?: BookStatus }
  | { type: 'read' }
  | { type: 'rate'; id: string }
  | { type: 'edit'; id: string }
  | { type: 'fix'; id: string }
  | { type: 'settings' }
  | { type: 'signin' };

type ReadSort = 'rating' | 'recent' | 'title' | 'year' | 'ol';
type ToReadSort = 'added' | 'ol' | 'year' | 'title';

function parseHash(): { tab: Tab | null; bookId: string | null } {
  const h = location.hash;
  if (h.startsWith('#/book/')) return { tab: null, bookId: decodeURIComponent(h.slice(7)) };
  if (h === TAB_HASH.toread) return { tab: 'toread', bookId: null };
  if (h === TAB_HASH.read) return { tab: 'read', bookId: null };
  return { tab: null, bookId: null };
}

const byTitle = (a: Book, b: Book) => titles(a).main.localeCompare(titles(b).main, 'ru');
const byOl = (a: Book, b: Book) => (b.olRating ?? -1) - (a.olRating ?? -1);
const byYear = (a: Book, b: Book) => (b.year ?? 0) - (a.year ?? 0);

function UserMenu({ onSettings }: { onSettings: () => void }) {
  const { user, isOwner, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (!user) return null;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="grid size-10 place-items-center overflow-hidden rounded-full border border-line bg-surface-2 text-sm font-semibold"
        aria-label="Account"
      >
        {user.photo ? <img src={user.photo} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : user.name.slice(0, 1)}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-40 w-60 overflow-hidden rounded-2xl border border-line bg-surface p-1.5 shadow-xl animate-rise">
          <div className="px-3 py-2">
            <div className="truncate text-sm font-medium">{user.name}</div>
            <div className="truncate text-[12px] text-faint">{isOwner ? 'Owner' : 'View only'}</div>
          </div>
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onSettings();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-surface-2"
            >
              <Icon.Gear /> Settings
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-surface-2"
          >
            <Icon.Out /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function Books() {
  const { books, loading, needsImport, error, reload, importSeed } = useLibrary();
  const { configured, user, isOwner, checking } = useSession();
  const [toast, notify] = useToast();

  const initial = parseHash();
  const [tab, setTab] = useState<Tab>(() => {
    if (initial.tab) return initial.tab;
    // A shared book link opens on the list that book belongs to.
    const linked = initial.bookId ? books.find((f) => f.id === initial.bookId) : null;
    return linked?.status === 'toread' ? 'toread' : 'read';
  });
  const [bookId, setBookId] = useState<string | null>(initial.bookId);
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const [query, setQuery] = useState('');
  const [readSort, setReadSort] = useState<ReadSort>('rating');
  const [listSort, setListSort] = useState<ToReadSort>('added');
  const [genre, setGenre] = useState<string | null>(null);
  const [recommender, setRecommender] = useState<string>('');
  const [kind, setKind] = useState<'all' | 'fiction' | 'nonfiction'>('all');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const sync = () => {
      const h = parseHash();
      if (h.tab) setTab(h.tab);
      setBookId(h.bookId);
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const switchTab = (t: Tab) => {
    setTab(t);
    history.replaceState(null, '', TAB_HASH[t]);
  };
  const openBook = useCallback((f: Book) => {
    history.pushState(null, '', `#/book/${encodeURIComponent(f.id)}`);
    setBookId(f.id);
  }, []);
  const closeBook = () => {
    history.replaceState(null, '', TAB_HASH[tab]);
    setBookId(null);
  };

  useEffect(() => {
    if (!isOwner) setReviewOnly(false);
  }, [isOwner]);

  // A first read that failed (say, before the database rules were published) is retried on sign-in.
  const failed = Boolean(error);
  useEffect(() => {
    if (isOwner && failed) void reload();
    // Deliberately keyed on sign-in alone: a retry that fails again must not loop.
  }, [isOwner]);

  const visible = useMemo(() => books.filter((f) => isOwner || !f.hidden), [books, isOwner]);
  const reviewCount = useMemo(() => visible.filter((f) => f.needsReview || f.hidden).length, [visible]);

  const searched = useMemo(
    () => visible.filter((f) => (reviewOnly ? f.needsReview || f.hidden : !f.hidden) && matches(f, query)),
    [visible, query, reviewOnly],
  );
  const readAll = useMemo(() => searched.filter((f) => f.status === 'read'), [searched]);
  const toReadBase = useMemo(() => searched.filter((f) => f.status === 'toread'), [searched]);

  const read = useMemo(() => {
    const list = [...readAll];
    if (readSort === 'rating') list.sort((a, b) => (b.myRating ?? -1) - (a.myRating ?? -1) || byTitle(a, b));
    if (readSort === 'recent')
      list.sort((a, b) => (b.readAt ?? b.addedAt).localeCompare(a.readAt ?? a.addedAt));
    if (readSort === 'title') list.sort(byTitle);
    if (readSort === 'year') list.sort((a, b) => byYear(a, b) || byTitle(a, b));
    if (readSort === 'ol') list.sort((a, b) => byOl(a, b) || byTitle(a, b));
    return list;
  }, [readAll, readSort]);

  const genres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of toReadBase) for (const g of f.genres) counts.set(g, (counts.get(g) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [toReadBase]);

  const recommenders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of toReadBase) if (f.recommendedBy) counts.set(f.recommendedBy, (counts.get(f.recommendedBy) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'));
  }, [toReadBase]);

  const toRead = useMemo(() => {
    const list = toReadBase.filter(
      (f) =>
        (!genre || f.genres.includes(genre)) &&
        (!recommender || (recommender === '-' ? !f.recommendedBy : f.recommendedBy === recommender)) &&
        (kind === 'all' || (kind === 'nonfiction') === (f.kind === 'nonfiction')),
    );
    if (listSort === 'added') list.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    if (listSort === 'ol') list.sort((a, b) => byOl(a, b) || byTitle(a, b));
    if (listSort === 'year') list.sort((a, b) => byYear(a, b) || byTitle(a, b));
    if (listSort === 'title') list.sort(byTitle);
    return list;
  }, [toReadBase, genre, recommender, kind, listSort]);

  const filtersOn = Boolean(genre || recommender || kind !== 'all' || reviewOnly);
  const clearFilters = () => {
    setGenre(null);
    setRecommender('');
    setKind('all');
    setReviewOnly(false);
    setQuery('');
  };

  const openedBook = bookId ? books.find((f) => f.id === bookId) ?? null : null;

  // A link to a book that no longer exists (deleted or replaced) falls back to the list.
  useEffect(() => {
    if (bookId && !openedBook && !loading) {
      history.replaceState(null, '', TAB_HASH[tab]);
      setBookId(null);
    }
  }, [bookId, openedBook, loading, tab]);
  const dialogBook = dialog && 'id' in dialog ? books.find((f) => f.id === dialog.id) ?? null : null;
  // Without a fresh read we can't tell an empty database from an unreachable one, and a save
  // into an empty one would skip the import of the built-in library. So no editing until it loads.
  const canEdit = isOwner && !needsImport && !error;
  const otherCount = tab === 'read' ? toReadBase.length : readAll.length;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:gap-3">
          <a href={TAB_HASH[tab]} className="mr-auto flex items-center gap-2.5" onClick={(e) => { e.preventDefault(); clearFilters(); }}>
            <span className="grid size-9 place-items-center rounded-xl bg-ink text-bg">
              <Icon.Book className="size-5" />
            </span>
            <span className="leading-none">
              <span className="block font-display text-[21px] font-semibold tracking-tight">{SITE.title}</span>
              <span className="block text-[11.5px] text-faint">{SITE.owner}</span>
            </span>
          </a>
          {loading && <Spinner className="text-faint" />}
          {canEdit && (
            <>
              <Button variant="secondary" onClick={() => setDialog({ type: 'read' })}>
                <Icon.Check /> <span className="hidden sm:inline">I read…</span>
              </Button>
              <Button variant="primary" onClick={() => setDialog({ type: 'add' })}>
                <Icon.Plus /> <span className="hidden sm:inline">Add book</span>
              </Button>
            </>
          )}
          {checking && !user && <Spinner className="text-faint" />}
          {user ? (
            <UserMenu onSettings={() => setDialog({ type: 'settings' })} />
          ) : (
            configured &&
            !checking && (
              <Button variant="ghost" onClick={() => setDialog({ type: 'signin' })}>
                Sign in
              </Button>
            )
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20">
        {isOwner && needsImport && (
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-accent/40 bg-accent/8 p-4">
            <div className="min-w-0 flex-1 text-[14.5px]">
              <div className="font-semibold">Your database is empty</div>
              <div className="text-muted">
                {books.length
                  ? `Import the built-in library (${books.length} books) once to start adding and rating.`
                  : 'Create the library once to start adding and rating books.'}
              </div>
            </div>
            <Button
              variant="primary"
              disabled={importing}
              onClick={async () => {
                setImporting(true);
                try {
                  await importSeed();
                  notify('Library ready — you can edit now');
                } catch (e) {
                  notify(e instanceof Error ? e.message : 'Import failed', 'error');
                } finally {
                  setImporting(false);
                }
              }}
            >
              {importing ? <Spinner /> : <Icon.Download />} {books.length ? 'Import library' : 'Create library'}
            </Button>
          </div>
        )}
        {user && !isOwner && !checking && (
          <p className="mt-5 rounded-2xl bg-surface-2 px-4 py-3 text-[14px] text-muted">
            Signed in as {user.email}. This list is view-only for you — only the owner can add books.
          </p>
        )}
        {error && (
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-[14px] text-muted">
            <span className="min-w-0 flex-1">
              {error}
              {isOwner && ' Editing is off until it loads.'}
            </span>
            <Button size="sm" variant="secondary" disabled={loading} onClick={() => void reload()}>
              {loading ? <Spinner /> : <Icon.Refresh />} Try again
            </Button>
          </div>
        )}

        <section className="pb-6 pt-8 sm:pt-12">
          <h1 className="max-w-2xl font-display text-[30px] leading-[1.12] font-semibold tracking-tight sm:text-[42px]">
            Books I’ve read, and the ones friends keep telling me to read.
          </h1>
        </section>

        <nav className="flex items-end gap-6 border-b border-line" aria-label="Lists">
          {(
            [
              ['read', 'Read', readAll.length],
              ['toread', 'Want to read', toReadBase.length],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              onClick={() => switchTab(value)}
              aria-current={tab === value ? 'page' : undefined}
              className={cx(
                '-mb-px flex items-baseline gap-2 border-b-2 pb-3 text-[17px] font-semibold transition sm:text-lg',
                tab === value ? 'border-ink text-ink' : 'border-transparent text-faint hover:text-muted',
              )}
            >
              {label}
              <span className="text-[13px] font-medium tabular-nums text-faint">{count}</span>
            </button>
          ))}
        </nav>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-0 flex-1 basis-60">
            <Icon.Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search in any language — title, author, who recommended"
              className={cx(fieldClass, 'h-11 w-full rounded-full bg-surface pl-10 pr-4 text-[15px]')}
              aria-label="Search books"
            />
          </div>
          {tab === 'read' ? (
            <select
              value={readSort}
              onChange={(e) => setReadSort(e.target.value as ReadSort)}
              className={cx(fieldClass, 'h-11 rounded-full bg-surface pl-4 pr-8 text-[14px]')}
              aria-label="Sort"
            >
              <option value="rating">By my rating</option>
              <option value="recent">Recently read</option>
              <option value="ol">By readers’ rating</option>
              <option value="year">By year</option>
              <option value="title">A–Z</option>
            </select>
          ) : (
            <select
              value={listSort}
              onChange={(e) => setListSort(e.target.value as ToReadSort)}
              className={cx(fieldClass, 'h-11 rounded-full bg-surface pl-4 pr-8 text-[14px]')}
              aria-label="Sort"
            >
              <option value="added">Recently added</option>
              <option value="ol">By readers’ rating</option>
              <option value="year">By year</option>
              <option value="title">A–Z</option>
            </select>
          )}
          {isOwner && reviewCount > 0 && (
            <Chip active={reviewOnly} onClick={() => setReviewOnly((v) => !v)} count={reviewCount}>
              <Icon.Flag /> Needs review
            </Chip>
          )}
        </div>

        {tab === 'toread' && (
          <div className="mt-3 space-y-2.5">
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5">
              <Chip active={!genre} onClick={() => setGenre(null)}>
                All genres
              </Chip>
              {genres.map(([g, n]) => (
                <Chip key={g} active={genre === g} onClick={() => setGenre(genre === g ? null : g)} count={n}>
                  {g}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={recommender}
                onChange={(e) => setRecommender(e.target.value)}
                className={cx(fieldClass, 'h-9 rounded-full bg-surface pl-3.5 pr-8 text-[13.5px]', recommender && '!border-ink')}
                aria-label="Recommended by"
              >
                <option value="">Recommended by anyone</option>
                {recommenders.map(([name, n]) => (
                  <option key={name} value={name}>
                    {name} ({n})
                  </option>
                ))}
                <option value="-">Found it myself</option>
              </select>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as typeof kind)}
                className={cx(fieldClass, 'h-9 rounded-full bg-surface pl-3.5 pr-8 text-[13.5px]', kind !== 'all' && '!border-ink')}
                aria-label="Type"
              >
                <option value="all">Fiction & non-fiction</option>
                <option value="fiction">Fiction only</option>
                <option value="nonfiction">Non-fiction only</option>
              </select>
              {filtersOn && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>
                  <Icon.X /> Clear
                </Button>
              )}
              <span className="ml-auto text-[13px] tabular-nums text-faint">
                {toRead.length} {toRead.length === 1 ? 'book' : 'books'}
              </span>
            </div>
          </div>
        )}

        <div className="mt-6">
          {(tab === 'read' ? read.length : toRead.length) === 0 ? (
            <div className="rounded-3xl border border-dashed border-line px-6 py-14 text-center">
              <p className="text-[15px] text-muted">Nothing here matches.</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {query && otherCount > 0 && (
                  <Button size="sm" onClick={() => switchTab(tab === 'read' ? 'toread' : 'read')}>
                    {otherCount} found in {tab === 'read' ? 'Want to read' : 'Read'} →
                  </Button>
                )}
                {(query || filtersOn) && (
                  <Button size="sm" variant="ghost" onClick={clearFilters}>
                    Clear search & filters
                  </Button>
                )}
                {canEdit && query && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => setDialog({ type: 'add', text: query, status: tab === 'read' ? 'read' : 'toread' })}
                  >
                    <Icon.Sparkle /> Add “{query}” with AI
                  </Button>
                )}
              </div>
            </div>
          ) : tab === 'read' ? (
            <ReadList books={read} grouped={readSort === 'rating'} isOwner={isOwner} onOpen={openBook} />
          ) : (
            <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
              {toRead.map((f) => (
                <BookCard
                  key={f.id}
                  book={f}
                  isOwner={canEdit}
                  onOpen={() => openBook(f)}
                  onRead={() => setDialog({ type: 'rate', id: f.id })}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-6 text-[12.5px] text-faint">
          <span>Ratings and covers from Open Library.</span>
          <span>Genres and descriptions written with AI.</span>
          {configured && !user && (
            <button type="button" className="ml-auto hover:text-ink" onClick={() => setDialog({ type: 'signin' })}>
              Owner sign-in
            </button>
          )}
        </div>
      </footer>

      {openedBook && !dialog && (
        <BookDialog
          book={openedBook}
          isOwner={canEdit}
          onClose={closeBook}
          onRate={() => setDialog({ type: 'rate', id: openedBook.id })}
          onEdit={() => setDialog({ type: 'edit', id: openedBook.id })}
          onFix={() => setDialog({ type: 'fix', id: openedBook.id })}
          notify={notify}
        />
      )}
      {dialog?.type === 'add' && (
        <AddDialog
          initialText={dialog.text}
          initialStatus={dialog.status}
          onClose={() => setDialog(null)}
          onOpenSettings={() => setDialog({ type: 'settings' })}
          notify={notify}
        />
      )}
      {dialog?.type === 'fix' && dialogBook && (
        <FixDialog
          book={dialogBook}
          onClose={() => setDialog(null)}
          onDone={(f) => {
            // The fix may change the book's id, so reopen it under the new one.
            setDialog(null);
            history.replaceState(null, '', `#/book/${encodeURIComponent(f.id)}`);
            setBookId(f.id);
          }}
          onOpenSettings={() => setDialog({ type: 'settings' })}
          notify={notify}
        />
      )}
      {dialog?.type === 'read' && (
        <ReadDialog
          onClose={() => setDialog(null)}
          onPick={(f) => setDialog({ type: 'rate', id: f.id })}
          onAskAi={(text) => setDialog({ type: 'add', text, status: 'read' })}
        />
      )}
      {dialog?.type === 'rate' && dialogBook && <RateDialog book={dialogBook} onClose={() => setDialog(null)} notify={notify} />}
      {dialog?.type === 'edit' && dialogBook && <EditDialog book={dialogBook} onClose={() => setDialog(null)} notify={notify} />}
      {dialog?.type === 'settings' && <SettingsDialog onClose={() => setDialog(null)} notify={notify} />}
      {dialog?.type === 'signin' && <SignInDialog onClose={() => setDialog(null)} />}
      {toast}
    </div>
  );
}

export default function App() {
  return (
    <SessionProvider>
      <LibraryProvider>
        <Books />
      </LibraryProvider>
    </SessionProvider>
  );
}
