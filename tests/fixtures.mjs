// Build a fake NWS gridpoint response: 7 days, cold nights, snow on day 3.
export function fakeGrid(startIso = "2026-11-28T05:00:00+00:00") {
  const t0 = Date.parse(startIso);
  const temps = [], rh = [], snow = [], qpf = [], gust = [];
  for (let h = 0; h < 7 * 24; h++) {
    const local = h % 24; // starts at local midnight
    const c = -6 + 8 * Math.sin(((local - 9) / 24) * 2 * Math.PI); // highs near 2C, lows near -14C
    const iso = new Date(t0 + h * 3600e3).toISOString().replace(".000Z", "+00:00");
    temps.push({ validTime: `${iso}/PT1H`, value: c });
    rh.push({ validTime: `${iso}/PT1H`, value: 75 });
    gust.push({ validTime: `${iso}/PT1H`, value: 30 });
  }
  for (let h = 0; h < 7 * 24; h += 6) {
    const iso = new Date(t0 + h * 3600e3).toISOString().replace(".000Z", "+00:00");
    const day = Math.floor(h / 24);
    snow.push({ validTime: `${iso}/PT6H`, value: day === 2 ? 25.4 : 0 }); // 1" per 6h on day 3 => 4"
    qpf.push({ validTime: `${iso}/PT6H`, value: day === 2 ? 2.5 : 0 });
  }
  return {
    properties: {
      updateTime: startIso,
      temperature: { uom: "wmoUnit:degC", values: temps },
      relativeHumidity: { uom: "wmoUnit:percent", values: rh },
      snowfallAmount: { uom: "wmoUnit:mm", values: snow },
      quantitativePrecipitation: { uom: "wmoUnit:mm", values: qpf },
      windGust: { uom: "wmoUnit:km_h-1", values: gust },
    },
  };
}
