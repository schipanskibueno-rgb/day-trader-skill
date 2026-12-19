#!/usr/bin/env node
/* Lab: the structural stop of the POI (current) against a wider stop by
 * volatility (ATR), with the same money risk per trade (smaller position),
 * on one year of 5-minute candles of the 9 cryptos the virtual account trades,
 * with the same desk as the account (no daily stop limit, one position per
 * market, target 3R, fees of each market).
 *   node agency/lab-atr.js [--days 365] [--cache dir] [--out lab-atr.json]
 */
"use strict";
const path = require("path"), fs = require("fs");
const M = require(path.join(__dirname, "method.js"));
const MIN15 = 9e5;
const MK = [["BTCUSDT",0.0002],["ETHUSDT",0.0002],["SOLUSDT",0.0003],["XRPUSDT",0.0003],["BNBUSDT",0.0003],
            ["DOGEUSDT",0.0003],["ADAUSDT",0.0003],["AVAXUSDT",0.0003],["LINKUSDT",0.0003]];
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const DAYS = +arg("--days", 365), CACHE = arg("--cache", null), OUT = arg("--out", null);
const VARIANTS = [["atual (stop na estrutura)", {}], ["stop >= 1 ATR 5m", { stopAtrMin: 1 }], ["stop >= 1.5 ATR 5m", { stopAtrMin: 1.5 }],
  ["stop >= 2 ATR 5m", { stopAtrMin: 2 }], ["stop >= 3 ATR 5m", { stopAtrMin: 3 }],
  ["stop >= 0.5 ATR 15m", { stopHtfAtrMin: 0.5 }], ["stop >= 1 ATR 15m", { stopHtfAtrMin: 1 }]];

async function getJSON(url) {
  for (let k = 0; k < 4; k++) { try { const r = await fetch(url); if (r.ok) return r.json(); } catch (e) {} await new Promise(r => setTimeout(r, 1000 * (k + 1))); }
  throw new Error("falhou " + url);
}
async function klines(sym) {
  const f = CACHE && path.join(CACHE, sym + "-" + DAYS + ".json");
  if (f && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f));
  const pages = Math.ceil(DAYS * 288 / 1000); let all = [], end = null;
  for (let n = 0; n < pages; n++) {
    const rows = await getJSON("https://data-api.binance.vision/api/v3/klines?symbol=" + sym + "&interval=5m&limit=1000" + (end ? "&endTime=" + end : ""));
    all = rows.map(r => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5] })).concat(all);
    if (rows.length < 1000) break; end = rows[0][0] - 1;
  }
  if (f) { fs.mkdirSync(CACHE, { recursive: true }); fs.writeFileSync(f, JSON.stringify(all)); }
  return all;
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
(async () => {
  const data = [];
  for (const [id, fee] of MK) data.push({ id, short: id.replace("USDT", ""), fee, bars: await klines(id) });
  const res = [];
  for (const [name, opt] of VARIANTS) {
    const runs = data.map(d => ({ id: d.id, short: d.short, fee: d.fee, bars: d.bars,
      trades: M.poiSetups(d.bars, Object.assign({ fee: d.fee, htfMs: MIN15, wyckoffContext: true }, opt)).trades }));
    const D = M.desk(runs, { stopUsd: 50, capital: 100000, maxStopsPerDay: 1e9, block: 25 });
    const c = D.closed, r = c.map(t => t.r), half = Math.floor(c.length / 2);
    const fast = c.filter(t => t.result === "stop" && t.exitT - t.entryT <= 15 * 6e4).length;
    let eq = 0, peak = 0, dd = 0; c.forEach(t => { eq += t.r * 50; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); });
    res.push({ name, n: c.length, win: +(100 * c.filter(t => t.result === "alvo").length / (c.length || 1)).toFixed(1),
      R: +mean(r).toFixed(3), R1: +mean(r.slice(0, half)).toFixed(3), R2: +mean(r.slice(half)).toFixed(3),
      usd: Math.round(eq), maxDD: Math.round(dd), fastStops: c.length ? +(100 * fast / c.length).toFixed(1) : 0 });
    console.log(JSON.stringify(res[res.length - 1]));
  }
  if (OUT) fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString().slice(0, 10), days: DAYS, rows: res }, null, 1));
})();
