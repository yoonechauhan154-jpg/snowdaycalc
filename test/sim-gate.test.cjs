/* Proves ?sim= is local-only and cannot affect deployed visitors. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.join(__dirname, '..', 'assets', 'js', 'app.js');
const SRC = fs.readFileSync(APP, 'utf8');

let pass = 0, fail = 0;
function ok(label, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? ' :: ' + detail : ''}`); }
}
/* DOM stub that records what the app actually does. */
function makeEnv(hostname, search) {
  const record = { banners: [], fetches: [], resultsHidden: null };
  const byId = new Map();

  const stub = (id) => {
    const listeners = {};
    const el = {
      _id: id,
      value: id === 'strictness' ? '50' : (id === 'school-type' ? 'public' : '0'),
      textContent: '', hidden: true, placeholder: '', title: '',
      style: {}, classList: { add() {}, remove() {} },
      setAttribute() {}, getBoundingClientRect: () => ({}),
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      dispatchEvent(ev) {
        (listeners[ev && ev.type] || []).forEach(fn => fn.call(el, ev));
        return true;
      },
      appendChild() {}, remove() {},
      insertBefore(child) { if (id === 'results') record.banners.push(child); },
      querySelector(sel) { return sel === '.demo-banner' ? { remove() {} } : null; },
      parentNode: { insertBefore() {}, querySelector: () => null }
    };
    return el;
  };

  const document = {
    getElementById: (id) => {
      if (!byId.has(id)) byId.set(id, stub(id));
      return byId.get(id);
    },
    querySelector: () => stub('q'),
    querySelectorAll: () => [],
    addEventListener() {},
    createElement: (tag) => ({ className: '', innerHTML: '', textContent: '', tag, appendChild() {} })
  };

  const fetchCalls = [];
  const sandbox = {
    document,
    window: { location: { hostname, search }, addEventListener() {} },
    navigator: {}, console,
    Promise, URLSearchParams, setTimeout, Math, Object, Intl, Date,
    parseInt, parseFloat, isFinite, String, Number, Error,
    Event: function (type, opts) {
      this.type = type;
      this.cancelable = !!(opts && opts.cancelable);
      this.defaultPrevented = false;
      this.preventDefault = function () { this.defaultPrevented = true; };
      Object.assign(this, opts || {});
    },
    fetch: (url) => {
      fetchCalls.push(url);
      record.fetches.push(url);
      return Promise.reject(new Error('network disabled in test'));
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  return { sandbox, record };
}

function run(hostname, search) {
  const { sandbox, record } = makeEnv(hostname, search);
  vm.runInContext(SRC, sandbox);
  return { api: sandbox.window.SnowDayCalc, record };
}

/* geocode() issues its fetch inside a promise .catch(), so the network call
   happens on a later microtask. Drain the queue before asserting on fetches. */
async function settle() {
  for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r));
}

(async function main() {

console.log('=== ?sim= is gated to loopback hosts only ===\n');

const LOCAL = ['localhost', '127.0.0.1', '::1', '[::1]'];
const REMOTE = ['example.com', 'www.snowdaycalc.com', 'snowdaycalc.com', '0.0.0.0', '192.168.1.5', '', 'localhost.evil.com'];

console.log('-- host classification --');
for (const h of LOCAL) {
  const { api } = run(h, '');
  ok(`${h || '(empty)'} classified local`, api.isLocalHost() === true);
}
for (const h of REMOTE) {
  const { api } = run(h, '');
  ok(`${h} classified NOT local`, api.isLocalHost() === false);
}

console.log('\n-- sim actually renders on loopback --');
for (const h of ['localhost', '127.0.0.1']) {
  const { record } = run(h, '?sim=storm');
  ok(`${h}: ?sim=storm rendered a demo banner`, record.banners.length === 1,
    `banners=${record.banners.length}`);
  ok(`${h}: no network call for sim`, record.fetches.length === 0);
}

console.log('\n-- sim is ignored on deployed hosts --');
for (const h of ['example.com', 'www.snowdaycalc.com', 'localhost.evil.com', '0.0.0.0']) {
  const { record } = run(h, '?sim=storm');
  ok(`${h}: ?sim=storm produced NO demo banner`, record.banners.length === 0,
    `banners=${record.banners.length}`);
}

console.log('\n-- a remote visitor passing ?sim= and ?loc= still gets live data --');
await settle();
{
  const { record } = run('example.com', '?sim=storm&loc=10001');
  await settle();
  ok('no demo banner leaked to remote', record.banners.length === 0);
  ok('live geocoding was attempted instead', record.fetches.length >= 1,
    `fetches=${record.fetches.length}`);
  ok('the request went to the real geocoding endpoint',
    /geocoding-api\.open-meteo\.com/.test(record.fetches[0] || ''),
    record.fetches[0]);
  ok('the request was NOT a simulation path', !/storm|Demo/.test(record.fetches[0] || ''));
  ok('the real location was used, not the scenario', /10001/.test(record.fetches[0] || ''),
    record.fetches[0]);
}

console.log('\n-- ?loc= alone still works everywhere (share links) --');
for (const h of ['localhost', 'example.com']) {
  const { record } = run(h, '?loc=60601');
  await settle();
  ok(`${h}: ?loc= triggers live fetch`, record.fetches.length >= 1, `fetches=${record.fetches.length}`);
  ok(`${h}: ?loc= shows no demo banner`, record.banners.length === 0);
}

console.log('\n-- remote visitor with only ?sim= gets a blank form, not fake data --');
{
  const { record } = run('example.com', '?sim=blizzard');
  await settle();
  ok('no banner, no fetch, no fabricated result',
    record.banners.length === 0 && record.fetches.length === 0);
}

console.log('\n-- the gate is not bypassable via a repeated sim param --');
{
  const { record } = run('example.com', '?loc=10001&sim=clear&sim=storm');
  await settle();
  ok('still live-only', record.banners.length === 0 && record.fetches.length >= 1,
    `banners=${record.banners.length} fetches=${record.fetches.length}`);
}

console.log(`\n${'='.repeat(50)}`);
console.log(`${pass} passed, ${fail} failed`);
console.log('='.repeat(50));
process.exit(fail > 0 ? 1 : 0);

})().catch(e => { console.error('FATAL', e); process.exit(1); });
