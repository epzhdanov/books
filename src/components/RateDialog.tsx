import { useState } from 'react';
import type { Book } from '../types';
import { useLibrary } from '../lib/library';
import { titles } from '../lib/text';
import { Cover } from './Cover';
import { Button, Modal, RatingPicker, Spinner } from './ui';

/** One tap on a number saves it and moves the book to Read. */
export function RateDialog({
  book,
  onClose,
  notify,
}: {
  book: Book;
  onClose: () => void;
  notify: (msg: string, tone?: 'ok' | 'error') => void;
}) {
  const { save } = useLibrary();
  const [busy, setBusy] = useState(false);
  const { main, sub } = titles(book);
  const moving = book.status === 'toread';

  async function commit(rating: number | null) {
    setBusy(true);
    try {
      await save([
        {
          ...book,
          status: 'read',
          myRating: rating,
          readAt: book.readAt ?? new Date().toISOString(),
        },
      ]);
      notify(
        moving
          ? `Moved to Read${rating ? ` · ${rating}/10` : ''}`
          : rating
            ? `Rated ${rating}/10`
            : 'Rating removed',
      );
      onClose();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Saving failed', 'error');
      setBusy(false);
    }
  }

  return (
    <Modal title={moving ? 'How was it?' : 'Change rating'} onClose={onClose}>
      <div className="mb-4 flex items-center gap-3">
        <Cover book={book} className="aspect-[2/3] w-12 shrink-0 rounded-lg" />
        <div className="min-w-0">
          <div className="truncate font-semibold">{main}</div>
          {sub && <div className="truncate text-sm text-muted">{sub}</div>}
          <div className="truncate text-[13px] text-faint">{[book.authors.join(', '), book.year].filter(Boolean).join(' · ')}</div>
        </div>
      </div>
      <RatingPicker value={book.status === 'read' ? book.myRating : null} onPick={commit} disabled={busy} />
      <div className="mt-4 flex items-center justify-between gap-2">
        <span className="text-[13px] text-faint">{busy ? <Spinner /> : '1 = awful · 10 = all-time favourite'}</span>
        {moving ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => commit(null)}>
            Read — rate later
          </Button>
        ) : (
          book.myRating !== null && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => commit(null)}>
              Remove rating
            </Button>
          )
        )}
      </div>
    </Modal>
  );
}
