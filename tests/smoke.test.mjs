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

test('print stylesheet rules exist for clean paper receipts', () => {
  const css = readProjectFile('styles.css');
  assert.ok(css.includes('@media print'), 'Missing @media print block in styles.css');
  assert.ok(css.includes('#receipt-print-area'), 'Missing #receipt-print-area print styling');
});

test('engine.js and app.js pass Node syntax checks', () => {
  for (const script of ['engine.js', 'app.js']) {
    execFileSync(process.execPath, ['--check', path.join(ROOT, script)], { stdio: 'pipe' });
  }
});
