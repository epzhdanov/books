import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Book } from '../types';
import { useLibrary } from '../lib/library';
import { useSession } from '../lib/session';
import { AiError, buildDraft, suggestBooks, type Draft } from '../lib/ai';
import { kindLabel, titles, yearLabel } from '../lib/text';
import { Cover } from './Cover';
import { Button, Icon, OlRating, Label, Modal, Spinner, cx, inputClass } from './ui';

interface Option extends Draft {
  /** Another entry in my list that is this same book: picking it merges the two. */
  existing: Book | null;
}

/** Haruki Murakami · 1987 · Non-fiction · OL 4.1 */
function Facts({ book }: { book: Book }) {
  const kind = kindLabel(book.kind);
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
      {book.authors.length > 0 && <span className="text-ink">{book.authors.slice(0, 2).join(', ')}</span>}
      {yearLabel(book) && <span className="tabular-nums">{yearLabel(book)}</span>}
      {kind && <span>{kind}</span>}
      <OlRating value={book.olRating} olId={book.olId} />
    </div>
  );
}

function Title({ book }: { book: Book }) {
  const { main, sub } = titles(book);
  return (
    <div className="font-semibold leading-snug">
      {main}
      {sub && <span className="font-normal text-muted"> · {sub}</span>}
    </div>
  );
}

/**
 * "Wrong book?" and "Fix with AI": the AI suggests up to five books the entry may mean,
 * and the one I pick replaces the match, keeping my rating, notes and recommender.
 */
export function FixDialog({
  book,
  onClose,
  onDone,
  onOpenSettings,
  notify,
}: {
  book: Book;
  onClose: () => void;
  /** Gets the saved book; its id changes along with the Open Library match. */
  onDone: (book: Book) => void;
  onOpenSettings: () => void;
  notify: (msg: string, tone?: 'ok' | 'error') => void;
}) {
  const { books, save } = useLibrary();
  const { settings } = useSession();
  // A book added from a pasted message keeps the whole message as its note; too long for this field.
  const written = book.sourceText.join(' / ');
  const [text, setText] = useState(written && written.length <= 80 ? written : book.originalTitle);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState<'search' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<Option[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  /** Suggestions I passed over; the next search steers away from them. */
  const shown = useRef(new Map<string, Book>());
  const abort = useRef<AbortController | null>(null);
  const hintInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // Runs after Modal's own focus handling, so the hint field gets the cursor.
  useEffect(() => hintInput.current?.focus(), []);
  useEffect(() => () => abort.current?.abort(), []);

  const existingFor = (f: Book) =>
    books.find((x) => x.id !== book.id && ((f.olId && x.olId === f.olId) || x.id === f.id)) ?? null;

  const noKey = !settings.openrouterKey;
  const searching = busy === 'search';
  const canSearch = !busy && !noKey && Boolean(text.trim() || hint.trim());

  async function search() {
    if (!canSearch) return;
    setError(null);
    setBusy('search');
    for (const o of options) shown.current.set(o.book.id, o.book);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const found = await suggestBooks(book, { text, hint, shown: [...shown.current.values()] }, settings, ctrl.signal);
      const drafts = await Promise.all(
        found
          .slice(0, 5)
          .map((ai) => buildDraft(ai, { status: book.status, rating: null, recommendedBy: '', sourceText: '' })),
      );
      // Drop the rejected match and duplicates: two suggestions can land on the same Open Library work.
      const seen = new Set(book.olId ? [book.olId] : []);
      const fresh = drafts.filter(({ book: f }) => {
        const key = f.olId ?? f.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (!fresh.length) throw new AiError('Nothing else found. Add a detail (the author, a year, the plot) and search again.');
      setOptions(fresh.map((d) => ({ ...d, existing: existingFor(d.book) })));
      setPicked(null);
      requestAnimationFrame(() => list.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  }

  async function apply() {
    const o = picked === null ? null : options[picked];
    if (!o) return;
    setBusy('save');
    const other = o.existing;
    // Keep everything I entered myself; take the identification and metadata from the pick.
    const fixed: Book = other
      ? {
          ...other,
          status: other.status === 'read' || book.status === 'read' ? 'read' : 'toread',
          myRating: other.myRating ?? book.myRating,
          readAt: other.readAt ?? book.readAt,
          recommendedBy: other.recommendedBy ?? book.recommendedBy,
          note: other.note ?? book.note,
          addedAt: other.addedAt < book.addedAt ? other.addedAt : book.addedAt,
          sourceText: [...new Set([...other.sourceText, ...book.sourceText])],
        }
      : {
          ...o.book,
          status: book.status,
          myRating: book.myRating,
          readAt: book.readAt,
          recommendedBy: book.recommendedBy,
          note: book.note,
          addedAt: book.addedAt,
          source: book.source,
          sourceText: book.sourceText,
        };
    try {
      await save([fixed], fixed.id === book.id ? [] : [book.id]);
      notify(`${other ? 'Merged into' : 'Fixed:'} ${titles(fixed).main}`);
      onDone(fixed);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Saving failed.');
      setBusy(null);
    }
  }

  const onEnter = (e: KeyboardEvent) => {
    if (e.key === 'Enter') void search();
  };

  return (
    <Modal
      wide
      title="Find the right book"
      onClose={onClose}
      footer={
        <>
          {searching ? (
            <Button variant="ghost" onClick={() => abort.current?.abort()}>
              Cancel
            </Button>
          ) : (
            !options.length && (
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
            )
          )}
          <Button variant={options.length ? 'secondary' : 'primary'} onClick={search} disabled={!canSearch}>
            {searching ? <Spinner /> : <Icon.Sparkle />}
            {searching ? 'Searching…' : options.length ? 'Search again' : 'Find options'}
          </Button>
          {options.length > 0 && (
            <Button variant="primary" onClick={apply} disabled={picked === null || Boolean(busy)}>
              {busy === 'save' ? <Spinner /> : <Icon.Check />} Use this book
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-3 rounded-2xl bg-surface-2 p-3">
          <Cover book={book} className="aspect-[2/3] w-11 shrink-0 rounded-md" />
          <div className="min-w-0 text-[14px]">
            <div className="text-[11px] font-medium uppercase tracking-wide text-faint">
              {book.olId ? 'Matched now' : book.hidden ? 'Not identified yet' : 'Not confirmed in Open Library'}
            </div>
            <Title book={book} />
            <Facts book={book} />
          </div>
        </div>

        {noKey && (
          <div className="flex items-center gap-3 rounded-xl border border-accent/40 bg-accent/8 px-3 py-2.5 text-[13.5px]">
            <span className="flex-1">Add your OpenRouter API key to use AI.</span>
            <Button size="sm" variant="primary" onClick={onOpenSettings}>
              <Icon.Gear /> Settings
            </Button>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <Label hint="as you wrote it">Title</Label>
            <input className={inputClass} value={text} disabled={searching} onChange={(e) => setText(e.target.value)} onKeyDown={onEnter} />
          </label>
          <label className="block">
            <Label hint="any language">What do you know about it?</Label>
            <input
              ref={hintInput}
              className={inputClass}
              value={hint}
              disabled={searching}
              onChange={(e) => setHint(e.target.value)}
              onKeyDown={onEnter}
              placeholder="e.g. the author, a year, what it’s about"
            />
          </label>
        </div>

        {searching && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <Spinner className="text-accent" />
            {settings.webSearch ? 'Searching the web' : 'Thinking'} with {settings.model.split('/')[1]} — usually 10–30 seconds.
          </p>
        )}
        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

        {options.length > 0 && (
          <div ref={list} className="scroll-mt-3">
            <Label>Which one did you mean?</Label>
            <div role="radiogroup" aria-label="Suggested books" className={cx('space-y-2.5', searching && 'opacity-50')}>
              {options.map((o, i) => {
                const on = picked === i;
                return (
                  <label
                    key={o.book.id}
                    className={cx(
                      'flex cursor-pointer gap-3 rounded-2xl border p-3 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40',
                      on ? 'border-accent bg-accent/8' : 'border-line hover:border-faint',
                    )}
                  >
                    <input
                      type="radio"
                      name="fix-option"
                      className="sr-only"
                      checked={on}
                      disabled={Boolean(busy)}
                      onChange={() => setPicked(i)}
                    />
                    <Cover book={o.book} className="aspect-[2/3] w-14 shrink-0 rounded-lg sm:w-16" />
                    <div className="min-w-0 flex-1">
                      <Title book={o.book} />
                      <Facts book={o.book} />
                      {o.book.description && <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{o.book.description}</p>}
                      {(!o.matched || o.existing) && (
                        <div className="mt-2 flex flex-wrap gap-2 text-[12px]">
                          {!o.matched && (
                            <span className="rounded-full bg-danger/10 px-2 py-0.5 font-medium text-danger">
                              Not found in Open Library — stays in Needs review
                            </span>
                          )}
                          {o.existing && (
                            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-muted">
                              Already in {o.existing.status === 'read' ? 'Read' : 'Want to read'}
                              {o.existing.myRating ? ` (rated ${o.existing.myRating})` : ''} — the two will be merged
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <span
                      aria-hidden="true"
                      className={cx(
                        'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 transition',
                        on ? 'border-accent bg-accent text-accent-ink' : 'border-line',
                      )}
                    >
                      {on && <Icon.Check className="size-3" />}
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="mt-3 text-[13px] text-faint">None of these? Add a detail above and search again.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
