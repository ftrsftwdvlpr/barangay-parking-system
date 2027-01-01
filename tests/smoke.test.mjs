import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('every DOM ID referenced by app.js exists in index.html', () => {
  const html = readProjectFile('index.html');
  const appJs = readProjectFile('app.js');

  const htmlIds = new Set();
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) {
    htmlIds.add(match[1]);
  }

  const missing = [];
  for (const match of appJs.matchAll(/document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const id = match[1];
    if (!htmlIds.has(id)) {
      missing.push(id);
    }
  }

  // Also verify dynamic ID templates used in app.js
  const dynamicIds = [
    'view-overview',
    'view-parking',
    'view-violations',
    'view-settings',
    'cfg-motorcycle-slots',
    'cfg-motorcycle-base',
    'cfg-motorcycle-extra',
    'cfg-tricycle-slots',
    'cfg-tricycle-base',
    'cfg-tricycle-extra',
    'cfg-car-slots',
    'cfg-car-base',
    'cfg-car-extra'
  ];
  for (const id of dynamicIds) {
    if (!htmlIds.has(id)) missing.push(id);
  }

  assert.deepEqual(missing, [], `Missing DOM IDs in index.html: ${missing.join(', ')}`);
});

test('zero Unicode emojis across HTML, CSS, JS, and README', () => {
  const files = ['index.html', 'styles.css', 'engine.js', 'app.js', 'README.md'];
  const emojiRegex = /\p{Extended_Pictographic}/u;

  for (const file of files) {
    const content = readProjectFile(file);
    assert.equal(emojiRegex.test(content), false, `Found Unicode emoji in ${file}`);
  }
});

test('zero Utility Billing, Resident Directory, or browser dialog leftovers', () => {
  const files = ['index.html', 'engine.js', 'app.js'];
  const forbidden = [
    'kWh',
    'm³',
    'billing-form',
    'view-residents',
    'Senior Discount',
    'Utility Billing',
    'Resident Directory',
    'window.confirm(',
    'window.alert('
  ];

  for (const file of files) {
    const content = readProjectFile(file);
    for (const term of forbidden) {
      assert.equal(content.includes(term), false, `Found forbidden leftover "${term}" in ${file}`);
    }
  }
});

test('print stylesheet rules exist for clean paper receipts and dark-mode contrast', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('@media print'), 'Missing @media print block in styles.css');
  assert.ok(css.includes('#receipt-print-area'), 'Missing #receipt-print-area print styling');
  assert.ok(
    css.includes('--color-primary: #000000') && css.includes('--color-muted-foreground: #334155'),
    'Missing dark-mode print token overrides in @media print'
  );
});

test('Finding #1: [hidden] elements cannot be overridden by display: flex rules', () => {
  const css = readProjectFile('styles.css');
  assert.ok(
    /\[hidden\]\s*\{[^}]*display:\s*none\s*!important/i.test(css),
    'Missing global [hidden] { display: none !important; } rule in styles.css'
  );
});

test('Finding #3b & #4 & #8: app.js escapes slotId/hours, guards corrupt storage, and clears stale hold alert', () => {
  const appJs = readProjectFile('app.js');
  assert.equal(appJs.includes('data-slot-id="${slotId}"'), false, 'Unescaped slotId found in app.js');
  assert.equal(appJs.includes('>${t.hours} hr'), false, 'Unescaped t.hours found in app.js');
  assert.ok(appJs.includes('_corrupt_backup'), 'Missing corrupt localStorage backup safeguard in app.js');
  assert.ok(appJs.includes('clearGateHoldAlert'), 'Missing stale gate hold alert cleanup helper in app.js');
});

test('index.html uses cache-busting query versions on styles.css, engine.js, and app.js', () => {
  const html = readProjectFile('index.html');
  assert.match(html, /href="styles\.css\?v=\d+"/);
  assert.match(html, /src="engine\.js\?v=\d+"/);
  assert.match(html, /src="app\.js\?v=\d+"/);
});

test('sticky top navigation bar is not broken by overflow-x: hidden', () => {
  const css = readProjectFile('styles.css');
  assert.equal(css.includes('overflow-x: hidden'), false, 'overflow-x: hidden on html/body breaks position: sticky');
  assert.match(css, /\.topbar\s*\{[^}]*position:\s*sticky[^}]*top:\s*0/s);
});

test('dark-mode only: no light mode toggle exists and vehicle model/color inputs exist', () => {
  const html = readProjectFile('index.html');
  const css = readProjectFile('styles.css');
  assert.equal(html.includes('theme-toggle-btn'), false, 'Light mode toggle should be removed');
  assert.equal(css.includes('[data-theme="dark"]'), false, 'Light theme override block should be removed');
  assert.ok(html.includes('id="checkin-model"') && html.includes('id="checkin-color"'));
  assert.ok(html.includes('id="vio-model"') && html.includes('id="vio-color"'));
});

test('flat solid 3-color styling: zero CSS gradients or faded tint variables', () => {
  const css = readProjectFile('styles.css');
  assert.equal(css.includes('gradient('), false, 'No gradients allowed in styles.css');
  assert.equal(css.includes('--blue-tint'), false, 'No translucent tint variables allowed');
  assert.equal(css.includes('--red-tint'), false, 'No translucent tint variables allowed');
});

test('receipts specify Transportation and Vehicle Type instead of generic Vehicle Class, and status badge has spacing', () => {
  const appJs = readProjectFile('app.js');
  const css = readProjectFile('styles.css');
  assert.equal(appJs.includes("'Vehicle Class'"), false, 'Receipts should not use generic Vehicle Class label');
  assert.ok(appJs.includes("'Transportation'") && appJs.includes("'Vehicle Type'"));
  assert.ok(css.includes('.status-badge + .cell-secondary'), 'Missing vertical spacing between status badge and date');
});

test('engine.js and app.js pass Node syntax checks', () => {
  for (const script of ['engine.js', 'app.js']) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, script)], { stdio: 'pipe' });
  }
});
