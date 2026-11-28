# nc-ski-report

A phone-friendly page that answers one question: **is it worth taking a day off to drive up and ski?**

It covers Sugar Mountain, Beech Mountain, Appalachian Ski Mountain and Hatley Pointe, and shows:

- **Snow in the forecast** for the next week at each resort (National Weather Service)
- **Snowmaking weather**: overnight hours cold and dry enough for the resorts to make snow (wet-bulb temperature at or below 28°F)
- **Current conditions**: runs and lifts open, base depth, surface (OnTheSnow plus each resort's own site)
- **A score for each day** and the single best day to go

## How it works

- `scripts/update.mjs` fetches the data and writes `site/data.json`.
- `.github/workflows/update.yml` runs it about every 3 hours, saves the data, and publishes `site/` with GitHub Pages.
- `site/index.html` is the page. Add it to your iPhone home screen (Share, then Add to Home Screen) and it opens like an app.

## Tuning

Thresholds live in `SETTINGS` at the top of `scripts/lib.mjs`, and the scoring is in `scoreDay()` in the same file. Resorts and their coordinates are in `scripts/resorts.mjs`.

Resort websites change their layout from time to time. Each run saves the text it read to `debug/`, which makes it easy to see what broke and fix the parser.

## Run it yourself

```
npm test          # unit tests
npm run sample    # full run with fake data, no internet needed
npm run update    # real run
```
