# Pixelcut for Node.js

[![npm version](https://img.shields.io/npm/v/pixelcut)](https://www.npmjs.com/package/pixelcut) [![Tests](https://github.com/pixelcutai/pixelcut-node/actions/workflows/test.yml/badge.svg)](https://github.com/pixelcutai/pixelcut-node/actions/workflows/test.yml) [![MIT License](https://img.shields.io/npm/l/pixelcut)](LICENSE)

The official Node.js library and command line tool for the [Pixelcut API](https://www.pixelcut.ai/api). Make product photos, remove image and video backgrounds, upscale images, and more, from JavaScript, TypeScript or your terminal.

![A photo of an armchair in a living room, and the same armchair centered on white with a soft shadow](assets/product-photo.jpg)

- **One call per job.** Pass a file path, URL or bytes and save the result.
- **No dependencies.** Needs Node.js 20.19 or later.
- **Typed.** Every option is documented in your editor.

Using Python? See [pixelcut-python](https://github.com/pixelcutai/pixelcut-python).

## Get started

1. [Get an API key](https://www.pixelcut.ai/developer-settings) and set it as `PIXELCUT_API_KEY`:

   ```bash
   export PIXELCUT_API_KEY="your-key"
   ```

2. Make a product photo:

   ```bash
   npx pixelcut product-photo https://cdn3.pixelcut.app/product.jpg --size 2000 -o listing.jpg
   ```

Or install the library:

```bash
npm install pixelcut
```

```js
import { Pixelcut } from 'pixelcut';

const pixelcut = new Pixelcut();

const photo = await pixelcut.productPhoto('https://cdn3.pixelcut.app/product.jpg', { size: 2000 });
await photo.save('listing.jpg');
```

Keep your API key on a server. Don't put it in code that runs in a browser or app.

## Examples

### Make a product photo

Removes the background, centers the product and adds even margins, so every listing in a catalog lines up.

```js
const photo = await pixelcut.productPhoto('mug.jpg', {
  size: { width: 1600, height: 2000 },
  background: '#f5f5f5',
  margin: '10%',
  shadow: 'natural',
});
await photo.save('mug-listing.jpg');
```

`background` also takes `'transparent'` or an image, such as `{ url: 'https://example.com/studio.jpg' }`. Add your logo with `watermark`.

### Remove the background from an image

```js
const cutout = await pixelcut.removeBackground('portrait.jpg');
await cutout.save('cutout.png');
```

### Upscale an image

```js
const large = await pixelcut.upscale('photo.jpg', { scale: 4 });
await large.save('photo-4x.jpg');
```

### Process a folder of photos

```js
import { readdir } from 'node:fs/promises';
import { parse } from 'node:path';

for (const file of await readdir('photos')) {
  const photo = await pixelcut.productPhoto(`photos/${file}`, { size: 2000, format: 'jpeg' });
  await photo.save(`listings/${parse(file).name}.jpg`);
}
```

### Extend, retouch and restyle

```js
// Add 500 pixels to each side
await pixelcut.outpaint('photo.jpg', { left: 500, right: 500 });

// Remove whatever is white on the mask
await pixelcut.inpaint('photo.jpg', { mask: 'mask.png' });

// Put the product in a new scene
await pixelcut.generateBackground('mug.jpg', { prompt: 'on a wooden table in morning light' });

// Show a garment on a person
await pixelcut.tryOn('person.jpg', { garment: 'jacket.jpg' });
```

### Make videos

These wait until the video is ready.

```js
// Turn a photo into a looping video
const loop = await pixelcut.loopVideo('mug.jpg', { motion: 'spin' });
await loop.save('mug.mp4');

// Remove a video's background. The video must be at a public URL.
const clip = await pixelcut.removeVideoBackground('https://example.com/clip.mp4', {
  background: 'transparent',
  format: 'webm_vp9',
});
await clip.save('clip.webm');
```

## Results

Every tool returns a result with:

- `save(path)`: download to a file
- `bytes()`: download into memory
- `url`: a temporary link

Check your balance with `await pixelcut.credits()`. It is `null` if you are billed by invoice.

## Command line

```bash
npx pixelcut product-photo mug.jpg --size 2000 --margin 7% --shadow natural
npx pixelcut remove-background portrait.jpg -o cutout.png
npx pixelcut upscale photo.jpg --scale 4
npx pixelcut credits
```

Run `npx pixelcut --help` for every command, or `npx pixelcut <command> --help` for its options. Without `-o`, results are saved in the current folder under a new name, such as `mug-product-photo.jpg`.

## Use with AI agents

Coding agents such as Claude Code, Codex and Cursor can run the command line tool directly. Add `--json` for output that is easy to parse:

```bash
npx pixelcut product-photo mug.jpg --size 2000 --json
# {"output":"mug-product-photo.jpg","url":"https://..."}
```

Errors go to stderr as `{"error":"...","error_code":"..."}` with a non-zero exit code. The machine needs `PIXELCUT_API_KEY` and network access to `*.pixelcut.ai` and to the host in the result `url`.

For chat assistants, use the [Pixelcut MCP server](https://www.pixelcut.ai/mcp) at `https://mcp.pixelcut.ai/mcp`. It signs in with a Pixelcut account instead of an API key.

## Errors

Failed calls throw a `PixelcutError` with a `code`, and the HTTP `status` if there was a response.

```js
import { PixelcutError } from 'pixelcut';

try {
  await pixelcut.upscale('photo.jpg');
} catch (error) {
  if (error instanceof PixelcutError && error.code === 'insufficient_api_credits') {
    // Top up at https://www.pixelcut.ai/developer-settings
  }
  throw error;
}
```

Rate-limited calls are retried for you. Edits that fail for any other reason are not, because a retry could be charged twice.

If a video takes longer than 15 minutes, the error has a `jobId`. Any other error while waiting has one too. Carry on waiting with `pixelcut.waitForVideo('loop', error.jobId)`.

## Credits

Each call uses API credits from your Pixelcut account. Eligible new accounts get 50 free credits, and [monthly plans](https://www.pixelcut.ai/docs/developer-guide/getting-started/pricing) start at 1,000 credits for $10.

| Tool | Credits |
| --- | --- |
| Product photo | 5 |
| Background removal | 2, or 5 with an AI shadow |
| Upscale | 2 at 2x, 4 at 4x |
| Outpaint | 5 |
| Inpaint | 3 fast, 5 generative |
| Generate background | 4 |
| Virtual try-on | 10 |
| Video background removal | 1 per 30 frames |
| Looping video | 4, 8 or 16 per second at 480p, 768p or 1080p |

## Limits

| Tool | Image types | Largest image |
| --- | --- | --- |
| Product photo, background removal | JPEG, PNG, WebP, HEIC, HEIF, AVIF | 50 MiB, 10,000 pixels per side |
| Inpaint | JPEG, PNG | 25 MiB, 4,096 pixels per side |
| Other image tools | JPEG, PNG | 25 MiB, 6,000 pixels per side |

- Result links stop working after 24 hours, so save the files you want to keep.

## Links

- [`pixelcut` on npm](https://www.npmjs.com/package/pixelcut)
- [API documentation](https://www.pixelcut.ai/docs) and [OpenAPI spec](https://www.pixelcut.ai/openapi.json)
- [Pixelcut for Python](https://github.com/pixelcutai/pixelcut-python), or [`pixelcut-ai` on PyPI](https://pypi.org/project/pixelcut-ai/)
- [Pixelcut for ComfyUI](https://github.com/pixelcutai/comfyui-pixelcut)
- [Report a bug](https://github.com/pixelcutai/pixelcut-node/issues), or email [api@pixelcut.ai](mailto:api@pixelcut.ai)

Released under the [MIT License](LICENSE). Use of the API is covered by the [API terms](https://www.pixelcut.ai/api-terms).
