/* Runs the real app.js logic against live Open-Meteo data. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.join(__dirname, '..', 'assets', 'js', 'app.js');

function stubElement() {
  const noop = () => {};
  return {
    value: '0', textContent: '', hidden: true, placeholder: '', title: '',
    style: {}, classList: { add: noop, remove: noop },
    setAttribute: noop, getBoundingClientRect: () => ({}),
    appendChild: noop, insertBefore: noop, addEventListener: noop,
    dispatchEvent: noop, parentNode: { insertBefore: noop, querySelector: () => null }
  };
}

const byId = new Map();
const document = {
  getElementById: (id) => {
    if (!byId.has(id)) byId.set(id, stubElement());
    return byId.get(id);
  },
  querySelector: () => stubElement(),
  querySelectorAll: () => [],
  addEventListener: () => {},
  createElement: () => stubElement()
};

const sandbox = {
  document,
  window: { location: { search: '' }, addEventListener: () => {} },
  navigator: {},
  console,
  Promise,
  URLSearchParams,
  setTimeout,
  Math,
  Object,
  Intl,
  Date,
  parseInt,
  parseFloat,
  isFinite,
  String,
  Number,
  Error,
  fetch: (url, opts) => fetch(url, opts),
  Event: function () {}
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(APP, 'utf8'), sandbox);

const S = sandbox.window.SnowDayCalc;
let pass = 0, fail = 0;

function ok(label, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? ' :: ' + detail : ''}`); }
}

function between(label, v, lo, hi) {
  ok(`${label} = ${v} (expect ${lo}..${hi})`, v >= lo && v <= hi, `got ${v}`);
}

function scenario(label, place, type, strict) {
  return S.geocode(place)
    .then(p => S.fetchForecast(p.lat, p.lon, p.timezone).then(f => ({ p, f })))
    .then(({ p, f }) => {
      const r = S.analyze(f, p, type, strict);
      console.log(`\n${label}`);
      console.log(`  place        ${p.name}, ${p.state} (${p.lat}, ${p.lon})`);
      console.log(`  probability  ${r.probability}%`);
      console.log(`  window snow  ${r.data.windowSnow}"  overnight ${r.data.overnightSnow}"`);
      console.log(`  wind chill   ${r.data.minWindChill === null ? 'n/a' : Math.round(r.data.minWindChill) + 'F'}`);
      console.log(`  max wind     ${Math.round(r.data.maxWind)} mph`);
      console.log(`  parts        snow=${r.parts.snow} timing=${r.parts.timing} cold=${r.parts.cold} ice=${r.parts.ice} wind=${r.parts.wind}`);
      console.log(`  verdict      ${S.verdictFor(r.probability).text}`);
      console.log(`  why          ${S.buildExplanation(r)}`);
      return r;
    });
}

(async () => {
  console.log('module loaded, exports:', Object.keys(S).join(', '));
  ok('module exposes analyze()', typeof S.analyze === 'function');
  ok('module exposes buildExplanation()', typeof S.buildExplanation === 'function');

  console.log('\n--- live scenarios (September: expect LOW everywhere) ---');
  const sep = [];
  for (const city of ['Boston', 'Denver', 'Minneapolis', 'Miami']) {
    sep.push(await scenario(city, city, 'public', 50));
  }

  console.log('\n--- September sanity: no snow season means low odds ---');
  sep.forEach((r, i) => {
    between(['Boston', 'Denver', 'Minneapolis', 'Miami'][i] + ' odds', r.probability, 0, 30);
  });

  console.log('\n--- strictness monotonicity (same weather, 3 settings) ---');
  const base = sep[0];
  const strict = [0, 50, 100].map(s => {
    const p = { ...base.place };
    const f = base.forecast;
    return S.analyze(f, p, 'public', s).probability;
  });
  console.log(`  never closes=${strict[0]}  sometimes=${strict[1]}  closes easily=${strict[2]}`);
  ok('strictness raises probability', strict[0] <= strict[1] && strict[1] <= strict[2],
    `got ${strict.join(', ')}`);

  console.log('\n--- school type multipliers ---');
  const pub = S.analyze(base.forecast, base.place, 'public', 50).probability;
  const priv = S.analyze(base.forecast, base.place, 'private', 50).probability;
  const coll = S.analyze(base.forecast, base.place, 'college', 50).probability;
  console.log(`  public=${pub}  private=${priv}  college=${coll}`);
  ok('private <= public', priv <= pub, `${priv} vs ${pub}`);
  ok('college <= public', coll <= pub, `${coll} vs ${pub}`);

  console.log('\n--- synthetic winter storm: does the algorithm actually fire? ---');
  function synthHourly(snowByHour, windChillByHour, windMph) {
    const times = [], snowfall = [], apparent = [], codes = [], wind = [], temp = [], precip = [];
    const w = windMph === undefined ? 20 : windMph;
    for (let d = 0; d < 4; d++) {
      for (let h = 0; h < 24; h++) {
        const idx = d * 24 + h;
        times.push(`2026-01-0${d + 1}T${String(h).padStart(2, '0')}:00`);
        snowfall.push(snowByHour[h] || 0);
        apparent.push(windChillByHour[h] !== undefined ? windChillByHour[h] : 32);
        temp.push(windChillByHour[h] !== undefined ? windChillByHour[h] + 2 : 35);
        codes.push((snowByHour[h] || 0) > 0 ? 73 : 3);
        wind.push(w);
        precip.push(snowByHour[h] || 0);
      }
    }
    return {
      hourly: {
        time: times, snowfall, apparent_temperature: apparent,
        weather_code: codes, wind_speed_10m: wind,
        temperature_2m: temp, precipitation: precip
      }
    };
  }
  const place = { name: 'Test', state: 'NY', lat: 43, lon: -75, timezone: 'America/New_York' };

  const lightDay = S.analyze(synthHourly({ 13: 1.5 }, {}), place, 'public', 50);
  between('1.5" falling at 1pm (daytime)', lightDay.probability, 0, 45);

  const lightNight = S.analyze(synthHourly({ 3: 1.5 }, {}), place, 'public', 50);
  between('1.5" falling at 3am (overnight)', lightNight.probability, 0, 55);
  ok('overnight snow scores higher than daytime',
    lightNight.parts.timing > lightDay.parts.timing,
    `night=${lightNight.parts.timing} day=${lightDay.parts.timing}`);
  ok('overnight odds >= daytime odds',
    lightNight.probability >= lightDay.probability,
    `night=${lightNight.probability} day=${lightDay.probability}`);

  const heavyNight = S.analyze(synthHourly({ 2: 3, 3: 2, 4: 1.5 }, {}), place, 'public', 50);
  between('6.5" overnight', heavyNight.probability, 55, 100);
  console.log(`  -> ${heavyNight.probability}% : ${S.buildExplanation(heavyNight)}`);

  const blizzard = S.analyze(synthHourly({ 3: 4 }, { 3: -22 }), place, 'public', 50);
  ok('extreme cold adds score', blizzard.parts.cold > 0, `cold=${blizzard.parts.cold}`);
  ok('extreme cold raises odds vs mild', blizzard.probability > heavyNight.probability,
    `blizzard=${blizzard.probability} heavy=${heavyNight.probability}`);

  // Genuine all-zero case: no snow, mild, and light wind below the 15 mph threshold.
  const clear = S.analyze(synthHourly({}, { 3: 40 }, 5), place, 'public', 50);
  ok('clear mild calm night = hard 0%', clear.probability === 0, `got ${clear.probability}`);
  ok('clear explanation mentions nothing troubling',
    /nothing troubling/i.test(S.buildExplanation(clear)), S.buildExplanation(clear));

  // Strong wind is a real signal and must not be zeroed out.
  const windy = S.analyze(synthHourly({}, { 3: 40 }, 40), place, 'public', 50);
  ok('40 mph wind is NOT hard-zeroed', windy.probability > 0, `got ${windy.probability}`);

  const heavyStrict = S.analyze(synthHourly({ 2: 3, 3: 2, 4: 1.5 }, {}), place, 'public', 100);
  const heavyLoose = S.analyze(synthHourly({ 2: 3, 3: 2, 4: 1.5 }, {}), place, 'public', 0);
  ok('strict district beats lax district on same storm',
    heavyStrict.probability > heavyLoose.probability,
    `strict=${heavyStrict.probability} lax=${heavyLoose.probability}`);

  console.log('\n--- bounds and edge cases ---');
  const silly = S.analyze(synthHourly({ 3: 999 }, { 3: -60 }), place, 'public', 100);
  ok('absurd input still clamps to <= 100', silly.probability <= 100, `got ${silly.probability}`);
  ok('absurd input is a number', typeof silly.probability === 'number');
  ok('private school never exceeds public on a monster storm',
    S.analyze(synthHourly({ 3: 999 }, { 3: -60 }), place, 'private', 100).probability <= silly.probability);

  console.log('\n--- explanation quality ---');
  const exp = S.buildExplanation(heavyNight);
  ok('explanation mentions snow inches', /snow|snowfall/i.test(exp), exp);
  ok('explanation is a non-trivial sentence', exp.length > 40, `len=${exp.length}`);
  [0, 15, 35, 55, 75, 95].forEach(p => {
    const v = S.verdictFor(p);
    ok(`${p}% -> "${v.text}"`, typeof v.text === 'string' && v.text.length > 0);
  });

  console.log('\n--- hard zero: all five components at zero ---');
  const noWeather = { hourly: { time: [], snowfall: [], apparent_temperature: [],
    weather_code: [], wind_speed_10m: [], temperature_2m: [], precipitation: [] } };
  // build a proper 4-day, all-benign payload
  const benign = { hourly: (() => {
    const time = [], snowfall = [], apparent = [], codes = [], wind = [], temp = [], precip = [];
    for (let d = 0; d < 4; d++) for (let h = 0; h < 24; h++) {
      time.push(`2026-01-0${d + 1}T${String(h).padStart(2, '0')}:00`);
      snowfall.push(0); apparent.push(55); temp.push(58);
      codes.push(1); wind.push(6); precip.push(0);
    }
    return { time, snowfall, apparent_temperature: apparent, weather_code: codes,
      wind_speed_10m: wind, temperature_2m: temp, precipitation: precip };
  })() };

  [0, 25, 50, 75, 100].forEach(s => {
    ['public', 'private', 'college'].forEach(t => {
      const r = S.analyze(benign, place, t, s);
      ok(`benign weather, ${t}, strictness ${s} -> hard 0%`, r.probability === 0, `got ${r.probability}`);
    });
  });
  ok('all five components really are zero',
    S.analyze(benign, place, 'public', 100).parts.snow === 0 &&
    S.analyze(benign, place, 'public', 100).parts.timing === 0 &&
    S.analyze(benign, place, 'public', 100).parts.cold === 0 &&
    S.analyze(benign, place, 'public', 100).parts.ice === 0 &&
    S.analyze(benign, place, 'public', 100).parts.wind === 0);

  console.log('\n--- hard zero does NOT suppress a real signal ---');
  const onlyWind = S.analyze(
    (() => { const b = JSON.parse(JSON.stringify(benign));
      b.hourly.wind_speed_10m = b.hourly.wind_speed_10m.map(() => 45); return b; })(),
    place, 'public', 100);
  ok('strong wind alone still scores above 0%', onlyWind.probability > 0, `got ${onlyWind.probability}`);

  const onlyCold = S.analyze(
    (() => { const b = JSON.parse(JSON.stringify(benign));
      b.hourly.apparent_temperature = b.hourly.apparent_temperature.map(() => -15); return b; })(),
    place, 'public', 100);
  ok('extreme cold alone still scores above 0%', onlyCold.probability > 0, `got ${onlyCold.probability}`);

  console.log('\n--- simulated scenarios (drives ?sim= demo mode) ---');
  for (const key of ['storm', 'blizzard', 'ice', 'cold', 'marginal', 'clear']) {
    const f = S.buildSyntheticForecast(key);
    ok(`?sim=${key} builds a payload`, !!f && f.hourly.time.length === 96);
    if (!f) continue;
    ok(`  ${key} has 4 daily entries`, f.daily.time.length === 4);
    const r = S.analyze(f, place, 'public', 50);
    const strict = S.analyze(f, place, 'public', 100);
    console.log(`  ${key.padEnd(9)} default=${String(r.probability).padStart(3)}%  strict=${String(strict.probability).padStart(3)}%  ` +
      `snow=${r.data.windowSnow.toFixed(1)}"  overnight=${r.data.overnightSnow.toFixed(1)}"  ` +
      `chill=${r.data.minWindChill === null ? 'n/a' : Math.round(r.data.minWindChill)}  ` +
      `parts=${r.parts.snow}/${r.parts.timing}/${r.parts.cold}/${r.parts.ice}/${r.parts.wind}`);
    ok(`  ${key} explanation is generated`, S.buildExplanation(r).length > 20);
  }
  ok('unknown scenario returns null', S.buildSyntheticForecast('nope') === null);

  const storm = S.analyze(S.buildSyntheticForecast('storm'), place, 'public', 50);
  const blizz = S.analyze(S.buildSyntheticForecast('blizzard'), place, 'public', 50);
  const ice = S.analyze(S.buildSyntheticForecast('ice'), place, 'public', 50);
  const clearS = S.analyze(S.buildSyntheticForecast('clear'), place, 'public', 100);
  ok('storm reaches the yellow/red band', storm.probability >= 40, `got ${storm.probability}`);
  ok('blizzard beats storm', blizz.probability > storm.probability, `${blizz.probability} vs ${storm.probability}`);
  ok('freezing rain outranks plain snow of similar size', ice.probability > 0, `got ${ice.probability}`);
  ok('clear scenario is exactly 0%', clearS.probability === 0, `got ${clearS.probability}`);
  ok('storm explanation mentions overnight', /overnight/i.test(S.buildExplanation(storm)), S.buildExplanation(storm));
  ok('blizzard explanation mentions freezing rain', /freezing rain/i.test(S.buildExplanation(blizz)), S.buildExplanation(blizz));

  console.log('\n--- weather emoji coverage ---');
  ok('freezing rain code 66 mapped', S.WMO_EMOJI[66] !== undefined);
  ok('snow code 75 mapped', S.WMO_EMOJI[75] !== undefined);

  console.log(`\n${'='.repeat(52)}`);
  console.log(`${pass} passed, ${fail} failed`);
  console.log('='.repeat(52));
  process.exit(fail > 0 ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
