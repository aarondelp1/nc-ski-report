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
    region: "nc",
    route: "boone",
    onTheSnow: "north-carolina/sugar-mountain-resort",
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
    region: "nc",
    route: "boone",
    onTheSnow: "north-carolina/ski-beech-mountain-resort",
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
    region: "nc",
    route: "boone",
    onTheSnow: "north-carolina/appalachian-ski-mtn",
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
    region: "nc",
    route: "west",
    onTheSnow: "north-carolina/wolf-ridge-ski-resort",
  },
  {
    id: "cataloochee",
    name: "Cataloochee",
    town: "Maggie Valley",
    lat: 35.563,
    lon: -83.09,
    summitFt: 5400,
    drives: { Raleigh: "about 4h 15m", Annapolis: "about 8h" },
    reportUrl: "https://cataloochee.com/",
    region: "nc",
    route: "west",
    onTheSnow: "north-carolina/cataloochee-ski-area",
  },
  {
    id: "massanutten",
    name: "Massanutten",
    town: "McGaheysville, VA",
    lat: 38.409,
    lon: -78.745,
    summitFt: 2925,
    drives: { Raleigh: "about 4h 15m", Annapolis: "about 2h 45m" },
    reportUrl: "https://www.massresort.com/",
    region: "other",
    onTheSnow: "virginia/massanutten",
  },
  {
    id: "winterplace",
    name: "Winterplace",
    town: "Ghent, WV",
    lat: 37.581,
    lon: -81.113,
    summitFt: 3600,
    drives: { Raleigh: "about 3h 45m", Annapolis: "about 6h" },
    reportUrl: "https://www.winterplace.com/",
    region: "other",
    onTheSnow: "west-virginia/winterplace-ski-resort",
  },
  {
    id: "snowshoe",
    name: "Snowshoe",
    town: "Snowshoe, WV",
    lat: 38.409,
    lon: -79.994,
    summitFt: 4848,
    drives: { Raleigh: "about 6h", Annapolis: "about 5h 30m" },
    reportUrl: "https://www.snowshoemtn.com/",
    region: "other",
    onTheSnow: "west-virginia/snowshoe-mountain-resort",
  },
  {
    id: "timberline",
    name: "Timberline",
    town: "Davis, WV",
    lat: 39.044,
    lon: -79.41,
    summitFt: 4268,
    drives: { Raleigh: "about 6h 15m", Annapolis: "about 4h" },
    reportUrl: "https://www.timberlinemountain.com/",
    region: "other",
    onTheSnow: "west-virginia/timberline-four-seasons",
  },
];

// Spots along the drive from Raleigh, with the hours (local) you'd pass them
// on a 4am start. Used to warn about snow, freezing rain and black ice.
const RALEIGH = { name: "Raleigh", lat: 35.78, lon: -78.64, from: 4, to: 6 };
const STATESVILLE = { name: "I-40 near Statesville", lat: 35.78, lon: -80.89, from: 5, to: 8 };
export const ROUTES = {
  boone: [RALEIGH, STATESVILLE, { name: "US-421 climb to Boone", lat: 36.23, lon: -81.51, from: 6, to: 9 }],
  west: [RALEIGH, STATESVILLE, { name: "I-40 Old Fort grade", lat: 35.62, lon: -82.2, from: 6, to: 9 }],
};

export const REGIONS = { nc: "North Carolina", other: "Virginia & West Virginia" };

export const onTheSnowUrl = (path) => `https://www.onthesnow.com/${path}/skireport`;
