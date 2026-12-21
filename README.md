# Orbis

Phone geography quizzes from the globe down to cities. Plain HTML/CSS/JS for GitHub Pages; works offline once opened.

## Use
- **World** is a globe: drag to spin, pinch to zoom. Tap a continent (or a country on the Countries tab) to name it, tap again to step in.
- Levels: World → Continent → Country → Region → Cities. The back arrow steps out. Search (top right) jumps anywhere.
- Bottom sheet: the sets for this level (Continents/Countries, Countries/Capitals, States-Provinces-etc./Cities, Cities), **Click** and **Type** quizzes, options, and the list (drag the sheet up).
- Options: **Outlines** on/off (off hides the lines between the places asked, and hides city dots), **Tries** 3 or 1, **Places** 10/25/50/All (cities only, biggest first).
- Colours: white = right first time (green for city dots), yellow second, orange third, red missed. Best score per quiz + options shows on the button.

## Files
- `index.html`, `style.css`, `app.js` – the app (sections listed at the top of app.js).
- `lib/d3.min.js` – d3 v7 (projection/drawing maths only).
- `data/world.json` – all countries + coarse borders; `data/places.json` – regions and 7,342 places; `data/c0..c5.json` – full-detail borders per continent (Africa, Asia, Europe, North America, Oceania, South America), loaded when first opened.
- `sw.js` – offline cache. **Raise `VERSION` after changing any file.**
- `_tools/` – not uploaded: `Build-Data.ps1` + `OrbisBuild.cs` (rebuild data from the Natural Earth files kept in `KKTEST\MP\_geo-source`), `Serve.ps1` (local test server on port 8768, launch config "orbis-web"), `Make-Icons.ps1`.

## How the map data works
Borders come from Natural Earth 1:10m states/provinces (public domain), the same source MapTap uses. Countries are merged from their regions, and every shared border is stored once (like TopoJSON) with a detail level per point, so any zoom is drawn from one copy and neighbours always line up. The app draws an orthographic (globe) projection everywhere, so shapes are true at every level.

Far parts get framed boxes in the country view: USA (Alaska, Hawaii), Spain (Canaries), Portugal (Azores, Madeira), Ecuador (Galápagos) – set in `InsetBoxes` / `BoxOverride` in OrbisBuild.cs.

## Upload
Upload everything except `_tools` (and this README if you like) to the repo root, GitHub Pages on main / root. Batches of ~13 files at a time on the GitHub upload page.
