/* Renders assets/og-image.svg to og-image.png at exactly 1200x630.
 *
 *   node build/render-og.cjs
 *
 * There is no image library available here, so this drives the headless Chrome
 * that already exists on this machine to rasterise the vector. Same approach as
 * the visual checks used elsewhere in this project.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SVG = path.join(ROOT, 'assets', 'og-image.svg');
const OUT = path.join(ROOT, 'og-image.png');
const W = 1200, H = 630;

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
];

const chrome = CHROME_CANDIDATES.find(p => fs.existsSync(p));
if (!chrome) {
  console.error('No Chromium-based browser found. Tried:\n  ' + CHROME_CANDIDATES.join('\n  '));
  process.exit(1);
}

if (!fs.existsSync(SVG)) {
  console.error(`Missing source SVG: ${SVG}`);
  process.exit(1);
}

/* Inline the SVG into a bare document so the raster is exactly the canvas with
   no browser margin, scrollbar, or default body background. */
const svg = fs.readFileSync(SVG, 'utf8')
  .replace(/^<\?xml[^>]*\?>\s*/, '')
  .replace(/\swidth="\d+"\s+height="\d+"/, ' width="1200" height="630"');

const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:#fff}
  svg{display:block;width:${W}px;height:${H}px}
</style></head><body>${svg}</body></html>`;

const tmpHtml = path.join(os.tmpdir(), 'og-render.html');
const tmpProfile = path.join(os.tmpdir(), 'og-render-profile');
fs.writeFileSync(tmpHtml, html, 'utf8');
fs.rmSync(tmpProfile, { recursive: true, force: true });
if (fs.existsSync(OUT)) fs.rmSync(OUT);

execFileSync(chrome, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--force-device-scale-factor=1',
  `--user-data-dir=${tmpProfile}`,
  `--window-size=${W},${H}`,
  '--virtual-time-budget=8000',
  `--screenshot=${OUT}`,
  'file:///' + tmpHtml.replace(/\\/g, '/')
], { stdio: 'ignore' });

fs.rmSync(tmpHtml, { force: true });
fs.rmSync(tmpProfile, { recursive: true, force: true });

if (!fs.existsSync(OUT)) {
  console.error('Render produced no file');
  process.exit(1);
}

/* Verify the pixel dimensions rather than trusting the window size. */
const buf = fs.readFileSync(OUT);
if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  console.log(`wrote og-image.png — ${w}x${h}, ${(buf.length / 1024).toFixed(1)} KB`);
  if (w !== W || h !== H) {
    console.error(`ERROR: expected ${W}x${H}, got ${w}x${h}`);
    process.exit(1);
  }
  if (buf.length < 8000) {
    console.error('ERROR: file is suspiciously small — the SVG may not have rendered');
    process.exit(1);
  }
  console.log('dimensions OK');
} else {
  console.error('Output is not a valid PNG');
  process.exit(1);
}
