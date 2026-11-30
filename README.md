# Global Warming Clock

Live, cited climate clocks for the 1.5°C carbon budget and 21 American cities, with a 3D map,
flashcards, weekly news and a donation page. Made by Christopher Dudley.

Live at https://globalclock.ctdudley2008.workers.dev

## How it fits together

| Part | Where |
| --- | --- |
| Facts, sources, clocks | `site/data/cities.json`, `site/data/national.json` |
| Flashcards | `site/data/decks.json` (Quizlet import files in `quizlet/`) |
| Seed news (the live list is in Cloudflare KV, key `news`) | `site/data/news.json` |
| GoFundMe link, Quizlet set IDs, LinkedIn | `site/data/config.json` |
| Styles (Hallmark, theme Almanac) | `site/css/` |
| Live clocks, map, search, cards | `site/js/` |
| Page templates and the bundle | `scripts/build.mjs` → `dist/www/` and `dist/site.json` |
| Hosting | `worker/worker.js` on Cloudflare Workers, KV namespace `globalclock-site` |

## Changing something

1. Edit the data or templates.
2. `npm run build` (needs Node 20+). Check it with `npm run dev`, then open http://localhost:8787.
3. Commit and push to `main`, including `dist/`. The Worker checks GitHub every 10 minutes and
   switches to the new bundle once `dist/version.txt` changes.

Every figure on the site carries its source. Keep it that way: no number without a link.

## News

A scheduled Claude task runs every Monday. It finds 3 to 5 climate stories from the past week,
writes a summary of 70 words or fewer for each, and merges them into the KV key `news`.
The site reads that key at `/api/news`. The newest 60 items are kept.
