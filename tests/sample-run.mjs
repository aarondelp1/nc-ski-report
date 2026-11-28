// Runs the full update with fake network responses, to preview the page
// without internet access. Usage: node tests/sample-run.mjs
import { fakeGrid } from "./fixtures.mjs";

const start = new Date();
start.setUTCHours(5, 0, 0, 0); // local midnight Eastern (standard time)
const grid = fakeGrid(start.toISOString().replace(".000Z", "+00:00"));
const periods = [];
for (let d = 0; d < 7; d++) {
  const day = new Date(start.getTime() + d * 86400000 + 11 * 3600000).toISOString();
  const night = new Date(start.getTime() + d * 86400000 + 23 * 3600000).toISOString();
  periods.push({ startTime: day, isDaytime: true, shortForecast: d === 2 ? "Snow" : "Mostly Sunny", detailedForecast: d === 2 ? "Snow. New snow accumulation of 3 to 5 inches possible." : "Mostly sunny." });
  periods.push({ startTime: night, isDaytime: false, shortForecast: d === 2 ? "Snow Showers Likely" : "Clear", detailedForecast: "" });
}
const pages = {
  "sugar-mountain-resort": `<p>The Sugar Mountain Resort snow report for ${start.toLocaleString("en-US", { month: "short", day: "numeric" })} is a 24" base depth with 4 of 7 lifts open.</p><div>Summit 5,300' 40"</div><div>Machine Groomed</div><div>Runs Open 12 / 20</div>`,
  "ski-beech-mountain-resort": `<p>Closed·Beech Mountain Resort is closed for the season. Projected reopening: Dec 04.</p>`,
  "appalachian-ski-mtn": `<p>Closed·Appalachian Ski Mountain is closed for the season. Projected reopening: Dec 04.</p>`,
  "wolf-ridge-ski-resort": `<p>Closed·Hatley Pointe is closed for the season. Projected reopening: Dec 26.</p>`,
};

globalThis.fetch = async (url) => {
  url = String(url);
  const ok = (body, json) => ({ ok: true, status: 200, json: async () => body, text: async () => (json ? JSON.stringify(body) : body) });
  if (url.includes("/points/")) return ok({ properties: { forecastGridData: "https://mock/grid", forecast: "https://mock/text" } }, true);
  if (url === "https://mock/grid") return ok(grid, true);
  if (url === "https://mock/text") return ok({ properties: { periods } }, true);
  const slug = Object.keys(pages).find((s) => url.includes(s));
  if (slug) return ok(pages[slug]);
  if (url.includes("skisugar")) return ok("<td>NUMBER OF LIFTS OPEN</td><td>4</td><td>NUMBER OF SLOPES OPEN</td><td>12</td>");
  return { ok: false, status: 404 };
};

await import("../scripts/update.mjs");
