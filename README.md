# Global Warming Clock

A climate countdown for the US: a national clock plus a 3D map where each city has its own clock.

- `public/` is the whole site. Every file in it is served as-is.
- `wrangler.jsonc` tells Cloudflare Workers to serve `public/`.
- Pushing to `main` deploys automatically through Cloudflare Workers Builds.

Sources are cited on the page. City clocks are placeholders until each city's own metric and source are added.
