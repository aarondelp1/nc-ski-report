// Fetches forecasts and resort conditions, then writes site/data.json.
// Runs on a schedule in GitHub Actions. Usage: node scripts/update.mjs
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { RESORTS, REGIONS, onTheSnowUrl } from "./resorts.mjs";
import {
  SETTINGS, localParts, hourlyFromGrid, summarizeDays, scoreDay,
  parseOnTheSnow, parseOfficial, mergeConditions, htmlToText,
} from "./lib.mjs";

const OUT = new URL("../site/data.json", import.meta.url);
const DEBUG_DIR = new URL("../debug/", import.meta.url);
const NWS_UA = "nc-ski-report (https://github.com/aarondelp1/nc-ski-report)";
const BROWSER_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, { json = false, ua = BROWSER_UA, tries = 3 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": ua,
          Accept: json ? "application/geo+json, application/json" : "text/html,*/*",
        },
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return json ? await res.json() : await res.text();
    } catch (e) {
      lastErr = e;
      await sleep(2000 * (i + 1));
    }
  }
  throw lastErr;
}

async function saveDebug(name, html) {
  try {
    await mkdir(DEBUG_DIR, { recursive: true });
    await writeFile(new URL(name + ".txt", DEBUG_DIR), htmlToText(html).slice(0, 40000));
  } catch {}
}

async function forecastFor(resort, todayDate) {
  const point = await get(`https://api.weather.gov/points/${resort.lat},${resort.lon}`, { json: true, ua: NWS_UA });
  const { forecastGridData, forecast } = point.properties;
  const [grid, text] = await Promise.all([
    get(forecastGridData, { json: true, ua: NWS_UA }),
    get(forecast, { json: true, ua: NWS_UA }).catch(() => null),
  ]);
  const rows = hourlyFromGrid(grid);
  const days = summarizeDays(rows, text?.properties?.periods || [], todayDate);
  return { updated: grid.properties?.updateTime || new Date().toISOString(), days };
}

async function conditionsFor(resort, todayDate) {
  const [otsHtml, offHtml] = await Promise.all([
    get(onTheSnowUrl(resort.onTheSnow)).catch((e) => ({ error: e.message })),
    get(resort.reportUrl).catch((e) => ({ error: e.message })),
  ]);
  const errors = [];
  let ots = null, official = null;
  if (typeof otsHtml === "string") {
    await saveDebug(`${resort.id}-onthesnow`, otsHtml);
    ots = parseOnTheSnow(otsHtml, todayDate);
  } else errors.push(`OnTheSnow: ${otsHtml.error}`);
  if (typeof offHtml === "string") {
    await saveDebug(`${resort.id}-official`, offHtml);
    official = parseOfficial(offHtml);
  } else errors.push(`resort site: ${offHtml.error}`);
  return { conditions: mergeConditions(ots, official, todayDate), errors };
}

async function main() {
  const now = Date.now();
  const todayDate = localParts(now).date;
  let previous = null;
  try { previous = JSON.parse(await readFile(OUT, "utf8")); } catch {}

  const resorts = [];
  for (const r of RESORTS) {
    const prev = previous?.resorts?.find((p) => p.id === r.id);
    const entry = {
      id: r.id, name: r.name, town: r.town, summitFt: r.summitFt, region: r.region,
      drives: r.drives,
      reportUrl: r.reportUrl, onTheSnowUrl: onTheSnowUrl(r.onTheSnow),
      errors: [],
    };

    try {
      entry.forecast = await forecastFor(r, todayDate);
    } catch (e) {
      entry.errors.push(`forecast: ${e.message}`);
      // keep the last good forecast rather than showing nothing
      if (prev?.forecast) entry.forecast = { ...prev.forecast, days: prev.forecast.days.filter((d) => d.date >= todayDate), fromPreviousRun: true };
    }

    try {
      const { conditions, errors } = await conditionsFor(r, todayDate);
      entry.conditions = conditions;
      entry.errors.push(...errors);
      if (!conditions.found && prev?.conditions?.found) {
        entry.conditions = { ...prev.conditions, fromPreviousRun: true };
      }
    } catch (e) {
      entry.errors.push(`conditions: ${e.message}`);
      if (prev?.conditions) entry.conditions = { ...prev.conditions, fromPreviousRun: true };
    }

    for (const d of entry.forecast?.days || []) Object.assign(d, scoreDay(d, entry.conditions));
    resorts.push(entry);
    console.log(`${r.name}: ${entry.forecast?.days?.length ?? 0} days, conditions ${JSON.stringify(entry.conditions)}`);
    if (entry.errors.length) console.log(`  problems: ${entry.errors.join("; ")}`);
  }

  // Snow alerts: any day with real natural snow in the forecast
  const snowAlerts = [];
  for (const r of resorts) {
    for (const d of r.forecast?.days || []) {
      if (d.snowDayIn >= SETTINGS.snowAlertInches) snowAlerts.push({ resort: r.name, date: d.date, inches: d.snowDayIn });
    }
  }

  // Best upcoming day in each region (skip today after 9am, you'd be late)
  const startDate = localParts(now).hour >= 9 ? localParts(now + 86400000).date : todayDate;
  const bestByRegion = {};
  for (const r of resorts) {
    for (const d of r.forecast?.days || []) {
      if (d.date < startDate || d.label === "Closed") continue;
      const cur = bestByRegion[r.region];
      if (!cur || d.score > cur.score) bestByRegion[r.region] = { resortId: r.id, resort: r.name, date: d.date, score: d.score, label: d.label, reasons: d.reasons };
    }
  }
  const best = bestByRegion.nc || null;

  const data = { generatedAt: new Date(now).toISOString(), settings: SETTINGS, regions: REGIONS, best, bestByRegion, snowAlerts, resorts };
  await mkdir(new URL("../site/", import.meta.url), { recursive: true });
  await writeFile(OUT, JSON.stringify(data, null, 2) + "\n");
  console.log(`wrote site/data.json, best day: ${best ? `${best.resort} ${best.date} (${best.score})` : "none"}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
