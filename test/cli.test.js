import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { VERSION } from '../dist/version.js';

const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const FAKE_API = new URL('./fake-api.js', import.meta.url).href;

async function run(args, { cwd, env = { PIXELCUT_API_KEY: 'test-key' } } = {}) {
  cwd ??= await mkdtemp(join(tmpdir(), 'pixelcut-'));
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ['--import', FAKE_API, CLI, ...args],
      { cwd, env: { PATH: process.env.PATH, ...env } },
      (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr, cwd }),
    );
  });
}

test('the version matches package.json', async () => {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, version);
  assert.equal((await run(['--version'])).stdout.trim(), version);
});

test('help needs no API key', async () => {
  assert.match((await run(['--help'], { env: {} })).stdout, /product-photo/);
  assert.match((await run(['product-photo', '--help'], { env: {} })).stdout, /--size/);
});

test('saves next to you, without replacing an earlier result', async () => {
  const args = ['product-photo', 'https://example.com/mug.jpg', '--size', '1200x1600'];
  const { cwd, stdout } = await run(args);
  assert.equal(stdout, 'Saved mug-product-photo.jpg\n');
  await run(args, { cwd });
  assert.deepEqual((await readdir(cwd)).sort(), ['mug-product-photo-2.jpg', 'mug-product-photo.jpg']);
});

test('the output extension sets the format', async () => {
  const { cwd, stdout } = await run(['product-photo', 'https://example.com/mug.jpg', '-o', 'out.png', '--json']);
  assert.equal(JSON.parse(stdout).output, 'out.png');
  assert.equal(JSON.parse(await readFile(join(cwd, 'out.png'), 'utf8')).output_format, 'png');
});

test('a folder as output fails before the edit is paid for', async () => {
  const { code, stderr } = await run(['upscale', 'https://example.com/mug.jpg', '-o', '.']);
  assert.equal(code, 2);
  assert.equal(stderr, 'Error: . is a folder\n');
});

test('odd characters in a URL do not lose the result', async () => {
  const { stdout } = await run(['upscale', 'https://example.com/50%off.jpg']);
  assert.equal(stdout, 'Saved 50%off-upscale.jpg\n');
});

test('a result that cannot be saved is still reachable', async () => {
  const { code, stderr } = await run(['upscale', 'https://example.com/mug.jpg', '-o', '/dev/null/out.jpg', '--json']);
  assert.equal(code, 1);
  assert.equal(JSON.parse(stderr).url, 'https://results.test/result.jpg');
});

test('errors are readable, and JSON on request', async () => {
  const missing = await run(['credits', '--json'], { env: {} });
  assert.equal(missing.code, 1);
  assert.equal(JSON.parse(missing.stderr).error_code, 'missing_api_key');

  const usage = await run(['upscale', 'https://example.com/mug.jpg', '--scale', '3']);
  assert.equal(usage.code, 2);
  assert.equal(usage.stderr, 'Error: --scale must be one of: 2, 4\n');

  assert.equal((await run(['nope'])).code, 2);
  assert.equal((await run(['upscale', 'missing.jpg'])).code, 1);
});
