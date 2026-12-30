# Daylight globe

A static website: a 3D globe where picking a point shows its length of day and a chart of twelve months either side of today.

Open `site/index.html` in a browser. There is no build step, no server and no outside request: fonts, libraries and map data are all in `site/`.

Every push to `main` runs the tests and then publishes `site/` to GitHub Pages.

In `site/`:

- `app.js`: globe, picking and chart
- `sun.js`: day length and the position of the sun (NOAA equations)
- `data/`: country outlines and large cities from Natural Earth, time zones from IANA (all public domain)
- `lib/`: d3-array, d3-geo, topojson-client (ISC licence), tz-lookup (CC0)
- `fonts/`: Saira (SIL Open Font License)

`npm test` checks the sun calculations. `npm run build-data` downloads the sources again and rebuilds `site/data/` (needs `npm install` first).
