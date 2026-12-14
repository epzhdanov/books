import { useState, type ReactNode } from 'react';
import type { Book } from '../types';
import { useLibrary } from '../lib/library';
import { refreshFromOpenLibrary } from '../lib/ai';
import { akaTitles, formatDate, kindLabel, titles, yearLabel } from '../lib/text';
import { Cover } from './Cover';
import { Button, Icon, OlRating, Modal, MyRating, Spinner } from './ui';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-1.5 text-[14px]">
      <dt className="text-faint">{label}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </div>
  );
}

export function BookDialog({
  book,
  isOwner,
  onClose,
  onRate,
  onEdit,
  onFix,
  notify,
}: {
  book: Book;
  isOwner: boolean;
  onClose: () => void;
  onRate: () => void;
  onEdit: () => void;
  onFix: () => void;
  notify: (msg: string, tone?: 'ok' | 'error') => void;
}) {
  const { save } = useLibrary();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { main, sub } = titles(book);
  const aka = akaTitles(book);
  const kind = kindLabel(book.kind);
  const read = book.status === 'read';

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Something went wrong', 'error');
    } finally {
      setBusy(null);
    }
  }

  const footer = isOwner ? (
    <>
      {confirmDelete ? (
        <Button
          variant="danger"
          size="sm"
          className="mr-auto"
          disabled={Boolean(busy)}
          onClick={() =>
            run('delete', async () => {
              await save([], [book.id]);
              notify('Deleted');
              onClose();
            })
          }
        >
          <Icon.Trash /> Confirm delete
        </Button>
      ) : (
        <Button variant="ghost" size="sm" className="mr-auto" onClick={() => setConfirmDelete(true)}>
          <Icon.Trash /> Delete
        </Button>
      )}
      {book.olId && (
        <Button
          variant="ghost"
          size="sm"
          disabled={Boolean(busy)}
          onClick={() =>
            run('refresh', async () => {
              const next = await refreshFromOpenLibrary(book);
              await save([next]);
              notify('Updated from Open Library');
            })
          }
        >
          {busy === 'refresh' ? <Spinner /> : <Icon.Refresh />} Open Library
        </Button>
      )}
      <Button variant="secondary" size="sm" onClick={onEdit}>
        <Icon.Edit /> Edit
      </Button>
      {read ? (
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={Boolean(busy)}
            onClick={() =>
              run('back', async () => {
                await save([{ ...book, status: 'toread', myRating: null, readAt: null }]);
                notify('Moved back to “Want to read”');
              })
            }
          >
            Not read
          </Button>
          <Button variant="primary" size="sm" onClick={onRate}>
            Change rating
          </Button>
        </>
      ) : (
        <Button variant="primary" size="sm" onClick={onRate}>
          <Icon.Check /> I read it
        </Button>
      )}
    </>
  ) : undefined;

  return (
    <Modal
      wide
      onClose={onClose}
      footer={footer}
      title={
        <span>
          {main}
          {sub && <span className="font-normal text-muted"> · {sub}</span>}
        </span>
      }
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        <Cover book={book} className="aspect-[2/3] w-36 shrink-0 self-start rounded-2xl shadow-md sm:w-48" />
        <div className="min-w-0 flex-1">
          {book.authors.length > 0 && <div className="mb-1.5 text-[16px] font-medium text-ink">{book.authors.join(', ')}</div>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted">
            {yearLabel(book) && <span className="tabular-nums">{yearLabel(book)}</span>}
            {kind && <span className="rounded-md bg-surface-2 px-1.5 py-px text-[11px] font-medium uppercase tracking-wide">{kind}</span>}
            {book.pages && <span>{book.pages} pages</span>}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-4">
            {read && (
              <span className="inline-flex items-center gap-2">
                <MyRating value={book.myRating} size="lg" />
                <span className="text-[13px] leading-tight text-muted">
                  my
                  <br />
                  rating
                </span>
              </span>
            )}
            <OlRating value={book.olRating} olId={book.olId} />
            {!book.olRating && book.olId && (
              <a className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink" href={`https://openlibrary.org/works/${book.olId}`} target="_blank" rel="noreferrer">
                Open Library <Icon.External />
              </a>
            )}
          </div>

          {book.genres.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {book.genres.map((g) => (
                <span key={g} className="rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted">
                  {g}
                </span>
              ))}
            </div>
          )}

          {book.description && <p className="mt-4 text-[15px] leading-relaxed text-ink">{book.description}</p>}

          <dl className="mt-4 divide-y divide-line border-y border-line">
            {book.authors.length > 0 && <Fact label="Written by">{book.authors.join(', ')}</Fact>}
            {aka.length > 0 && <Fact label="Also known as">{aka.join(' · ')}</Fact>}
            {book.recommendedBy && <Fact label="Recommended by">{book.recommendedBy}</Fact>}
            {book.note && <Fact label="Note">{book.note}</Fact>}
            {read && book.readAt && <Fact label="Read">{formatDate(book.readAt)}</Fact>}
            {book.source !== 'import' && <Fact label="Added">{formatDate(book.addedAt)}</Fact>}
            {isOwner && book.sourceText.length > 0 && (
              <Fact label="In my notes">
                <span className="text-muted">{book.sourceText.map((s) => `“${s}”`).join(', ')}</span>
              </Fact>
            )}
          </dl>

          {isOwner && !book.needsReview && !book.hidden && (
            <Button variant="ghost" size="sm" className="-ml-3 mt-2" onClick={onFix}>
              <Icon.Sparkle /> Wrong book? Find the right one
            </Button>
          )}

          {isOwner && (book.needsReview || book.hidden) && (
            <div className="mt-4 rounded-2xl border border-danger/30 bg-danger/8 p-3.5">
              <div className="flex items-start gap-2 text-[14px] text-ink">
                <Icon.Flag className="mt-0.5 text-danger" />
                <span>{book.reviewNote ?? 'Please check this match.'}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {!book.hidden && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={Boolean(busy)}
                    onClick={() =>
                      run('ok', async () => {
                        await save([{ ...book, needsReview: false, reviewNote: null }]);
                        notify('Marked as correct');
                      })
                    }
                  >
                    <Icon.Check /> It’s correct
                  </Button>
                )}
                <Button size="sm" variant="primary" onClick={onFix}>
                  <Icon.Sparkle /> Fix with AI
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
