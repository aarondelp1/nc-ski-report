// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import {
  durationHours, expandLayer, wetBulbC, hourlyFromGrid, summarizeDays, scoreDay,
  parseOnTheSnow, parseOfficial, mergeConditions, monthDayToDate, localParts,
} from "../scripts/lib.mjs";
import { fakeGrid } from "./fixtures.mjs";

test("durations", () => {
  assert.equal(durationHours("PT6H"), 6);
  assert.equal(durationHours("P1D"), 24);
  assert.equal(durationHours("P1DT12H"), 36);
});

test("amount layers split across hours", () => {
  const m = expandLayer({ uom: "wmoUnit:mm", values: [{ validTime: "2026-11-28T00:00:00+00:00/PT6H", value: 60 }] }, "amount", (v) => v);
  assert.equal(m.size, 6);
  assert.equal([...m.values()].reduce((a, b) => a + b, 0), 60);
});

test("wet bulb is at or below air temp", () => {
  const wb = wetBulbC(0, 60);
  assert.ok(wb < 0 && wb > -5, `got ${wb}`);
});

test("local time conversion", () => {
  assert.deepEqual(localParts(Date.parse("2026-11-28T05:00:00Z")), { date: "2026-11-28", hour: 0 });
});

test("forecast summary and scoring", () => {
  const rows = hourlyFromGrid(fakeGrid());
  const days = summarizeDays(rows, [], "2026-11-28");
  assert.ok(days.length >= 6);
  const d3 = days.find((d) => d.date === "2026-11-30");
  assert.equal(d3.snowDayIn, 4);
  const d4 = days.find((d) => d.date === "2026-12-01");
  assert.ok(d4.freshIn >= 3.5, `fresh ${d4.freshIn}`);
  assert.ok(d4.snowmakingHrs > 5);
  const s = scoreDay(d4, { status: "open", runsOpen: 10, runsTotal: 20, baseIn: 30 });
  assert.ok(s.score >= 70, JSON.stringify(s));
  assert.equal(s.label, "Go");
  const closed = scoreDay(d4, { status: "closed" });
  assert.equal(closed.label, "Closed");
});

const OTS_SAMPLE = `<html><body><h1>Sugar Mountain Resort Snow Report</h1>
<p>Snow Report Last Updated: Nov 22. The Sugar Mountain Resort snow report for Nov 22 is a 13&quot; base depth with 1 of 7 lifts open.</p>
<div><span>Base</span><span>4,100'</span><span>13"</span></div>
<div><span>Summit</span><span>5,300'</span><span>35"</span></div>
<div>Machine Groomed</div>
<div><span>Lifts Open</span><span>1 / 7</span></div>
<div><span>Runs Open</span><span>4 / 20</span></div></body></html>`;

test("OnTheSnow parser", () => {
  const c = parseOnTheSnow(OTS_SAMPLE, "2026-11-23");
  assert.equal(c.updated, "2026-11-22");
  assert.equal(c.baseIn, 13);
  assert.equal(c.summitIn, 35);
  assert.equal(c.liftsOpen, 1);
  assert.equal(c.liftsTotal, 7);
  assert.equal(c.runsOpen, 4);
  assert.equal(c.runsTotal, 20);
  assert.equal(c.surface, "Machine Groomed");
  assert.equal(c.status, "open");
});

test("OnTheSnow closed page", () => {
  const c = parseOnTheSnow("<p>Closed·Hatley Pointe is closed for the season. Projected reopening: Dec 26.</p>", "2026-11-28");
  assert.equal(c.status, "closed");
  assert.equal(c.projectedOpening, "Dec 26");
});

test("Sugar homepage parser", () => {
  const html = `<table><tr><td>NUMBER OF LIFTS OPEN</td></tr><tr><td>3 (MAP)</td></tr><tr><td>NUMBER OF SLOPES OPEN</td></tr><tr><td>7 (MAP)</td></tr><tr><td>SNOWFALL LAST STORM</td></tr><tr><td>5″ (3-17-2026)</td></tr></table>`;
  const c = parseOfficial(html);
  assert.equal(c.liftsOpen, 3);
  assert.equal(c.runsOpen, 7);
  assert.equal(c.lastStorm, '5" on 3-17-2026');
});

test("merge prefers fresh OnTheSnow, falls back to resort site", () => {
  const ots = parseOnTheSnow(OTS_SAMPLE, "2026-11-28");
  const official = { source: "resort site", liftsOpen: 3, runsOpen: 7 };
  const m = mergeConditions(ots, official, "2026-11-28"); // OTS is 6 days old
  assert.equal(m.runsOpen, 7);
  assert.equal(m.runsTotal, 20);
  assert.equal(m.source, "resort site");
  assert.equal(m.stale, false);
});

test("month-day year inference", () => {
  assert.equal(monthDayToDate("Dec 26", "2026-11-28"), "2025-12-26");
  assert.equal(monthDayToDate("Mar 16", "2026-11-28"), "2026-03-16");
});

test("real pages read correctly", async () => {
  const { readFile } = await import("node:fs/promises");
  const txt = (f) => readFile(new URL(`./pages/${f}.txt`, import.meta.url), "utf8");
  // saved page text from the first live run (Nov 29, 2026)
  const wrap = (t) => "<p>" + t.split("\n").join("</p><p>") + "</p>";
  const ots = parseOnTheSnow(wrap(await txt("sugar-onthesnow")), "2026-11-29");
  assert.equal(ots.baseIn, 6);
  assert.equal(ots.summitIn, 18);
  assert.equal(ots.runsOpen, 4);
  assert.equal(ots.surface, undefined);
  assert.equal(ots.projectedOpening, "Nov 15");
  const off = parseOfficial(wrap(await txt("sugar-official")));
  assert.equal(off.liftsOpen, 1);
  assert.equal(off.runsOpen, 4);
  assert.equal(off.baseIn, 6);
  assert.equal(off.new24In, 2);
  assert.equal(off.surface, "Loose Granular");
  assert.match(off.note, /Thin spots/);
  const beech = parseOfficial(wrap(await txt("beech-official")));
  assert.match(beech.note, /December 4/);
  const hatley = parseOfficial(wrap(await txt("hatley-official")));
  assert.match(hatley.note, /Snowmaking is underway/);
});

test("OnTheSnow ignores surfaces mentioned in ads", () => {
  const html = "<p>Snow depth</p><p>Base</p><p>4,660'</p><p>6\"</p><p>Lifts Open</p><p>2 / 5</p><p>Powder Alerts</p><p>16 Resorts, Endless Powder: Discover Utah</p>";
  assert.equal(parseOnTheSnow(html, "2026-11-29").surface, undefined);
});

test("resort notes skip old seasons", () => {
  const html = "<p>2024-2025 OPENING DAY SATURDAY, DEC. 14TH! See you on the slopes soon everyone.</p>";
  assert.equal(parseOfficial(html).note, undefined);
});

test("zero runs open after opening means closed for now", () => {
  const ots = { source: "OnTheSnow", updated: "2026-12-10", runsOpen: 0, runsTotal: 20 };
  const m = mergeConditions(ots, { source: "resort site" }, "2026-12-11");
  assert.equal(m.status, "closed");
  assert.equal(m.temporarily, true);
});

test("fresh snow counts less on a thin base", async () => {
  const { baseCredit } = await import("../scripts/lib.mjs");
  assert.equal(baseCredit(6), 0.25);
  assert.equal(baseCredit(12), 0.5);
  assert.equal(baseCredit(40), 1);
  assert.equal(baseCredit(0), 0.2);
  assert.equal(baseCredit(null), 0.5);
  const day = { freshIn: 4, snowDuringSkiIn: 0, snowmakingHrs3Nights: 0, hiF: 30, rainHours: 0, maxGustMph: 10 };
  const thin = scoreDay(day, { status: "open", runsOpen: 5, runsTotal: 20, baseIn: 6 });
  const deep = scoreDay(day, { status: "open", runsOpen: 5, runsTotal: 20, baseIn: 40 });
  assert.ok(deep.score - thin.score >= 25, `${thin.score} vs ${deep.score}`);
  assert.match(thin.reasons[0], /counted at 25%/);
});

test("OnTheSnow layout from Dec 2026", async () => {
  const { readFile } = await import("node:fs/promises");
  const wrap = (t) => "<p>" + t.split("\n").join("</p><p>") + "</p>";
  const page = async (f) => wrap(await readFile(new URL(`./pages/${f}.txt`, import.meta.url), "utf8"));
  const h = parseOnTheSnow(await page("hatley-onthesnow-2026-12"), "2026-12-19");
  assert.equal(h.status, "open");
  assert.equal(h.runsOpen, 8);
  assert.equal(h.runsTotal, 21);
  assert.equal(h.liftsOpen, 4);
  assert.equal(h.liftsTotal, 4);
  assert.equal(h.baseIn, 24);
  assert.equal(h.summitIn, 36);
  assert.equal(h.new24In, 2);
  assert.equal(h.surface, "Machine Groomed");
  assert.equal(h.updated, "2026-12-18");
  const s = parseOnTheSnow(await page("snowshoe-onthesnow-2026-12"), "2026-12-19");
  assert.equal(s.status, "open");
  assert.equal(s.baseIn, 42);
  assert.equal(s.summitIn, undefined);
  assert.ok(s.runsOpen > 0);
  const t = parseOnTheSnow(await page("timberline-onthesnow-2026-12"), "2026-12-19");
  assert.equal(t.status, "closed");
});

test("a normal good day with no new snow scores Good", () => {
  // Hatley Pointe, Jan 1 2027: 24" base, 13/21 open, sunny, 44F, no new snow
  const day = { freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs3Nights: 14, hiF: 44, rainHours: 0, maxGustMph: 8, forecast: "Mostly Sunny" };
  const s = scoreDay(day, { status: "open", runsOpen: 13, runsTotal: 21, baseIn: 24 });
  assert.equal(s.label, "Good", JSON.stringify(s));
  const powder = scoreDay({ ...day, freshIn: 5, hiF: 28 }, { status: "open", runsOpen: 13, runsTotal: 21, baseIn: 24 });
  assert.equal(powder.label, "Go", JSON.stringify(powder));
  const rainy = scoreDay({ ...day, rainHours: 5, forecast: "Rain" }, { status: "open", runsOpen: 13, runsTotal: 21, baseIn: 24 });
  assert.ok(rainy.score < 35, JSON.stringify(rainy));
});

test("refreeze, freezing rain and morning road snow", () => {
  const c = { status: "open", runsOpen: 15, runsTotal: 20, baseIn: 30 };
  const nice = { freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs: 0, snowmakingHrs3Nights: 10, hiF: 38, loF: 24, prevHiF: 40, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 10, forecast: "Sunny" };
  const base = scoreDay(nice, c);
  // a 52 degree day, then 24 overnight with no snowmaking: firm/icy morning
  const refreeze = scoreDay({ ...nice, prevHiF: 52 }, c);
  assert.equal(base.score - refreeze.score, 5); // warm day then freeze: mostly groomed out
  assert.ok(refreeze.flags.includes("icy"));
  // same, but 12 hrs of snowmaking overnight covers much of it
  const covered = scoreDay({ ...nice, prevHiF: 52, snowmakingHrs: 12 }, c);
  assert.ok(covered.score > refreeze.score && covered.score < base.score + 1);
  assert.match(covered.reasons.join(" "), /snowmaking overnight should help/);
  // rain yesterday then a hard freeze is worse than a warm day
  const rainFreeze = scoreDay({ ...nice, rainBeforeHours: 5 }, c);
  assert.ok(rainFreeze.score < refreeze.score);
  // freezing rain: avoid
  const ice = scoreDay({ ...nice, iceHours: 3 }, c);
  assert.ok(ice.score < 55 && ice.flags.includes("ice"), JSON.stringify(ice));
  // snow falling on the drive up
  const roads = scoreDay({ ...nice, driveSnowIn: 3 }, c);
  assert.ok(roads.flags.includes("roads"));
});

test("rain, freezing rain and snow are told apart", () => {
  const t0 = Date.parse("2026-12-10T05:00:00Z"); // local midnight
  const rows = [];
  for (let h = 0; h < 72; h++) {
    const day = Math.floor(h / 24), hr = h % 24;
    let tempF = 36, precipIn = 0, snowIn = 0;
    if (day === 1 && hr >= 10 && hr < 16) { precipIn = 0.05; tempF = 40; } // rain on day 2
    if (day === 2 && hr >= 5 && hr < 8) { precipIn = 0.03; tempF = 31; } // freezing rain day 3 morning
    rows.push({ t: t0 + h * 3600e3, date: `2026-12-1${day}`, hour: hr, tempF, wetBulbF: tempF - 2, snowIn, precipIn, gustMph: 5, pop: null });
  }
  const days = summarizeDays(rows, [], "2026-12-10");
  const d2 = days.find((d) => d.date === "2026-12-11");
  const d3 = days.find((d) => d.date === "2026-12-12");
  assert.equal(d2.rainHours, 4); // ski window is 9am to 2pm
  assert.equal(d3.iceHours, 3);
  assert.equal(d3.rainBeforeHours, 6);
});

test("written forecast catches light rain", () => {
  const c = { status: "open", runsOpen: 15, runsTotal: 20, baseIn: 30 };
  const d = { freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs: 5, snowmakingHrs3Nights: 10, hiF: 40, loF: 30, prevHiF: 40, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 10 };
  const sunny = scoreDay({ ...d, forecast: "Sunny" }, c).score;
  assert.ok(sunny - scoreDay({ ...d, forecast: "Rain Showers Likely" }, c).score >= 30);
  assert.ok(scoreDay({ ...d, forecast: "Chance Light Rain" }, c).score < sunny - 15);
  assert.ok(scoreDay({ ...d, forecast: "Slight Chance Rain Showers then Mostly Cloudy" }, c).score < sunny);
  assert.equal(scoreDay({ ...d, forecast: "Snow Showers" }, c).flags.includes("rain"), false);
  assert.ok(scoreDay({ ...d, forecast: "Freezing Rain Likely" }, c).flags.includes("ice"));
});

test("road spots: snow, freezing rain and black ice on the drive", async () => {
  const { checkRoadSpot } = await import("../scripts/lib.mjs");
  const t0 = Date.parse("2026-12-10T05:00:00Z");
  const mk = (fn) => Array.from({ length: 48 }, (_, h) => ({ t: t0 + h * 3600e3, date: h < 24 ? "2026-12-10" : "2026-12-11", hour: h % 24, snowIn: 0, precipIn: 0, tempF: 40, ...fn(h % 24, Math.floor(h / 24)) }));
  // rain in the evening, then 29F at 6am next morning: black ice
  const black = checkRoadSpot(mk((hr, d) => (d === 0 && hr >= 18 && hr < 22 ? { precipIn: 0.05, tempF: 38 } : d === 1 && hr < 9 ? { tempF: 29 } : {})), "2026-12-11", 6, 9);
  assert.equal(black.blackIce, true);
  const snow = checkRoadSpot(mk((hr, d) => (d === 1 && hr >= 5 && hr < 8 ? { snowIn: 0.5, precipIn: 0.05, tempF: 28 } : {})), "2026-12-11", 5, 8);
  assert.equal(snow.snowIn, 1.5);
  assert.equal(snow.iceHours, 0);
  const ice = checkRoadSpot(mk((hr, d) => (d === 1 && hr >= 6 && hr < 8 ? { precipIn: 0.04, tempF: 31 } : {})), "2026-12-11", 6, 9);
  assert.equal(ice.iceHours, 2);
  const clear = checkRoadSpot(mk(() => ({})), "2026-12-11", 6, 9);
  assert.deepEqual(clear, { iceHours: 0, snowIn: 0, blackIce: false });
});

test("road warnings lower the score once", () => {
  const c = { status: "open", runsOpen: 15, runsTotal: 20, baseIn: 30 };
  const d = { freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs: 5, snowmakingHrs3Nights: 10, hiF: 38, loF: 30, prevHiF: 38, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 10, forecast: "Sunny" };
  const base = scoreDay(d, c).score;
  const bad = scoreDay({ ...d, road: { ice: [], snow: { "I-40 near Statesville": 2 }, blackIce: ["Raleigh"] } }, c);
  assert.equal(base - bad.score, 12);
  assert.match(bad.reasons.join(" "), /black ice near Raleigh/);
  const iced = scoreDay({ ...d, road: { ice: ["US-421 climb to Boone"], snow: {}, blackIce: [] } }, c);
  assert.ok(iced.flags.includes("ice") && base - iced.score === 30);
});

test("holiday weekends", async () => {
  const { holidayName } = await import("../scripts/lib.mjs");
  assert.equal(holidayName("2027-01-16"), "MLK weekend"); // Sat
  assert.equal(holidayName("2027-01-18"), "MLK weekend"); // Mon
  assert.equal(holidayName("2027-01-19"), null);
  assert.equal(holidayName("2027-02-15"), "Presidents' Day weekend");
  assert.equal(holidayName("2026-11-27"), "Thanksgiving weekend");
  assert.equal(holidayName("2026-12-28"), "holiday week");
  assert.equal(holidayName("2027-01-02"), "New Year's weekend");
  assert.equal(holidayName("2027-01-05"), null);
  const c = { status: "open", runsOpen: 15, runsTotal: 20, baseIn: 30 };
  const d = { date: "2027-01-16", freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs: 5, snowmakingHrs3Nights: 10, hiF: 38, loF: 30, prevHiF: 38, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 10, forecast: "Sunny" };
  const normal = scoreDay({ ...d, date: "2027-01-20" }, c).score;
  assert.equal(normal - scoreDay(d, c).score, 15);
  const capped = scoreDay(d, c, { capsCrowds: true });
  assert.equal(capped.score, normal);
  assert.match(capped.reasons.join(" "), /ticket sales are capped/);
});

test("green and blue terrain is read and used", async () => {
  const { readFile } = await import("node:fs/promises");
  const wrap = (t) => "<p>" + t.split("\n").join("</p><p>") + "</p>";
  const txt = await readFile(new URL("./pages/snowshoe-onthesnow-2026-12.txt", import.meta.url), "utf8").catch(() => null);
  if (txt && /Beginner\s*\d+\s*(?:of|\/)/.test(txt)) {
    const s = parseOnTheSnow(wrap(txt), "2026-12-19");
    assert.ok(s.easyTotal > 0 && s.easyOpen <= s.easyTotal);
  }
  const c = { status: "open", runsOpen: 10, runsTotal: 40, easyOpen: 18, easyTotal: 20, baseIn: 30 };
  const d = { freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs3Nights: 10, hiF: 38, rainHours: 0, maxGustMph: 10, forecast: "Sunny" };
  assert.match(scoreDay(d, c).reasons[0], /18\/20 green and blue/);
});

test("green and blue totals when only the run mix is listed", () => {
  const html = "<p>Terrain by difficulty</p><p>Beginner</p><p>19% · 4 runs</p><p>Intermediate</p><p>52% · 11 runs</p><p>Advanced</p><p>14% · 3 runs</p>";
  const c = parseOnTheSnow(html, "2027-01-01");
  assert.equal(c.easyTotal, 15);
  assert.equal(c.easyOpen, undefined);
});

test("cold morning, warm afternoon: mornings still score well", () => {
  // Hatley, Dec 31 2026 and Jan 1 2027: 20s at the start, 45 to 50+ by afternoon, great until about 2pm
  const c = { status: "open", runsOpen: 18, runsTotal: 21, baseIn: 24 };
  const d = { freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs: 3, snowmakingHrs3Nights: 9, amHiF: 38, hiF: 50, loF: 25, prevHiF: 44, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 8, forecast: "Sunny" };
  const s = scoreDay(d, c);
  assert.equal(s.label, "Good", JSON.stringify(s));
  assert.match(s.reasons.join(" "), /best before about 1pm, thin spots may show after/);
});

test("weekends: capped resort is fine, other day trips lose a little", () => {
  const c = { status: "open", runsOpen: 15, runsTotal: 20, baseIn: 30 };
  const d = { freshIn: 0, snowDuringSkiIn: 0, snowmakingHrs: 5, snowmakingHrs3Nights: 10, amHiF: 35, hiF: 38, loF: 30, prevHiF: 38, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 10, forecast: "Sunny" };
  const weekday = scoreDay({ ...d, date: "2027-01-06" }, c, { region: "nc" }).score; // Wednesday
  const sat = { ...d, date: "2027-01-09" };
  assert.equal(weekday - scoreDay(sat, c, { region: "nc" }).score, 8);
  assert.equal(scoreDay(sat, c, { region: "nc", capsCrowds: true }).score, weekday);
  assert.equal(scoreDay(sat, c, { region: "other" }).score, weekday); // meet-up trips are weekend trips anyway
});

test("fresh snow on the access road and easy drives", () => {
  const c = { status: "open", runsOpen: 15, runsTotal: 20, baseIn: 30 };
  const d = { date: "2027-01-06", freshIn: 4, snowDuringSkiIn: 0, snow24In: 4, snowmakingHrs: 5, snowmakingHrs3Nights: 10, amHiF: 28, hiF: 30, loF: 20, prevHiF: 30, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 10, forecast: "Sunny" };
  const beech = scoreDay(d, c, { region: "nc", access: "steep", driveMinutes: 225 });
  const app = scoreDay(d, c, { region: "nc", access: "easy", driveMinutes: 210 });
  assert.ok(app.score - beech.score >= 25, `${app.score} vs ${beech.score}`);
  assert.match(beech.reasons.join(" "), /steep access road/);
  assert.ok(beech.flags.includes("roads"));
  // no fresh snow: only the small easy-drive difference remains
  const dry = { ...d, freshIn: 0, snow24In: 0 };
  const diff = scoreDay(dry, c, { region: "nc", access: "easy", driveMinutes: 210 }).score - scoreDay(dry, c, { region: "nc", access: "steep", driveMinutes: 225 }).score;
  assert.ok(diff >= 5 && diff <= 8, String(diff));
});

test("mountain size nudges the score", () => {
  const c = { status: "open", runsOpen: 15, runsTotal: 20, baseIn: 30 };
  const d = { date: "2027-01-06", freshIn: 0, snowDuringSkiIn: 0, snow24In: 0, snowmakingHrs: 5, snowmakingHrs3Nights: 10, amHiF: 30, hiF: 35, loF: 25, prevHiF: 35, rainHours: 0, rainBeforeHours: 0, iceHours: 0, driveSnowIn: 0, maxGustMph: 10, forecast: "Sunny" };
  const sugar = scoreDay(d, c, { region: "nc", access: "moderate", driveMinutes: 225, verticalFt: 1200 });
  const app = scoreDay(d, c, { region: "nc", access: "easy", driveMinutes: 210, verticalFt: 365 });
  const hatley = scoreDay(d, c, { region: "nc", access: "moderate", driveMinutes: 240, verticalFt: 700 });
  assert.ok(sugar.score > app.score && app.score > hatley.score - 1, `${sugar.score} ${app.score} ${hatley.score}`);
  assert.match(app.reasons.join(" "), /small mountain, short runs/);
  assert.match(sugar.reasons.join(" "), /bigger mountain/);
});
