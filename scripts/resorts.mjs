// The resorts the report covers. Coordinates are near each summit so the
// forecast reflects ski-area elevation rather than the valley below.
// Drive times are rough estimates without traffic or snow. Add another
// starting point by adding a key to every resort's drives.
export const RESORTS = [
  {
    id: "sugar",
    name: "Sugar Mountain",
    town: "Banner Elk",
    lat: 36.1286,
    lon: -81.8636,
    summitFt: 5300,
    drives: { Raleigh: "about 3h 45m", Annapolis: "about 7h 45m" },
    reportUrl: "https://www.skisugar.com/",
    onTheSnow: "sugar-mountain-resort",
  },
  {
    id: "beech",
    name: "Beech Mountain",
    town: "Beech Mountain",
    lat: 36.1878,
    lon: -81.8798,
    summitFt: 5506,
    drives: { Raleigh: "about 3h 45m", Annapolis: "about 8h" },
    reportUrl: "https://www.beechmountainresort.com/",
    onTheSnow: "ski-beech-mountain-resort",
  },
  {
    id: "appski",
    name: "Appalachian Ski Mtn",
    town: "Blowing Rock",
    lat: 36.1745,
    lon: -81.663,
    summitFt: 4000,
    drives: { Raleigh: "about 3h 30m", Annapolis: "about 7h 30m" },
    reportUrl: "https://appskimtn.com/",
    onTheSnow: "appalachian-ski-mtn",
  },
  {
    id: "hatley",
    name: "Hatley Pointe",
    town: "Mars Hill",
    lat: 36.004,
    lon: -82.497,
    summitFt: 4700,
    drives: { Raleigh: "about 4h 15m", Annapolis: "about 7h 30m" },
    reportUrl: "https://hatleypointe.com/slope-report/",
    onTheSnow: "wolf-ridge-ski-resort",
  },
];

export const onTheSnowUrl = (slug) =>
  `https://www.onthesnow.com/north-carolina/${slug}/skireport`;
