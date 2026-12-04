import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access, readdir } from 'node:fs/promises';
const assets = new URL('../app/src/main/assets/', import.meta.url);
test('every local module and stylesheet referenced by an instrument ships in the Android asset tree', async () => {
  const files = (await readdir(assets)).filter((n) => n.endsWith('.js') || n === 'index.html');
  let checked = 0;
  for (const file of files) {
    const content = await readFile(new URL(file, assets), 'utf8');
    for (const [, path] of content.matchAll(/["'](?:\.\/)?([\w-]+\.(?:js|css))["']/g)) {
      await assert.doesNotReject(access(new URL(path, assets)), file + ' needs ' + path);
      checked++;
    }
  }
  assert.ok(checked >= 20);
});
