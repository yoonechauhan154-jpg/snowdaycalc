const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.join(__dirname, '..', 'assets', 'js', 'app.js');

function stub() {
  const noop = () => {};
  return { value: '0', textContent: '', hidden: true, placeholder: '', title: '',
    style: {}, classList: { add: noop, remove: noop }, setAttribute: noop,
    getBoundingClientRect: () => ({}), appendChild: noop, insertBefore: noop,
    addEventListener: noop, dispatchEvent: noop,
    parentNode: { insertBefore: noop, querySelector: () => null } };
}
const byId = new Map();
const sandbox = {
  document: { getElementById: id => { if (!byId.has(id)) byId.set(id, stub()); return byId.get(id); },
    querySelector: () => stub(), querySelectorAll: () => [], addEventListener: () => {},
    createElement: () => stub() },
  window: { location: { search: '' }, addEventListener: () => {} },
  navigator: {}, console, Promise, URLSearchParams, setTimeout, Math, Object, Intl, Date,
  parseInt, parseFloat, isFinite, String, Number, Error, Event: function () {},
  fetch: (u, o) => fetch(u, o)
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(APP, 'utf8'), sandbox);
const S = sandbox.window.SnowDayCalc;

function hourIn(tz) {
  return parseInt(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hour12: false }).format(new Date()), 10) % 24;
}

(async () => {
  for (const city of ['Boston', 'Anchorage']) {
    const p = await S.geocode(city);
    const f = await S.fetchForecast(p.lat, p.lon, p.timezone);
    const t = f.hourly.time;
    const today = t[0].slice(0, 10);
    const tomorrowStart = t.findIndex(x => x.slice(0, 10) !== today);
    const now = hourIn(p.timezone);
    const end = Math.min(tomorrowStart + 7, t.length - 1);

    console.log(`\n=== ${city} (${p.timezone}) ===`);
    console.log(`  utc now            ${new Date().toISOString()}`);
    console.log(`  local hour now     ${now}:00`);
    console.log(`  forecast[0]        ${t[0]}   (index 0 = local midnight today)`);
    console.log(`  tomorrow starts    index ${tomorrowStart} = ${t[tomorrowStart]}`);
    console.log(`  window end         index ${end} = ${t[end]}`);
    console.log(`  WINDOW (real)      ${t[now]}  ->  ${t[end]}`);
    console.log(`  window length      ${end - now + 1} hours`);
    console.log(`  overnight band     ${t[tomorrowStart]} -> ${t[end]}`);

    const sane = now <= 24 && tomorrowStart === 24 && end === 31;
    console.log(`  structural check   ${sane ? 'OK (midnight-aligned 4-day array)' : 'CHECK'}`);

    const offGrid = now % 1 !== 0;
    if (offGrid) console.log('  non-integer hour!');
  }

  // Deterministic window proof: 1 inch per hour only in the 00:00-07:00 band
  const place = { name: 'X', state: 'NY', lat: 43, lon: -75, timezone: 'America/New_York' };
  const times = [], snowfall = [], apparent = [], codes = [], wind = [], temp = [], precip = [];
  for (let d = 0; d < 4; d++) {
    for (let h = 0; h < 24; h++) {
      times.push(`2026-01-0${d + 1}T${String(h).padStart(2, '0')}:00`);
      const band = (d === 1 && h >= 0 && h <= 7);
      snowfall.push(band ? 1 : 0);
      apparent.push(32); temp.push(34); codes.push(band ? 73 : 3);
      wind.push(10); precip.push(band ? 1 : 0);
    }
  }
  const onlyBand = { hourly: { time: times, snowfall, apparent_temperature: apparent,
    weather_code: codes, wind_speed_10m: wind, temperature_2m: temp, precipitation: precip } };
  const r = S.analyze(onlyBand, place, 'public', 50);
  console.log(`\n=== deterministic band test ===`);
  console.log(`  1" in EVERY 00:00-07:00 hour of day 2, nothing else`);
  console.log(`  windowSnow=${r.data.windowSnow}"  overnightSnow=${r.data.overnightSnow}"`);
  console.log(`  probability=${r.probability}%`);
  console.log(`  explanation: ${S.buildExplanation(r)}`);
  const okBand = r.data.windowSnow > 0 && r.data.overnightSnow === r.data.windowSnow;
  console.log(`  ${okBand ? 'PASS' : 'FAIL'}: overnight band captures exactly the overnight snow`);

  const nowHour = hourIn('America/New_York');
  // Window runs from the current local hour through tomorrow 07:00. The synthetic
  // data only carries snow in tomorrow's 00:00-07:00 band, so the expected total is
  // simply that 8-hour band regardless of what time it currently is.
  const overnightBandHours = 8;
  console.log(`  current local hour ${nowHour}:00, window = ${nowHour}:00 today -> 07:00 tomorrow`);
  console.log(`  expected snow from the 00:00-07:00 band = ${overnightBandHours}"`);
  console.log(`  ${Math.abs(r.data.windowSnow - overnightBandHours) < 0.01 ? 'PASS' : 'FAIL'}: window total == overnight band total`);

  // The overnight share must always be 100% when all snow sits in the band.
  console.log(`  ${r.data.overnightSnow === r.data.windowSnow ? 'PASS' : 'FAIL'}: timing weight sees 100% overnight`);

  // Now prove a daytime-only storm is *not* credited to the overnight band.
  const dayOnly = { hourly: { time: times,
    snowfall: times.map(t => t.endsWith('T13:00') ? 1 : 0),
    apparent_temperature: times.map(() => 32),
    weather_code: times.map(t => t.endsWith('T13:00') ? 73 : 3),
    wind_speed_10m: times.map(() => 10),
    temperature_2m: times.map(() => 34),
    precipitation: times.map(() => 0) } };
  const d = S.analyze(dayOnly, place, 'public', 50);
  console.log(`\n=== daytime-only storm (1" at 13:00 daily) ===`);
  console.log(`  windowSnow=${d.data.windowSnow}"  overnightSnow=${d.data.overnightSnow}"`);
  console.log(`  ${d.data.overnightSnow === 0 ? 'PASS' : 'FAIL'}: 1pm snow is not counted as overnight`);
  console.log(`  ${d.parts.timing < 25 ? 'PASS' : 'FAIL'}: timing weight penalised daytime (${d.parts.timing} < 25)`);
})().catch(e => { console.error(e); process.exit(1); });
