# Orbis

Phone geography quizzes from the globe down to cities. Plain HTML/CSS/JS for GitHub Pages; works offline once opened.

## Use
- **World** is a globe: drag to spin, pinch to zoom. Tap a continent (or a country on the Countries tab) to name it, tap again to step in.
- Levels: World → Continent → Country → Region → Cities. The back arrow steps out. Search (top right) jumps anywhere.
- Bottom sheet: the sets for this level (Continents/Countries, Countries/Capitals, States-Provinces-etc./Cities, Cities), **Click** and **Type** quizzes, options, and the list (drag the sheet up).
- Options: **Outlines** on/off (off hides the lines between the places asked, and hides city dots), **Tries** 3 or 1, **Places** 10/25/50/All (cities only, biggest first).
- Colours: white = right first time (green for city dots), yellow second, orange third, red missed. Best score per quiz + options shows on the button.

## Today (MapTap study)
- **Today** gives a daily mix sized to 10, 20 or 30 minutes: reviews that are due, places missed in MapTap, and new places in small neighbourhoods. You tap a bare satellite globe and see the distance, points and country outline.
- **Points** use MapTap's published rules: 100 within 22 km, about 95 at 250 km, 81 at 1,000 km.
- **Spacing** is FSRS-5 with its default weights, aiming for 85% remembered, longest gap 180 days. Within 110 km = easy, 250 km = known, 600 km = shaky, farther = missed (comes back in the same session).
- **Guess / Sure** replace a confirm button. A close Guess comes back tomorrow and never counts as known. No gap is longer than 3 days until a place was right and Sure on two different days, and the next gap is at most 3 weeks (MapTap scores included, since one can be luck).
- **MapTap sync** uses the official API (https://maptap.gg/api) with the player's own key: first time the 1,000 weakest places, later what was played in the two weeks before the last sync (repeats ignored), plus the daily game of today and yesterday. Read-only. The key is kept in this browser's storage and is left out of backups. **Never put a key in this repo.** MapTap's terms ban scraping, so nothing else is read from the site.
- Synced places Orbis did not have join the map, search, city lists and quizzes on that device (`addExtras` in learn.js). Their population is looked up once by name (Open-Meteo geocoding, GeoNames data, no key) so they rank among the other cities; places with no figure come last and show under Places: All. Near-identical names at the same spot are merged with the built-in place.
- **Daily guesses**: every round of the player's MapTap daily games is kept (`guesses.js`). Past games are read once, one request every 1.3 s, until 45 days in a row have no game; the line under Sync shows progress and it resumes after a pause. Today lists the latest daily game, with arrows and a calendar for earlier days; each place opens all guesses there as numbered pins with a timeline. A country's stats page does the same for the whole country. Practice taps are not included.
- **MapTap friends** are MapTap nicknames (up to 10, 30 days each, read with the player's own key). Averages show in the MapTap friends card in Stats (also reached from Today), pins on every daily game shown in Today (days older than a month are read when opened). Today's game is not read before the player has played it.
- **Settings** (button beside Done in Today) holds minutes a day, the MapTap account and backup.
- After a Click or Type quiz, a missed place can be opened on the map (`peekMiss`), or only the missed ones practised (`startQuiz(mode, only)`); practice rounds save no score.
- A city's name on the map shows its number of daily guesses and opens them (`guessesAt`).
- A MapTap result counts as a review. **Type in a game** does the same by hand.
- **Satellite** is a tab of every continent, country and region (`drawSat`, `satNames` in app.js): the NASA picture with everything around the place dimmed, and names. Tapping a country or region there steps in. It shows the places of Cities (or Capitals) and its scores are saved under that name (`baseSet`). Its **Tap quiz** asks them on the bare globe; only misses and guesses go into the reviews.

## Friends and quizzes together
- Pick a nickname in Today to join. Friends are added by code or link. A friend's page shows their globe, compares it with yours, and lists what you played. **Quiz together** opens the map: pick any place, then Versus (same quiz, each in their own time), Coop (take turns), Race (type it first), Borders (grow by naming neighbours) or Your pick (choose for each other, three lives). **Play together** is a ten-place satellite quiz. Up to eight people. What is shared: [privacy.html](privacy.html).
- Runs on Supabase (free plan). Progress stays on the phone; the server holds a small copy. Without a nickname nothing is loaded or sent, and without the server the rest of Orbis works as always.
- `live.js` holds the line to it, and `play.js` (friend quizzes) builds on that. The address and publishable key in it are public by design; the database's own rules decide who sees what. **Never put a secret key in this repo.**
- In a quiz nobody is in charge: every phone makes the same quiz from a short note, hears every answer, and the score follows from the answers. So anyone can drop out, lose the line, or come back.

## Files
- `live.js`, `live.css`, `privacy.html` - friends and the satellite quiz together. `play.js`, `play.css` - the friend page and the friend quizzes. `lib/supabase.js` - supabase-js 2.121.0 (MIT), loaded only with a nickname. Kept apart in `orbis.live.v1` and `orbis.live.auth`, never in a backup.
- `index.html`, `style.css`, `app.js` – the app (sections listed at the top of app.js).
- `sat.js` – satellite globe (WebGL) using NASA Blue Marble tiles from NASA EOSDIS GIBS (public domain), kept offline once seen.
- `learn.js` – scheduler, MapTap sync, choosing what to study. `study.js` – Today, tap practice, backup screens.
- `guesses.js` - daily-guess history, past-games reader, friends, history view. Saved apart in `orbis.guess.v1`.
- `stats.js` – stats page (chart button in the sheet). History it needs is recorded in learn.js: `ans` (first tries), `snap` (places known per day), `daily` (MapTap scores, filled from past games by guesses.js). Tap spots: `g` on a card (Orbis taps) and `gs`/`gk`/`gd` on a MapTap entry (daily games only, checked against MapTap's own distance).
- `themes.js`, `themes.css`, `themes/` - the Old atlas and Classroom themes (Settings, Theme). The paper pictures are made by `_tools/Make-Paper.ps1`. Lettering is loaded from Google Fonts (all SIL Open Font License) the first time a theme is used, then kept for offline use.
- `lib/d3.min.js` – d3 v7 (projection/drawing maths only).
- `data/world.json` – all countries + coarse borders; `data/places.json` – regions and 7,344 places; `data/b0..b6.json` – full-detail borders per continent (Africa, Asia, Europe, North America, Oceania, South America, Antarctica), loaded when first opened. (Before orbis-23 these were `c0..c5.json`.)
- `sw.js` – offline cache. **Raise `VERSION` after changing any file.**
- `_tools/` – not uploaded: `region-order.txt` (the position every region has had since orbis-22; saved scores depend on it, never edit or regenerate it), `Build-Data.ps1` + `OrbisBuild.cs` (rebuild data from the Natural Earth files kept in `KKTEST\MP\_geo-source`), `Serve.ps1` (local test server on port 8768, launch config "orbis-web"), `Make-Icons.ps1`.

## How the map data works
Borders come from Natural Earth 1:10m states/provinces (public domain), the same source MapTap uses. Countries are merged from their regions, and every shared border is stored once (like TopoJSON) with a detail level per point, so any zoom is drawn from one copy and neighbours always line up. The app draws an orthographic (globe) projection everywhere, so shapes are true at every level.

Far parts get framed boxes in the country view: USA (Alaska, Hawaii), Spain (Canaries), Portugal (Azores, Madeira), Ecuador (Galápagos) – set in `InsetBoxes` / `BoxOverride` in OrbisBuild.cs.

**Where Orbis differs from Natural Earth** (tables at the top of OrbisBuild.cs): `OwnPage` = faraway parts get their own page on the continent they are in (French Guiana, Martinique, Guadeloupe, Réunion, Mayotte, Caribbean Netherlands, Tokelau, Bouvet Island); `Belongs` = Somaliland in Somalia, Northern Cyprus in Cyprus, Crimea and Sevastopol in Ukraine, and all of Western Sahara south of 27°40' N in Western Sahara (`Cuts` splits the two Moroccan regions that cross it); `Capitals`, `AddCities`, `Renamed` (the old name stays as `idName`, which saved progress is filed under), `CountryAlso` / `CityAlso` = everyday names; `RegionNames` = English region names; `NotAsked` = slivers that are drawn but never asked; `Doubtful` = hamlets with a namesake's population and second copies of a city, hidden (flag 4) unless the player's own data has them; `PopFix` = corrected sizes. The build report says REGION ORDER BROKEN if saved scores would move.

Other far islands stay with their country: the map can be moved to them (`reach` in app.js) and springs back beyond, but quizzes ask only what is in the opening view (`quizItems`). Territories are grey, can be tapped and opened, and are never asked.

## Upload
Upload everything except `_tools` (and this README if you like) to the repo root, GitHub Pages on main / root. Batches of ~13 files at a time on the GitHub upload page.
