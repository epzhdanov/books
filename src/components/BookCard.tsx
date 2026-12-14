import type { Book } from '../types';
import { formatDate, kindLabel, titles, yearLabel } from '../lib/text';
import { Cover } from './Cover';
import { Button, Icon, OlRating } from './ui';

export function BookCard({
  book,
  isOwner,
  onOpen,
  onRead,
}: {
  book: Book;
  isOwner: boolean;
  onOpen: () => void;
  onRead: () => void;
}) {
  const { main, sub } = titles(book);
  const kind = kindLabel(book.kind);
  return (
    <article
      onClick={onOpen}
      className="group flex cursor-pointer gap-4 rounded-2xl border border-line bg-surface p-3 transition hover:border-faint hover:shadow-md sm:p-3.5"
    >
      <Cover book={book} className="aspect-[2/3] w-[84px] shrink-0 rounded-xl sm:w-[96px]" />
      <div className="flex min-w-0 flex-1 flex-col">
        <h3 className="text-[15.5px] font-semibold leading-snug text-ink">
          <a
            href={`#/book/${encodeURIComponent(book.id)}`}
            onClick={(e) => {
              e.preventDefault();
            }}
            className="outline-none"
          >
            {main}
          </a>
          {sub && <span className="font-normal text-muted"> · {sub}</span>}
        </h3>
        {book.authors.length > 0 && <div className="mt-0.5 truncate text-[14px] text-ink">{book.authors.join(', ')}</div>}
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
          {yearLabel(book) && <span className="tabular-nums">{yearLabel(book)}</span>}
          {kind && <span className="rounded-md bg-surface-2 px-1.5 py-px text-[11px] font-medium uppercase tracking-wide">{kind}</span>}
          <OlRating value={book.olRating} />
          {book.genres.length > 0 && <span className="truncate">{book.genres.slice(0, 3).join(', ')}</span>}
        </div>
        {book.description && (
          <p className="mt-2 line-clamp-3 text-[13.5px] leading-relaxed text-muted">{book.description}</p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2.5">
          {book.recommendedBy && (
            <span className="inline-flex items-center gap-1 rounded-full bg-accent/12 px-2.5 py-0.5 text-[12px] font-medium text-accent">
              from {book.recommendedBy}
            </span>
          )}
          {book.note && <span className="truncate text-[12px] text-faint">{book.note}</span>}
          {isOwner && book.needsReview && (
            <span className="inline-flex items-center gap-1 text-[12px] font-medium text-danger">
              <Icon.Flag /> check
            </span>
          )}
          {book.source !== 'import' && (
            <span className="text-[12px] text-faint">added {formatDate(book.addedAt)}</span>
          )}
          {isOwner && (
            <Button
              size="sm"
              variant="secondary"
              className="ml-auto"
              onClick={(e) => {
                e.stopPropagation();
                onRead();
              }}
            >
              <Icon.Check /> Read
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
