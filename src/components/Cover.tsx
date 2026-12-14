import { useState } from 'react';
import type { Book } from '../types';
import { cx, Icon } from './ui';

/** Book cover, or a placeholder when there is none or it fails to load. */
export function Cover({ book, className }: { book: Pick<Book, 'cover'>; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!book.cover || failed === book.cover) {
    return (
      <div className={cx('grid place-items-center bg-surface-2 text-faint', className)}>
        <Icon.Book className="size-7" />
      </div>
    );
  }
  return (
    <img
      src={book.cover}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(book.cover)}
      className={cx('bg-surface-2 object-cover', className)}
    />
  );
}
