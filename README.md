# Global Warming Clock

Live, cited climate clocks for the 1.5°C carbon budget and 48 American cities, with a 3D map,
flashcards, weekly news and a donation page. Made by Christopher Dudley.

Live at https://globalclock.ctdudley2008.workers.dev

## How it fits together

| Part | Where |
| --- | --- |
| Facts, sources, clocks | `site/data/cities.json`, `site/data/national.json` |
| Flashcards | `site/data/decks.json` (Quizlet import files in `quizlet/`) |
| Explainers (served at `/explainers/<slug>`) | `site/data/explainers.json` |
| Donation research and its sources | `GIVE_SOURCES` and `give()` in `scripts/build.mjs` |
| Seed news (the live list is in Cloudflare KV, key `news`) | `site/data/news.json` |
| GoFundMe link, Quizlet set IDs, LinkedIn | `site/data/config.json` |
| Styles (Hallmark, theme Almanac) | `site/css/` |
| Each city's live instrument: station IDs, flood lines, records | `site/data/instruments.json` |
| The live dials (GSAP, d3-shape) | `src/dial.js`, bundled to `site/js/dial.js` by `scripts/bundle.mjs` |
| Live readings API, `/api/live/<city>` (NOAA, NWS, NWPS, ACIS, Drought Monitor) | `worker/live.js` |
| The America clock, map, search, cards | `site/js/` |
| Page templates and the bundle | `scripts/build.mjs` → `dist/www/` and `dist/site.json` |
| Link-preview images (1200×630) | `og/` (served at `/img/og/<page>.png`, rebuilt with the og script) |
| Hosting | `worker/worker.js` on Cloudflare Workers, KV namespace `globalclock-site` |

## Changing something

1. Edit the data or templates.
2. `npm run build` (needs Node 20+). Check it with `npm run dev`, then open http://localhost:8787.
   After editing `src/dial.js`, run `node scripts/bundle.mjs` first (it needs `esbuild`, `gsap` and
   `d3-shape` from npm). Locally the dials read test answers from `scripts/fixtures/live/`.
3. Commit and push to `main`, including `dist/`. The Worker checks GitHub every 10 minutes and
   switches to the new bundle once `dist/version.txt` changes. Changes to `worker/` are deployed
   to Cloudflare separately (both modules, `worker.js` and `live.js`).

Every figure on the site carries its source. Keep it that way: no number without a link.

## News

A scheduled Claude task ("Global Warming Clock weekly news") runs every Monday at 1:23 pm Central.
It uses at most five web searches, picks 3 to 5 climate stories from the past week, writes a
summary of 55 words or fewer for each with its sources, and merges them into the KV key `news`.
The site reads that key at `/api/news`; the home page shows the latest three and the News page
groups every story by month. The newest 60 items are kept.

## Learn and Quizlet

`npm run build` writes one Quizlet import file per deck to `quizlet/` and `/quizlet/<deck>.tsv`.
In Quizlet: Create, then Import, paste the file, and set "Between term and definition" to Tab.
Put each new set's ID (the number in its URL) in `site/data/config.json` under `quizlet`, rebuild
and push; the Learn page then links to the set.
