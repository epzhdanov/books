# books.ezhdanov.com

Books I've read (with my 1–10 ratings) and books friends recommended that I want to read.
Anyone can browse; only the owner signs in (Google) to add books, rate them and use the AI helper.

A sibling of [movies.ezhdanov.com](https://github.com/epzhdanov/movies): same design, same stack, books instead of films.

## How it works

| Piece | What it does |
| --- | --- |
| **GitHub Pages** | Hosts the static site (React + Vite + Tailwind), deployed by `.github/workflows/deploy.yml` on every push to `main`. |
| **Firebase** (free Spark plan) | Google sign-in + Firestore database. `books/*` is public-read, owner-write; `private/settings` (OpenRouter key) is owner-only — see `firestore.rules`. |
| **OpenRouter** | AI that identifies books from a title, an author, a pasted message or a picture (cover, shelf, screenshot), and writes the genres and the description. Called from the owner's browser with the key stored in `private/settings`. Default model: `anthropic/claude-haiku-5.5` with web search. |
| **Open Library** (open API) | Confirms the book and supplies the readers' rating (1–5), page count and cover. Wikipedia is the cover fallback. |

Until `firebaseConfig` is filled in `src/config.ts`, the site runs read-only from the built-in library
(`src/data/books.seed.json`) and the sign-in button is hidden.

Visitors' browsers cache the list and only re-download it when `meta/library.version` changes, so a page
view usually costs one Firestore read (free tier: 50,000/day).

## One-time setup

1. **Firebase** — [console.firebase.google.com](https://console.firebase.google.com) → *Add project* (Analytics off).
   - *Build → Authentication → Get started → Sign-in method → Google → Enable*.
   - *Authentication → Settings → Authorized domains → Add* `books.ezhdanov.com` (and `epzhdanov.github.io`).
   - *Build → Firestore Database → Create database* (production mode, a region near you).
   - *Firestore → Rules*: paste `firestore.rules` with `OWNER_EMAIL` replaced by your Google address → *Publish*.
   - *Project settings → Your apps → Web (`</>`)* → register → copy the `firebaseConfig` object into `src/config.ts`.
2. **GitHub Pages** — in the repo: *Settings → Pages → Source: GitHub Actions*, then *Custom domain* `books.ezhdanov.com`,
   and tick *Enforce HTTPS* once the certificate is issued.
3. **Domain** — at the DNS host for `ezhdanov.com` (WordPress.com → Domains → DNS records) add
   `CNAME  books  →  epzhdanov.github.io`.
4. **OpenRouter** — create a key at [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) (set a monthly
   credit limit), then on the site: *Sign in → avatar → Settings → paste key → Test → Save*.
5. **Import** — the first time you sign in, click *Import library* to copy the built-in books into Firestore.

## Using it

- **Add book** — type a title or an author (any language), paste a friend's message, or paste/drop a picture (⌘V).
  The AI finds every book in it; you confirm, set who recommended it, and save.
- **I read…** — start typing; pick the book from your reading list and tap a rating. Not in the list?
  *Find with AI* adds it straight to Read with your rating.
- **Wrong book?** (owner only) — open any book → *Wrong book? Find the right one*, add a hint (the author, a year,
  what it's about) and the AI suggests up to five books, each checked in Open Library. The one you pick replaces the
  match and keeps your rating, notes and who recommended it; if it's already in the list, the two entries are merged.
- **Needs review** (owner only) — matches the AI wasn't sure about. Open one → *It's correct* or *Fix with AI*
  (the same option search).
- **Settings** — OpenRouter key and model, web search on/off, refresh all ratings, download a JSON backup.

Titles follow one rule: Russian and English books show their original title; anything else shows
*original title · English title*. Search matches original, English and Russian titles, authors and recommenders.

## Development

```bash
npm install
npm run dev          # http://localhost:5173
```

Open `http://localhost:5173/?owner` to act as the owner locally: saves stay in memory and AI lookups use a
mock model backed by real Open Library data (dev server only — stripped from production builds). In the mock,
write one book per line as `Title / Author`.

`data/curated.json` is the hand-curated import (identification, descriptions, who recommended what).
`npm run enrich` rebuilds `src/data/books.seed.json` from it with Open Library ids, ratings, page counts and covers.
