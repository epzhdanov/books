import { useMemo, useState } from 'react';
import type { Book } from '../types';
import { useLibrary } from '../lib/library';
import { matches, titles } from '../lib/text';
import { Cover } from './Cover';
import { Button, Icon, Modal, MyRating, cx, inputClass } from './ui';

/**
 * "I read…": find the book in the reading list and rate it in two taps. If it
 * isn't in the list, hand the text over to the AI flow.
 */
export function ReadDialog({
  onClose,
  onPick,
  onAskAi,
}: {
  onClose: () => void;
  onPick: (book: Book) => void;
  onAskAi: (text: string) => void;
}) {
  const { books } = useLibrary();
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const visible = books.filter((f) => !f.hidden);
    if (!query.trim()) {
      return visible
        .filter((f) => f.status === 'toread')
        .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
        .slice(0, 6);
    }
    return visible
      .filter((f) => matches(f, query))
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'toread' ? -1 : 1))
      .slice(0, 8);
  }, [books, query]);

  return (
    <Modal title="What did you read?" onClose={onClose}>
      <div className="relative">
        <Icon.Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (results.length === 1) onPick(results[0]);
              else if (!results.length && query.trim()) onAskAi(query.trim());
            }
          }}
          placeholder="Start typing a title or an author — Russian or English"
          className={cx(inputClass, 'pl-10')}
        />
      </div>

      <div className="mt-3">
        {!query.trim() && results.length > 0 && <div className="mb-1 px-1 text-[12px] font-medium uppercase tracking-wide text-faint">Recently added to your reading list</div>}
        <ul className="-mx-1">
          {results.map((f) => {
            const { main, sub } = titles(f);
            return (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => onPick(f)}
                  className="flex w-full items-center gap-3 rounded-xl px-1.5 py-1.5 text-left hover:bg-surface-2"
                >
                  <Cover book={f} className="aspect-[2/3] w-9 shrink-0 rounded-md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">
                      {main}
                      {sub && <span className="font-normal text-muted"> · {sub}</span>}
                    </span>
                    <span className="text-[12.5px] text-faint">
                      {[f.authors[0], f.year].filter(Boolean).join(', ')} {f.status === 'read' ? '· already read — change rating' : '· in your reading list'}
                    </span>
                  </span>
                  {f.status === 'read' ? <MyRating value={f.myRating} size="sm" /> : <Icon.Check className="text-faint" />}
                </button>
              </li>
            );
          })}
        </ul>
        {query.trim() && (
          <div className={cx('rounded-2xl border border-dashed border-line p-3', results.length > 0 && 'mt-3')}>
            <p className="text-[13.5px] text-muted">
              {results.length ? 'Not one of these?' : 'Not in your list yet.'} AI will find “{query.trim()}”, fill in the details and save it to Read.
            </p>
            <Button variant="primary" size="sm" className="mt-2" onClick={() => onAskAi(query.trim())}>
              <Icon.Sparkle /> Find with AI
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
