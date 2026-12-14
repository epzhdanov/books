import { useState, type ReactNode } from 'react';
import type { Book, BookKind } from '../types';
import { useLibrary } from '../lib/library';
import { refreshFromOpenLibrary } from '../lib/ai';
import { Button, Icon, Label, Modal, RatingPicker, Segmented, Spinner, cx, inputClass } from './ui';

const KINDS: { value: BookKind; label: string }[] = [
  { value: 'fiction', label: 'Fiction' },
  { value: 'nonfiction', label: 'Non-fiction' },
  { value: 'poetry', label: 'Poetry' },
  { value: 'play', label: 'Play' },
  { value: 'comics', label: 'Comics' },
];

const list = (s: string) =>
  s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <Label hint={hint}>{label}</Label>
      {children}
    </label>
  );
}

export function EditDialog({
  book,
  onClose,
  notify,
}: {
  book: Book;
  onClose: () => void;
  notify: (msg: string, tone?: 'ok' | 'error') => void;
}) {
  const { save } = useLibrary();
  const [f, setF] = useState<Book>(book);
  const [genres, setGenres] = useState(book.genres.join(', '));
  const [authors, setAuthors] = useState(book.authors.join(', '));
  const [busy, setBusy] = useState<'save' | 'ol' | null>(null);
  const set = <K extends keyof Book>(key: K, value: Book[K]) => setF((cur) => ({ ...cur, [key]: value }));
  const text = (v: string) => v.trim() || null;

  async function fetchOl() {
    if (!f.olId) return;
    setBusy('ol');
    try {
      const next = await refreshFromOpenLibrary({ ...f, cover: null });
      setF(next);
      notify('Pulled the latest Open Library data');
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    setBusy('save');
    try {
      await save([
        {
          ...f,
          originalTitle: f.originalTitle.trim() || book.originalTitle,
          genres: list(genres),
          authors: list(authors),
          myRating: f.status === 'read' ? f.myRating : null,
          readAt: f.status === 'read' ? (f.readAt ?? new Date().toISOString()) : null,
        },
      ]);
      notify('Saved');
      onClose();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Saving failed', 'error');
      setBusy(null);
    }
  }

  return (
    <Modal
      wide
      title="Edit book"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={Boolean(busy)}>
            {busy === 'save' ? <Spinner /> : <Icon.Check />} Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Original title" hint="original language & script">
          <input className={inputClass} value={f.originalTitle} onChange={(e) => set('originalTitle', e.target.value)} />
        </Field>
        <Field label="English title">
          <input className={inputClass} value={f.englishTitle ?? ''} onChange={(e) => set('englishTitle', text(e.target.value))} />
        </Field>
        <Field label="Russian title">
          <input className={inputClass} value={f.russianTitle ?? ''} onChange={(e) => set('russianTitle', text(e.target.value))} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Language">
            <input className={inputClass} placeholder="ru, en…" value={f.originalLanguage ?? ''} onChange={(e) => set('originalLanguage', text(e.target.value.toLowerCase()))} />
          </Field>
          <Field label="Year">
            <input className={inputClass} inputMode="numeric" value={f.year ?? ''} onChange={(e) => set('year', Number(e.target.value) || null)} />
          </Field>
          <Field label="Type">
            <select className={inputClass} value={f.kind} onChange={(e) => set('kind', e.target.value as BookKind)}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="sm:col-span-2">
          <Label>Status</Label>
          <Segmented
            value={f.status}
            onChange={(v) => set('status', v)}
            options={[
              { value: 'toread', label: 'Want to read' },
              { value: 'read', label: 'Read' },
            ]}
          />
        </div>
        {f.status === 'read' && (
          <div className="sm:col-span-2">
            <Label hint="tap again to clear">My rating</Label>
            <RatingPicker value={f.myRating} onPick={(r) => set('myRating', f.myRating === r ? null : r)} />
          </div>
        )}

        <Field label="Recommended by">
          <input className={inputClass} value={f.recommendedBy ?? ''} onChange={(e) => set('recommendedBy', text(e.target.value))} />
        </Field>
        <Field label="Note">
          <input className={inputClass} value={f.note ?? ''} onChange={(e) => set('note', text(e.target.value))} />
        </Field>
        <Field label="Genres" hint="comma-separated">
          <input className={inputClass} value={genres} onChange={(e) => setGenres(e.target.value)} />
        </Field>
        <Field label="Authors" hint="comma-separated">
          <input className={inputClass} value={authors} onChange={(e) => setAuthors(e.target.value)} />
        </Field>
        <Field label="Short description" className="sm:col-span-2">
          <textarea rows={3} className={cx(inputClass, 'resize-y')} value={f.description ?? ''} onChange={(e) => set('description', text(e.target.value))} />
        </Field>
        <Field label="Open Library id" hint="OL45804W">
          <div className="flex gap-2">
            <input className={inputClass} value={f.olId ?? ''} onChange={(e) => set('olId', text(e.target.value))} />
            <Button onClick={fetchOl} disabled={!f.olId || Boolean(busy)} title="Fetch rating, page count and cover for this id">
              {busy === 'ol' ? <Spinner /> : <Icon.Refresh />}
            </Button>
          </div>
        </Field>
        <Field label="Cover URL">
          <input className={inputClass} value={f.cover ?? ''} onChange={(e) => set('cover', text(e.target.value))} />
        </Field>
      </div>
    </Modal>
  );
}
