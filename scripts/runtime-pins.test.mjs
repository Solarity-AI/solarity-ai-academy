// SPDX-FileCopyrightText: 2026 Solarity AI LLC <https://solarityai.com>
// SPDX-License-Identifier: LicenseRef-Solarity-AI-Use
// Guards that the Node version pins agree: package.json engines, .nvmrc and every workflow's node-version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

const floor = Number(/>=\s*(\d+)/.exec(JSON.parse(read('package.json')).engines.node)?.[1]);

test('engines.node has a numeric floor', () => {
  assert.ok(Number.isInteger(floor) && floor > 0);
});

test('.nvmrc major satisfies the engines floor', () => {
  const major = Number(/^v?(\d+)/.exec(read('.nvmrc').trim())?.[1]);
  assert.ok(major >= floor, `.nvmrc ${major} is below engines floor ${floor}`);
});

test('every workflow node-version satisfies the engines floor', () => {
  const dir = new URL('.github/workflows/', root);
  for (const f of readdirSync(dir).filter((n) => /\.ya?ml$/.test(n))) {
    for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/node-version:\s*['"]?v?(\d+)/g)) {
      assert.ok(Number(m[1]) >= floor, `${f} uses Node ${m[1]}, below engines floor ${floor}`);
    }
  }
});
