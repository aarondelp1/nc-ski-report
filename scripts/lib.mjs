// Pure functions: turning raw weather and resort data into the report.
// No network calls here, so everything can be tested with sample data.

export const TZ = "America/New_York";
const HOUR = 3600 * 1000;

// Thresholds. Tune these once we learn what actually makes a good day.
export const SETTINGS = {
  snowmakingWetBulbF: 28, // hours at or below this wet-bulb temp count as snowmaking hours
  snowAlertInches: 2, // natural snow in a day that triggers the "snow coming" banner
  windHoldGustMph: 40, // gusts that often put lifts on wind hold
  fullBaseInches: 24, // base depth where fresh snow gets full credit; less base, less credit
  unknownBaseCredit: 0.5, // share of fresh-snow credit when an open resort reports no base
  meltHighF: 45, // a high this warm softens the snow...
  refreezeLowF: 28, // ...and a low this cold freezes it hard overnight
  afternoonSoftF: 42, // forecast high (near the summit) where afternoons start getting patchy
  skiFromHour: 9, // the day being scored: lifts open...
  skiToHour: 14, // ...until early afternoon
  holidayPenalty: 15, // MLK, Presidents' Day, Thanksgiving and Christmas-New Year crowds
  dayTripMaxMinutes: 240, // 4 hours from Raleigh
  weekendPenalty: 8, // ordinary Saturdays and Sundays at day-trip resorts without a ticket cap
};

// Big holiday weekends worth avoiding. Returns a name, or null.
export function holidayName(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr + "T12:00:00Z");
  const y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate();
  const nthWeekday = (month, weekday, n) => {
    const first = new Date(Date.UTC(y, month, 1, 12));
    return 1 + ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7;
  };
  const inRange = (month, from, to) => mo === month && day >= from && day <= to;
  const mlk = nthWeekday(0, 1, 3);
  if (inRange(0, mlk - 2, mlk)) return "MLK weekend";
  const pres = nthWeekday(1, 1, 3);
  if (inRange(1, pres - 2, pres)) return "Presidents' Day weekend";
  const thanks = nthWeekday(10, 4, 4);
  if (inRange(10, thanks, thanks + 3)) return "Thanksgiving weekend";
  if (mo === 11 && day >= 24) return "holiday week";
  if (mo === 0 && day === 1) return "New Year's Day";
  if (mo === 0 && day <= 3) {
    const jan1 = new Date(Date.UTC(y, 0, 1, 12)).getUTCDay(); // New Year's weekend when Jan 1 is Thu-Sat
    if ([4, 5, 6].includes(jan1) && [0, 6].includes(d.getUTCDay())) return "New Year's weekend";
  }
  return null;
}

// How much a fresh snowfall is worth given the base underneath it (0.2 to 1).
// Scales smoothly instead of a cutoff: 6" base = 25%, 12" = 50%, 24"+ = full.
export function baseCredit(baseIn) {
  if (baseIn == null) return SETTINGS.unknownBaseCredit;
  return Math.max(0.2, Math.min(1, baseIn / SETTINGS.fullBaseInches));
}

// ---------- units and small helpers ----------

const cToF = (c) => (c * 9) / 5 + 32;
const mmToIn = (mm) => mm / 25.4;
const kmhToMph = (k) => k * 0.621371;
const round1 = (x) => Math.round(x * 10) / 10;

function toF(value, uom = "") {
  if (value == null) return null;
  return /degF/i.test(uom) ? value : cToF(value);
}
function toIn(value, uom = "") {
  if (value == null) return null;
  if (/(^|:)(in|\[in_i\])$/i.test(uom)) return value;
  if (/cm/i.test(uom)) return value / 2.54;
  if (/\bm$/i.test(uom) || /wmoUnit:m$/i.test(uom)) return value * 39.37;
  return mmToIn(value);
}
function toMph(value, uom = "") {
  if (value == null) return null;
  if (/mi_h|mph/i.test(uom)) return value;
  if (/m_s/i.test(uom)) return value * 2.23694;
  return kmhToMph(value);
}

const dateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

// Local (Eastern) date "YYYY-MM-DD" and hour 0-23 for a timestamp.
export function localParts(ms) {
  const p = Object.fromEntries(
    dateFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value])
  );
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

export function addDays(dateStr, n) {
  const d = new Date(dateStr + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ISO 8601 duration like PT6H, P1D, P1DT12H -> hours
export function durationHours(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(iso);
  if (!m) return 1;
  return Math.max(1, Number(m[1] || 0) * 24 + Number(m[2] || 0) + Math.round(Number(m[3] || 0) / 60));
}

// Expand an NWS gridpoint layer into a Map of hourStartMs -> value.
// mode "amount" splits the value evenly across the hours (snowfall, rain);
// mode "state" repeats it (temperature, humidity, wind).
export function expandLayer(layer, mode, convert) {
  const out = new Map();
  if (!layer || !Array.isArray(layer.values)) return out;
  const uom = layer.uom || "";
  for (const { validTime, value } of layer.values) {
    if (value == null) continue;
    const [start, dur] = validTime.split("/");
    const t0 = Date.parse(start);
    const hrs = durationHours(dur);
    const v = convert(value, uom);
    for (let i = 0; i < hrs; i++) {
      out.set(t0 + i * HOUR, mode === "amount" ? v / hrs : v);
    }
  }
  return out;
}

// Stull (2011) wet-bulb approximation. tempC in C, rh in %.
export function wetBulbC(tempC, rh) {
  const r = Math.min(99, Math.max(5, rh));
  return (
    tempC * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) +
    Math.atan(tempC + r) -
    Math.atan(r - 1.676331) +
    0.00391838 * Math.pow(r, 1.5) * Math.atan(0.023101 * r) -
    4.686035
  );
}

// ---------- forecast ----------

// Build hourly rows from NWS gridpoint data.
export function hourlyFromGrid(grid) {
  const p = grid.properties || grid;
  const temp = expandLayer(p.temperature, "state", toF);
  const rh = expandLayer(p.relativeHumidity, "state", (v) => v);
  const snow = expandLayer(p.snowfallAmount, "amount", toIn);
  const qpf = expandLayer(p.quantitativePrecipitation, "amount", toIn);
  const gust = expandLayer(p.windGust, "state", toMph);
  const wind = expandLayer(p.windSpeed, "state", toMph);
  const pop = expandLayer(p.probabilityOfPrecipitation, "state", (v) => v);

  const rows = [];
  for (const [t, tf] of [...temp.entries()].sort((a, b) => a[0] - b[0])) {
    const { date, hour } = localParts(t);
    const h = rh.get(t);
    const wb = h == null ? null : cToF(wetBulbC(((tf - 32) * 5) / 9, h));
    rows.push({
      t,
      date,
      hour,
      tempF: tf,
      wetBulbF: wb,
      snowIn: snow.get(t) || 0,
      precipIn: qpf.get(t) || 0,
      gustMph: gust.get(t) ?? wind.get(t) ?? null,
      pop: pop.get(t) ?? null,
    });
  }
  return rows;
}

const inWindow = (r, date, fromHour, toDate, toHour) => {
  // true if row falls in [date fromHour, toDate toHour)
  const a = date + String(fromHour).padStart(2, "0");
  const b = toDate + String(toHour).padStart(2, "0");
  const k = r.date + String(r.hour).padStart(2, "0");
  return k >= a && k < b;
};

// Summarize hourly rows into ski days. periods = NWS text forecast periods.
export function summarizeDays(rows, periods = [], todayDate) {
  if (!rows.length) return [];
  const dates = [...new Set(rows.map((r) => r.date))].filter((d) => d >= todayDate).sort();
  const textFor = (date, day) =>
    periods.find((p) => localParts(Date.parse(p.startTime)).date === date && p.isDaytime === day);

  const days = [];
  for (const date of dates) {
    const prev = addDays(date, -1);
    const prev2 = addDays(date, -2);
    const ski = rows.filter((r) => r.date === date && r.hour >= SETTINGS.skiFromHour && r.hour < SETTINGS.skiToHour);
    if (ski.length < 4) continue; // not enough forecast left for this day

    const night = rows.filter((r) => inWindow(r, prev, 18, date, 9));
    const fresh = rows.filter((r) => inWindow(r, prev2, 9, date, 9));
    const threeNights = [0, 1, 2].flatMap((k) =>
      rows.filter((r) => inWindow(r, addDays(date, -1 - k), 18, addDays(date, -k), 9))
    );
    const isMaking = (r) => r.wetBulbF != null && r.wetBulbF <= SETTINGS.snowmakingWetBulbF;

    const temps = ski.map((r) => r.tempF);
    const gusts = ski.map((r) => r.gustMph).filter((g) => g != null);
    // precipitation that isn't falling as snow: rain above freezing, freezing rain or sleet at or below
    const wetNotSnow = (r) => r.precipIn > 0.005 && r.snowIn < r.precipIn * 3;
    const isRain = (r) => wetNotSnow(r) && r.tempF > 33;
    const isIce = (r) => wetNotSnow(r) && r.tempF <= 33;
    const rainHours = ski.filter(isRain).length;
    // the 48 hours before lifts open: rain, then a hard freeze overnight, makes a firm or icy surface
    const rainBeforeHours = fresh.filter(isRain).length;
    const prevDay = rows.filter((r) => r.date === prev && r.hour >= 9 && r.hour < 17);
    const prevHiF = prevDay.length >= 4 ? Math.round(Math.max(...prevDay.map((r) => r.tempF))) : null;
    // the drive up (roughly 4 to 10am): freezing rain, or snow falling on the roads
    const drive = rows.filter((r) => r.date === date && r.hour >= 4 && r.hour < 10);
    const iceHours = rows.filter((r) => inWindow(r, prev, 18, date, 17)).filter(isIce).length;
    const driveSnowIn = drive.reduce((sum, r) => sum + r.snowIn, 0);
    const snow24In = rows.filter((r) => inWindow(r, prev, 9, date, 9)).reduce((sum, r) => sum + r.snowIn, 0);
    const dayText = textFor(date, true);
    const nightText = textFor(prev, false);

    days.push({
      date,
      snowDayIn: round1(rows.filter((r) => r.date === date).reduce((s, r) => s + r.snowIn, 0)),
      snowDuringSkiIn: round1(ski.reduce((s, r) => s + r.snowIn, 0)),
      freshIn: round1(fresh.reduce((s, r) => s + r.snowIn, 0)),
      hiF: Math.round(Math.max(...temps)),
      amHiF: (() => { const am = ski.filter((r) => r.hour < 12).map((r) => r.tempF); return am.length ? Math.round(Math.max(...am)) : null; })(),
      loF: night.length ? Math.round(Math.min(...night.map((r) => r.tempF))) : null,
      snowmakingHrs: night.filter(isMaking).length,
      snowmakingHrs3Nights: threeNights.filter(isMaking).length,
      rainHours,
      rainBeforeHours,
      prevHiF,
      iceHours,
      driveSnowIn: round1(driveSnowIn),
      snow24In: round1(snow24In),
      maxGustMph: gusts.length ? Math.round(Math.max(...gusts)) : null,
      forecast: dayText ? dayText.shortForecast : null,
      forecastDetail: dayText ? dayText.detailedForecast : null,
      nightBefore: nightText ? nightText.shortForecast : null,
    });
  }
  return days;
}

// ---------- scoring ----------

// Score a ski day 0-100. Built so a normal good day (solid base, most of the
// mountain open, dry and sunny) lands in "Good" even with no new snow, and
// fresh snow or great weather pushes it to "Go".
//   On the ground now: up to 30 for terrain open, up to 20 for base depth
//   Fresh snow: up to 20, scaled by the base underneath it
//   Snowmaking nights: up to 10 (more when the base is thin)
//   Ski-day weather: up to 12 for temperature, up to 8 for sun and dry skies
//   Rain and strong gusts take points off.
export const LABELS = [[80, "Go"], [55, "Good"], [35, "Fair"], [0, "Skip"]];

function skyPoints(text) {
  if (!text) return 4; // no text forecast: neutral
  const t = text.toLowerCase();
  if (/rain|drizzle|freezing|sleet|thunder|fog/.test(t)) return /slight chance|chance/.test(t) ? 2 : 0;
  if (/snow/.test(t)) return 4;
  if (/sunny|clear|partly cloudy/.test(t)) return 8;
  return 4; // cloudy
}

export function scoreDay(day, conditions, resort = {}) {
  const reasons = [];
  const c = conditions || {};
  let score = 0;

  // what's on the ground now
  if (c.status !== "closed") {
    if (c.easyOpen != null && c.easyTotal) {
      // green and blue terrain is what matters for an easy, fun day
      score += (c.easyOpen / c.easyTotal) * 30;
      reasons.push(`${c.easyOpen}/${c.easyTotal} green and blue runs open`);
    } else if (c.runsOpen != null && c.runsTotal) {
      score += (c.runsOpen / c.runsTotal) * 30;
      reasons.push(`${c.runsOpen}/${c.runsTotal} runs open`);
    } else score += 15;
    const credit = baseCredit(c.baseIn);
    score += credit * 20;
    if (c.baseIn != null) reasons.push(c.baseIn >= SETTINGS.fullBaseInches ? `solid ${c.baseIn}" base` : `thin ${c.baseIn}" base`);
  }

  // fresh snow, worth less on a thin base
  const credit = baseCredit(c.baseIn);
  const fresh = day.freshIn + day.snowDuringSkiIn * 0.5;
  score += Math.min(20, fresh * 5) * credit;
  if (fresh >= 0.5) {
    reasons.unshift(credit < 1
      ? `${round1(fresh)}" fresh snow, counted at ${Math.round(credit * 100)}% (${c.baseIn == null ? "no base reported" : `thin ${c.baseIn}" base`})`
      : `${round1(fresh)}" fresh snow on a solid base`);
  }

  // snowmaking nights keep the surface fresh; they matter more on a thin base
  const makeMax = 10 + (1 - credit) * 10;
  score += Math.min(makeMax, day.snowmakingHrs3Nights * 0.8);
  if (day.snowmakingHrs3Nights >= 8) reasons.push(`${day.snowmakingHrs3Nights} snowmaking hrs in last 3 nights`);

  // the day itself
  // temperature while you ski the morning; a warm afternoon only softens things after you've had the best of it
  const t = day.amHiF ?? day.hiF;
  if (t < 15) { score += 6; reasons.push(`very cold morning (${t}°)`); }
  else if (t <= 40) score += 12;
  else if (t <= 48) { score += 8; reasons.push(`mild morning (${t}°), softer snow`); }
  else { score += 3; reasons.push(`warm morning (${t}°), slushy early`); }
  if (day.hiF >= SETTINGS.afternoonSoftF && t <= 40) {
    const thin = c.baseIn != null && c.baseIn < 30;
    reasons.push(`warms to ${day.hiF}°: best before about 1pm${thin ? ", thin spots may show after" : ""}`);
  }
  const sky = skyPoints(day.forecast);
  score += sky;
  if (sky === 8 && day.rainHours < 1) reasons.push(day.forecast ? day.forecast.toLowerCase() : "dry");

  const flags = [];

  // icy surface: yesterday's melt or recent rain, then a hard freeze overnight.
  // Overnight grooming and snowmaking soften it, so they take some of the penalty back.
  const meltedYesterday = day.prevHiF != null && day.prevHiF >= SETTINGS.meltHighF;
  const rainedBefore = (day.rainBeforeHours || 0) >= 2;
  const hardFreeze = day.loF != null && day.loF <= SETTINGS.refreezeLowF;
  if ((meltedYesterday || rainedBefore) && hardFreeze) {
    const relief = Math.min(1, (day.snowmakingHrs || 0) / 10); // 10+ hrs of fresh snowmaking covers most of it
    // A warm day then a freeze gets groomed out overnight (Hatley, Jan 1: great morning after a 45 degree day).
    // Rain then a freeze is the one that leaves ice.
    const base = rainedBefore ? 25 : 5;
    score -= base * (1 - relief * 0.6);
    const why = rainedBefore ? "rain" : `a ${day.prevHiF}° day`;
    reasons.push(relief >= 0.6
      ? `refreeze after ${why}, but ${day.snowmakingHrs} hrs of snowmaking overnight should help`
      : rainedBefore ? `refreeze after ${why}: firm or icy in the morning` : `refreeze after ${why}: firm early, grooming usually takes care of it`);
    flags.push("icy");
  } else if (rainedBefore) {
    score -= 6;
    reasons.push("rain in the last 2 days");
  }

  // the drive: freezing rain or sleet is the one to avoid; snow on the roads means a slower, slicker drive
  if ((day.iceHours || 0) >= 1) {
    score -= 30;
    reasons.unshift("freezing rain or sleet possible, icy roads and slopes");
    flags.push("ice");
  }
  // the drive up: snow near the resort early, plus checks along the route from Raleigh
  const road = day.road || {};
  const roadNotes = [];
  if ((day.driveSnowIn || 0) >= 1) roadNotes.push(`${day.driveSnowIn}" falling near the resort early`);
  for (const [where, inches] of Object.entries(road.snow || {})) roadNotes.push(`${inches}" of snow near ${where}`);
  for (const where of road.blackIce || []) roadNotes.push(`possible black ice near ${where}`);
  if ((road.ice || []).length && !flags.includes("ice")) {
    score -= 30;
    reasons.unshift(`freezing rain or sleet on the drive near ${road.ice.join(" and ")}`);
    flags.push("ice");
  }
  if (roadNotes.length) {
    score -= 12;
    reasons.push(`drive up: ${roadNotes.join("; ")}`);
    flags.push("roads");
  }

  // the last climb to the lodge after fresh snow, and an easy drive in general
  if (resort.access) {
    const snow24 = day.snow24In ?? 0;
    if (snow24 >= 1 && resort.access !== "easy") {
      const steep = resort.access === "steep";
      score -= steep ? (snow24 >= 3 ? 20 : 15) : 7;
      reasons.push(steep
        ? `${snow24}" in the last day on a steep access road: 4WD or chains may be required, a day later is easier`
        : `${snow24}" in the last day: mountain roads to the lodge may be snowy`);
      flags.push("roads");
    }
    // mountain size: longer runs and more terrain make a better day (Hatley, 700 ft, is the yardstick)
    if (resort.verticalFt) {
      const size = Math.max(-4, Math.min(5, (resort.verticalFt - 700) / 100));
      score += size;
      if (size >= 3) reasons.push(`bigger mountain (${resort.verticalFt.toLocaleString("en-US")} ft vertical)`);
      else if (size <= -2) reasons.push(`small mountain, short runs (${resort.verticalFt} ft vertical)`);
    }
    if (resort.region === "nc") {
      const ease = Math.max(0, (SETTINGS.dayTripMaxMinutes - (resort.driveMinutes ?? SETTINGS.dayTripMaxMinutes)) / 10)
        + (resort.access === "easy" ? 3 : resort.access === "steep" ? -2 : 0);
      score += ease;
      if (ease >= 3) reasons.push("easy drive");
    }
  }

  // the written forecast catches light rain that barely shows in the hourly amounts
  const txt = (day.forecast || "").toLowerCase();
  if (/freezing rain|freezing drizzle|sleet|ice pellets/.test(txt) && !flags.includes("ice")) {
    score -= /slight chance/.test(txt) ? 10 : 30;
    reasons.unshift("freezing rain or sleet in the forecast");
    flags.push("ice");
  } else if (day.rainHours < 2 && /rain|drizzle|showers/.test(txt) && !/^(?:.*\b)?snow showers(?!.*rain)/.test(txt)) {
    if (/slight chance/.test(txt)) { score -= 4; reasons.push("slight chance of rain"); }
    else if (/chance/.test(txt)) { score -= 12; reasons.push("chance of rain"); }
    else { score -= 25; reasons.push("rain likely"); }
    flags.push("rain");
  }

  // big holiday weekends are crowded, except where the resort caps ticket sales
  // Hatley caps ticket sales, so it's the pick for busy days; the other day trips are best on weekdays
  const holiday = holidayName(day.date);
  const weekend = day.date && [0, 6].includes(new Date(day.date + "T12:00:00Z").getUTCDay());
  if (holiday) {
    if (resort.capsCrowds) reasons.push(`${holiday}, but ticket sales are capped`);
    else { score -= SETTINGS.holidayPenalty; reasons.push(`${holiday} crowds`); flags.push("crowds"); }
  } else if (weekend && resort.region === "nc") {
    if (resort.capsCrowds) reasons.push("weekend, but ticket sales are capped");
    else { score -= SETTINGS.weekendPenalty; reasons.push("weekend crowds, better on a weekday"); flags.push("crowds"); }
  }

  if (day.rainHours >= 4) { score -= 40; reasons.push("rain most of the day"); }
  else if (day.rainHours >= 2) { score -= 25; reasons.push("some rain during the day"); }
  if (day.maxGustMph != null && day.maxGustMph >= SETTINGS.windHoldGustMph) {
    score -= 10;
    reasons.push(`gusts to ${day.maxGustMph} mph, possible lift holds`);
  }

  if (c.status === "closed") {
    return { score: 0, label: "Closed", flags, reasons: [c.temporarily ? "resort closed for now" : "resort not open yet", ...reasons] };
  }
  score = Math.max(0, Math.min(100, Math.round(score)));
  const label = LABELS.find(([min]) => score >= min)[1];
  return { score, label, flags, reasons };
}

// ---------- resort conditions (scraped pages) ----------

export function htmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d|td|th|span)>/gi, " \n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;|&#34;|&#x22;|&rdquo;|&ldquo;|&#8243;|&Prime;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&#x27;|&rsquo;|&#8217;/g, "'")
    .replace(/&#\d+;/g, " ")
    .replace(/[″”“]/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "Nov 22" -> "2026-11-22", choosing the year that is not in the future.
export function monthDayToDate(md, todayDate) {
  const m = /([A-Z][a-z]{2})\w*\.?\s+(\d{1,2})/.exec(md || "");
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1]);
  if (mi < 0) return null;
  let year = Number(todayDate.slice(0, 4));
  const mk = (y) => `${y}-${String(mi + 1).padStart(2, "0")}-${String(m[2]).padStart(2, "0")}`;
  if (mk(year) > addDays(todayDate, 1)) year -= 1;
  return mk(year);
}

const SURFACES = [
  "Powder", "Packed Powder", "Machine Groomed", "Hard Packed", "Frozen Granular",
  "Loose Granular", "Wet Granular", "Variable Conditions", "Spring Snow", "Corn Snow", "Icy",
];

// First snow-surface phrase on the page ("Powder Alerts" is a signup box, not a surface).
function findSurface(text) {
  const hit = SURFACES.map((s) => [s, text.search(new RegExp(`\\b${s}\\b(?!\\s*Alert)`, "i"))])
    .filter(([, i]) => i >= 0)
    .sort((a, b) => a[1] - b[1] || b[0].length - a[0].length)[0];
  return hit ? hit[0] : null;
}

// A short status line from the resort, e.g. "Snowmaking is in progress..."
const NOTE_RE = /(snowmaking is|snowmaking in progress|opening day|targeting|thin spots|bare spots|opening date|as temperatures allow|conditions allow|now open|we're open|closed today|delayed)/i;
const NOT_NOTE_RE = /(season pass|on sale|apply|hiring|\$\d|newsletter|subscribe|summer|tubing park|ice skating)/i;
export function findNote(text) {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length >= 30 && l.length <= 500);
  const thisYear = new Date().getFullYear();
  const stale = (l) => {
    const years = (l.match(/\b20\d\d\b/g) || []).map(Number);
    return years.length > 0 && Math.max(...years) < thisYear - (new Date().getMonth() < 6 ? 1 : 0);
  };
  const hits = lines.filter((l) => NOTE_RE.test(l) && !NOT_NOTE_RE.test(l) && !stale(l));
  if (!hits.length) return null;
  const note = hits.slice(0, 2).join(" ");
  return note.length > 260 ? note.slice(0, 257).replace(/\s+\S*$/, "") + "…" : note;
}

// OnTheSnow pages share one layout for every resort.
export function parseOnTheSnow(html, todayDate) {
  const text = htmlToText(html);
  const out = { source: "OnTheSnow" };
  let m;

  if ((m = /snow report for ([A-Z][a-z]{2} \d{1,2}) is a (\d+)"\s*(?:base|snow) depth with (\d+) of (\d+) lifts open/i.exec(text))) {
    out.updated = monthDayToDate(m[1], todayDate);
    out.baseIn = Number(m[2]);
    out.liftsOpen = Number(m[3]);
    out.liftsTotal = Number(m[4]);
  }
  if ((m = /Last Updated:?\s*([A-Z][a-z]{2} \d{1,2})/i.exec(text))) out.updated ??= monthDayToDate(m[1], todayDate);
  if ((m = /Lifts Open\s*(\d+)\s*\/\s*(\d+)/i.exec(text))) { out.liftsOpen = Number(m[1]); out.liftsTotal = Number(m[2]); }
  if ((m = /Runs Open\s*(\d+)\s*\/\s*(\d+)/i.exec(text))) { out.runsOpen = Number(m[1]); out.runsTotal = Number(m[2]); }
  // layout since Dec 2026: "8 of 21" on one line, "runs open · 38%" on the next
  if (out.liftsOpen == null && (m = /(\d+) of (\d+)\s*lifts open/i.exec(text))) { out.liftsOpen = Number(m[1]); out.liftsTotal = Number(m[2]); }
  if (out.runsOpen == null && (m = /(\d+) of (\d+)\s*(?:runs|trails) open/i.exec(text))) { out.runsOpen = Number(m[1]); out.runsTotal = Number(m[2]); }
  if ((m = /(\d+(?:\.\d+)?)"\s*new snow in 24 hr/i.exec(text))) out.new24In = Number(m[1]);
  // green and blue runs open, when the page breaks runs out by difficulty
  const level = (name) => {
    const x = new RegExp(`\\b${name}\\s*(\\d+)\\s*(?:of|/)\\s*(\\d+)`, "i").exec(text);
    return x ? [Number(x[1]), Number(x[2])] : null;
  };
  const green = level("Beginner"), blue = level("Intermediate");
  if (green && blue) { out.easyOpen = green[0] + blue[0]; out.easyTotal = green[1] + blue[1]; }
  else {
    // some pages only give the mix of runs ("Beginner 19% · 4 runs"), not how many are open
    const count = (name) => { const x = new RegExp(`\\b${name}\\s*\\d+%\\s*·\\s*(\\d+) runs?`, "i").exec(text); return x ? Number(x[1]) : null; };
    const g = count("Beginner"), b = count("Intermediate");
    if (g != null && b != null) out.easyTotal = g + b;
  }
  if (out.baseIn == null && (m = /\bBase\s*(?:[\d,]+'\s*)?(\d+)"/i.exec(text))) out.baseIn = Number(m[1]);
  if ((m = /\bSummit\s*(?:[\d,]+'\s*)?(\d+)"/i.exec(text)) && Number(m[1]) > 0) out.summitIn = Number(m[1]);

  // surface only from the snow-depth block, not ads or headlines further down
  const depthStart = Math.max(0, text.search(/Snow depth/i));
  const depthEndRaw = text.slice(depthStart).search(/Lifts Open|Powder Alerts/);
  const labeled = /Surface:\s*([^\n]{3,40})/i.exec(text);
  const surface = (labeled && findSurface(labeled[1])) || findSurface(text.slice(depthStart, depthEndRaw < 0 ? depthStart + 600 : depthStart + depthEndRaw));
  if (surface) out.surface = surface;

  if (/^Open\s*·/m.test(text)) out.status = "open";
  else if (/closed for the season/i.test(text)) out.status = "closed";
  else if (out.liftsOpen > 0 || out.runsOpen > 0) out.status = "open";
  if ((m = /Projected reopening:?\s*([A-Z][a-z]{2} \d{1,2})/i.exec(text))) out.projectedOpening = m[1];
  else if ((m = /([A-Z][a-z]{2} \d{1,2})\s*Projected Opening/i.exec(text))) out.projectedOpening = m[1];

  return out;
}

// Each resort's own site. Layouts differ, so this tries common patterns.
export function parseOfficial(html) {
  const text = htmlToText(html);
  const out = { source: "resort site" };
  let m;
  if ((m = /NUMBER OF\s+LIFTS OPEN\W*(\d+)/i.exec(text))) out.liftsOpen = Number(m[1]);
  if ((m = /NUMBER OF\s+SLOPES OPEN\W*(\d+)/i.exec(text))) out.runsOpen = Number(m[1]);
  if ((m = /AVERAGE\s+DEPTH\s+(\d+)"\s*(\d+)"/i.exec(text))) { out.baseIn = Number(m[1]); out.summitIn = Number(m[2]); }
  if ((m = /SNOWFALL\s+LAST 24 HOURS\s+(\d+(?:\.\d+)?)"/i.exec(text))) out.new24In = Number(m[1]);
  if (out.runsOpen == null && (m = /(\d+)\s*(?:of|\/)\s*(\d+)\s*(?:slopes|trails|runs)\b/i.exec(text))) {
    out.runsOpen = Number(m[1]);
    out.runsTotal = Number(m[2]);
  }
  if (out.runsOpen == null && (m = /(?:slopes|trails|runs)\s*open\W{0,5}(\d+)(?:\s*(?:of|\/)\s*(\d+))?/i.exec(text))) {
    out.runsOpen = Number(m[1]);
    if (m[2]) out.runsTotal = Number(m[2]);
  }
  if (out.liftsOpen == null && (m = /lifts\s*open\W{0,5}(\d+)(?:\s*(?:of|\/)\s*(\d+))?/i.exec(text))) {
    out.liftsOpen = Number(m[1]);
    if (m[2]) out.liftsTotal = Number(m[2]);
  }
  if ((m = /(?:base|base depth)\W{0,5}(\d{1,3})\s*(?:"|in\b|inches)/i.exec(text))) out.baseIn = Number(m[1]);
  if ((m = /SNOWFALL\s+LAST STORM\W*(\d+(?:\.\d+)?)"?\s*\(([\d-]+)\)/i.exec(text))) out.lastStorm = `${m[1]}" on ${m[2]}`;
  // only trust a surface printed in a conditions block (Sugar's layout), not marketing copy
  if ((m = /ANNUAL\s+SNOWFALL\s+\d+"\s+([^\n]{4,60})/i.exec(text))) {
    const surface = findSurface(m[1]);
    if (surface) out.surface = surface;
  }
  const note = findNote(text);
  if (note) out.note = note;
  return out;
}

// Combine the two sources. OnTheSnow is preferred when it is recent.
export function mergeConditions(ots, official, todayDate) {
  const fresh = (c) => c && c.updated && c.updated >= addDays(todayDate, -3);
  const hasData = (c) => c && (c.runsOpen != null || c.liftsOpen != null);
  let primary = null;
  if (hasData(ots) && fresh(ots)) primary = ots;
  else if (hasData(official)) primary = official;
  else if (hasData(ots)) primary = ots;

  const merged = { ...(official || {}), ...(ots || {}), ...(primary || {}) };
  // the resort's own words win for surface, notes and recent snow
  for (const k of ["surface", "note", "lastStorm", "new24In"]) if (official && official[k] != null) merged[k] = official[k];
  if (primary && primary === official) {
    // resort sites rarely print a date; they are fetched live, so treat as today
    merged.updated = todayDate;
    merged.source = official.source;
  }
  if (ots && ots.status === "closed" && !(hasData(official) && official.runsOpen > 0)) merged.status = "closed";
  if (official && official.runsOpen > 0) merged.status = "open";
  // open earlier in the season but nothing running now (warm spell, rain): closed for now
  if (!merged.status && merged.runsOpen === 0 && !(merged.liftsOpen > 0)) {
    merged.status = "closed";
    merged.temporarily = true;
  }
  if (merged.status === "closed") delete merged.surface;
  merged.stale = !!(merged.updated && merged.updated < addDays(todayDate, -3) && merged.status !== "closed");
  merged.found = hasData(primary) || merged.status === "closed";
  return merged;
}

// ---------- whole report ----------

// Snow alerts and best day per region, from resorts whose days are already scored.
// Shared by the scheduled job and the page (which re-scores with a live forecast).
export function summarizeReport(resorts, nowMs = Date.now()) {
  const snowAlerts = [];
  for (const r of resorts) {
    for (const d of r.forecast?.days || []) {
      if (d.snowDayIn >= SETTINGS.snowAlertInches) snowAlerts.push({ resort: r.name, date: d.date, inches: d.snowDayIn });
    }
  }
  // skip today after 9am, you'd be late
  const startDate = localParts(nowMs).hour >= 9 ? localParts(nowMs + 86400000).date : localParts(nowMs).date;
  const bestByRegion = {};
  for (const r of resorts) {
    for (const d of r.forecast?.days || []) {
      if (d.date < startDate || d.label === "Closed") continue;
      const cur = bestByRegion[r.region];
      if (!cur || d.score > cur.score) bestByRegion[r.region] = { resortId: r.id, resort: r.name, date: d.date, score: d.score, label: d.label, reasons: d.reasons };
    }
  }
  return { snowAlerts, bestByRegion, best: bestByRegion.nc || null };
}

// Fetch and summarize one resort's forecast from the National Weather Service.
// fetchJson(url) must return parsed JSON. Works in Node and in the browser.
export async function fetchForecast(fetchJson, { lat, lon, nws }, todayDate) {
  const lookup = async () => {
    const point = await fetchJson(`https://api.weather.gov/points/${lat},${lon}`);
    return { grid: point.properties.forecastGridData, text: point.properties.forecast };
  };
  let urls = nws?.grid ? nws : await lookup();
  let grid;
  try {
    grid = await fetchJson(urls.grid);
  } catch (e) {
    if (!nws?.grid) throw e;
    urls = await lookup(); // saved address may be out of date; look it up again
    grid = await fetchJson(urls.grid);
  }
  const text = await fetchJson(urls.text).catch(() => null);
  const rows = hourlyFromGrid(grid);
  const days = summarizeDays(rows, text?.properties?.periods || [], todayDate);
  return { updated: grid.properties?.updateTime || new Date().toISOString(), days, nws: urls };
}

// ---------- the drive ----------

// What the roads look like at one spot on the route during the hours you'd pass it.
export function checkRoadSpot(rows, date, fromHour, toHour) {
  const inWin = rows.filter((r) => r.date === date && r.hour >= fromHour && r.hour < toHour);
  if (!inWin.length) return null;
  const wetNotSnow = (r) => r.precipIn > 0.005 && r.snowIn < r.precipIn * 3;
  const iceHours = inWin.filter((r) => wetNotSnow(r) && r.tempF <= 33).length;
  const snowIn = inWin.reduce((sum, r) => sum + r.snowIn, 0);
  // black ice: rain or melt in the 12 hours before, then below freezing while you drive
  const startT = inWin[0].t;
  const wetBefore = rows.some((r) => r.t < startT && r.t >= startT - 12 * HOUR && wetNotSnow(r) && r.tempF > 33);
  const freezing = Math.min(...inWin.map((r) => r.tempF)) <= 32;
  return { iceHours, snowIn: round1(snowIn), blackIce: wetBefore && freezing };
}

// Fetch the forecast for each spot on each route and summarize the drive for each day.
// Returns { routeId: { "YYYY-MM-DD": { ice: [names], snow: {name: inches}, blackIce: [names] } } }
export async function fetchRoutes(fetchJson, routes, cachedUrls = {}) {
  const spots = new Map();
  for (const list of Object.values(routes)) for (const p of list) spots.set(p.name, p);
  const rowsBySpot = {};
  const urls = {};
  await Promise.all([...spots.values()].map(async (p) => {
    try {
      let u = cachedUrls[p.name];
      if (!u) {
        const point = await fetchJson(`https://api.weather.gov/points/${p.lat},${p.lon}`);
        u = point.properties.forecastGridData;
      }
      rowsBySpot[p.name] = hourlyFromGrid(await fetchJson(u));
      urls[p.name] = u;
    } catch { /* a missing spot just means no warning from it */ }
  }));
  const out = {};
  for (const [id, list] of Object.entries(routes)) {
    out[id] = {};
    const dates = new Set(list.flatMap((p) => (rowsBySpot[p.name] || []).map((r) => r.date)));
    for (const date of dates) {
      const day = { ice: [], snow: {}, blackIce: [] };
      for (const p of list) {
        const c = rowsBySpot[p.name] && checkRoadSpot(rowsBySpot[p.name], date, p.from, p.to);
        if (!c) continue;
        if (c.iceHours >= 1) day.ice.push(p.name);
        if (c.snowIn >= 1) day.snow[p.name] = c.snowIn;
        if (c.blackIce) day.blackIce.push(p.name);
      }
      out[id][date] = day;
    }
  }
  return { byRoute: out, urls };
}
