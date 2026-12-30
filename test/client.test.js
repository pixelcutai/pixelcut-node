import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { Pixelcut, PixelcutError } from '../dist/index.js';
import { JPEG, startServer } from './server.js';

const URL_IN = 'https://example.com/mug.jpg';

async function setup(t, respond, options) {
  const server = await startServer(t, respond);
  return { ...server, client: new Pixelcut({ apiKey: 'test-key', baseUrl: server.baseUrl, ...options }) };
}

test('a missing API key says where to get one', () => {
  delete process.env.PIXELCUT_API_KEY;
  assert.throws(() => new Pixelcut(), (error) => {
    assert.ok(error instanceof PixelcutError);
    assert.equal(error.code, 'missing_api_key');
    assert.match(error.message, /developer-settings/);
    return true;
  });
});

test('URLs are sent as JSON', async (t) => {
  const { client, requests } = await setup(t);
  await client.productPhoto(URL_IN, {
    size: 2000,
    background: '#f0a',
    margin: '7%',
    shadow: { type: 'drop', color: '#102030' },
    watermark: { url: 'https://example.com/logo.png', removeBackground: true },
    format: 'jpeg',
  });
  assert.equal(requests[0].path, '/v1/product-photo');
  assert.equal(requests[0].headers['x-api-key'], 'test-key');
  assert.equal(requests[0].headers.accept, 'application/json');
  assert.deepEqual(requests[0].json, {
    image_url: URL_IN,
    image_size: { width: 2000, height: 2000 },
    background: { mode: 'Color', color: { r: 255, g: 0, b: 170 } },
    margin: { all: '7%' },
    shadow: { type: 'Drop', drop: { color: { r: 16, g: 32, b: 48 } } },
    watermark: { image_url: 'https://example.com/logo.png', remove_background: true },
    output_format: 'jpeg',
  });
});

test('paths, file URLs, bytes and blobs are uploaded with the right type', async (t) => {
  const { client, requests } = await setup(t);
  const path = join(await mkdtemp(join(tmpdir(), 'pixelcut-')), 'mug.jpg');
  await writeFile(path, JPEG);
  for (const input of [path, pathToFileURL(path), JPEG, new Blob([JPEG])]) {
    await client.productPhoto(input, { size: { width: 800, height: 600 }, background: 'transparent' });
    const { form } = requests.at(-1);
    const file = form.get('image');
    assert.equal(file.type, 'image/jpeg');
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), JPEG);
    assert.equal(form.get('image_size'), '{"width":800,"height":600}');
    assert.equal(form.get('background'), '{"mode":"Transparent"}');
    assert.equal(form.has('margin'), false);
  }
});

test('each image tool calls its endpoint', async (t) => {
  const { client, requests } = await setup(t);
  const mask = 'https://example.com/mask.png';
  const cases = [
    [
      () => client.removeBackground(URL_IN, { shadow: true, crop: true, margin: { top: '5%' } }),
      '/v1/remove-background',
      { format: 'png', shadow: { enabled: true }, crop: true, margin_top: '5%' },
    ],
    [() => client.upscale(URL_IN), '/v1/upscale', { scale: 2 }],
    [() => client.outpaint(URL_IN, { left: 100, format: 'png' }), '/v1/outpaint', { left: 100, output_format: 'png' }],
    [() => client.inpaint(URL_IN, { mask }), '/v1/inpaint', { mask_url: mask }],
    [
      () => client.generateBackground(URL_IN, { prompt: 'a beach', negativePrompt: 'people' }),
      '/v1/generate-background',
      { prompt: 'a beach', negative_prompt: 'people' },
    ],
  ];
  for (const [call, path, fields] of cases) {
    await call();
    assert.equal(requests.at(-1).path, path);
    assert.deepEqual(requests.at(-1).json, { image_url: URL_IN, ...fields });
  }
  await client.tryOn(URL_IN, { garment: 'https://example.com/shirt.jpg', removeBackground: true });
  assert.equal(requests.at(-1).path, '/v1/try-on');
  assert.deepEqual(requests.at(-1).json, {
    person_image_url: URL_IN,
    garment_image_url: 'https://example.com/shirt.jpg',
    remove_background: 'true',
  });
});

test('a URL and a file can be mixed', async (t) => {
  const { client, requests } = await setup(t);
  await client.inpaint(URL_IN, { mask: JPEG });
  assert.equal(requests[0].form.get('image_url'), URL_IN);
  assert.equal(requests[0].form.get('mask').size, JPEG.length);
});

test('results download without sending the API key', async (t) => {
  const { client, requests } = await setup(t);
  const result = await client.upscale(URL_IN);
  const path = join(await mkdtemp(join(tmpdir(), 'pixelcut-')), 'new/folder/out.jpg');
  await result.save(path);
  assert.deepEqual(new Uint8Array(await readFile(path)), JPEG);
  assert.equal(requests.at(-1).path, '/files/result.jpg');
  assert.equal(requests.at(-1).headers['x-api-key'], undefined);
});

test('API errors carry the code and status', async (t) => {
  const { client, requests } = await setup(t, () => ({
    status: 403,
    body: { error: 'Insufficient credits available', error_code: 'insufficient_api_credits' },
  }));
  await assert.rejects(client.upscale(URL_IN), {
    name: 'PixelcutError',
    message: 'Insufficient credits available',
    code: 'insufficient_api_credits',
    status: 403,
  });
  assert.equal(requests.length, 1);
});

test('rate limits are retried, then reported', async (t) => {
  const limited = { status: 429, body: 'Too Many Requests', headers: { 'retry-after': '0' } };
  const recovers = await setup(t, (_, count) => (count === 1 ? limited : undefined));
  await recovers.client.upscale(JPEG);
  assert.equal(recovers.requests.length, 2);
  assert.equal(recovers.requests[1].form.get('image').size, JPEG.length);

  const stuck = await setup(t, () => limited, { maxRetries: 1 });
  await assert.rejects(stuck.client.upscale(URL_IN), { code: 'rate_limited', status: 429 });
  assert.equal(stuck.requests.length, 2);
});

test('edits are not repeated after a server error, because they may have been charged', async (t) => {
  const { client, requests } = await setup(t, () => ({ status: 500, body: 'oops' }));
  await assert.rejects(client.upscale(URL_IN), { code: 'unexpected_response', status: 500 });
  assert.equal(requests.length, 1);
});

test('credits are returned as a number, and the read is retried after a server error', async (t) => {
  const { client, requests } = await setup(t, (_, count) =>
    count === 1 ? { status: 500, body: '' } : { body: { credits_remaining: '42' } },
  );
  assert.equal(await client.credits(), 42);
  assert.equal(requests.length, 2);
});

test('a slow request times out', async (t) => {
  const { client } = await setup(t, undefined, { timeout: 1 });
  await assert.rejects(client.upscale(URL_IN), { code: 'timeout' });
});

test('requests can be aborted', async (t) => {
  const { client } = await setup(t);
  await assert.rejects(client.upscale(URL_IN, { signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('redirects are refused so the API key stays with the API', async (t) => {
  const { client, requests } = await setup(t, () => ({ status: 307, headers: { location: '/elsewhere' } }));
  await assert.rejects(client.upscale(URL_IN), { code: 'connection_error' });
  assert.equal(requests.length, 1);
});

test('videos are waited for', async (t) => {
  const { client, requests, baseUrl } = await setup(t, ({ method }, count) => {
    if (method === 'POST') return { status: 202, body: { job_id: 'job-1', status: 'pending' } };
    if (count === 2) return { body: { job_id: 'job-1', status: 'running' } };
    return { body: { status: 'completed', result_url: 'https://example.com/out.mp4' } };
  });
  assert.ok(baseUrl);
  const result = await client.loopVideo(URL_IN, { duration: 5, audio: false });
  assert.equal(result.url, 'https://example.com/out.mp4');
  assert.deepEqual(requests[0].json, { image_url: URL_IN, duration: 5, include_audio: false });
  assert.equal(requests[1].path, '/v1/video/loop/job/job-1');
});

test('video failures and timeouts keep the job ID', async (t) => {
  const failed = await setup(t, ({ method }) =>
    method === 'POST' ? { body: { job_id: 'job-1' } } : { body: { status: 'failed', error: { message: 'Too dark' } } },
  );
  await assert.rejects(failed.client.removeVideoBackground('https://example.com/in.mp4', { background: 'transparent' }), {
    code: 'job_failed',
    message: 'Too dark',
    jobId: 'job-1',
  });
  assert.deepEqual(failed.requests[0].json, {
    video_url: 'https://example.com/in.mp4',
    background_color: 'transparent',
  });

  const slow = await setup(t, () => ({ body: { status: 'running' } }));
  await assert.rejects(slow.client.waitForVideo('loop', 'job-2', { timeout: 100 }), { code: 'timeout', jobId: 'job-2' });
});

test('an error while waiting for a video keeps the job ID', async (t) => {
  const { client } = await setup(
    t,
    ({ method }) => (method === 'POST' ? { body: { job_id: 'job-1' } } : { status: 503, body: '' }),
    { maxRetries: 0 },
  );
  await assert.rejects(client.loopVideo(URL_IN), { code: 'unexpected_response', status: 503, jobId: 'job-1' });
});

test('video backgrounds take the same colors as photos', async (t) => {
  const { client, requests } = await setup(t, ({ method }) =>
    method === 'POST' ? { body: { job_id: 'job-1' } } : { body: { status: 'completed', result_url: 'https://x.test/a' } },
  );
  await client.removeVideoBackground('https://example.com/in.mp4', { background: 'f0a' });
  assert.equal(requests[0].json.background_color, '#ff00aa');
});

test('accounts billed by invoice have no balance', async (t) => {
  const { client } = await setup(t, () => ({ body: { credits_consumed: 12 } }));
  assert.equal(await client.credits(), null);
});

test('a bad color fails before any request', async (t) => {
  const { client, requests } = await setup(t);
  assert.throws(() => client.productPhoto(URL_IN, { background: 'white' }), { code: 'invalid_parameter' });
  assert.equal(requests.length, 0);
});
