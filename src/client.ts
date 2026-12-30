import { setTimeout as sleep } from 'node:timers/promises';
import { PixelcutError } from './error.js';
import { fetchBytes } from './http.js';
import { loadImage } from './image.js';
import { productPhotoFields, removeBackgroundFields, videoBackgroundField } from './fields.js';
import { PixelcutResult } from './result.js';
import type {
  GenerateBackgroundOptions,
  ImageInput,
  InpaintOptions,
  LoopVideoOptions,
  OutpaintOptions,
  PixelcutOptions,
  ProductPhotoOptions,
  RemoveBackgroundOptions,
  RemoveVideoBackgroundOptions,
  RequestOptions,
  TryOnOptions,
  UpscaleOptions,
  VideoJobType,
  VideoOptions,
} from './types.js';
import { VERSION } from './version.js';

type Fields = Record<string, unknown>;

interface ApiResponse {
  result_url?: string;
  job_id?: string;
  status?: string;
  error?: { message?: string };
  credits_remaining?: number | string;
}

const POLL_INTERVAL = 2_000;
// undici's default headersTimeout ends any longer request
const MAX_TIMEOUT = 300_000;

export class Pixelcut {
  readonly #apiKey: string;
  readonly #baseUrl: string;
  readonly #timeout: number;
  readonly #maxRetries: number;

  constructor(options: PixelcutOptions = {}) {
    const apiKey = options.apiKey ?? process.env.PIXELCUT_API_KEY;
    if (!apiKey) {
      throw new PixelcutError(
        'No API key. Get one at https://www.pixelcut.ai/developer-settings, then set PIXELCUT_API_KEY or pass { apiKey }.',
        'missing_api_key',
      );
    }
    this.#apiKey = apiKey;
    this.#baseUrl = (options.baseUrl ?? 'https://api.developer.pixelcut.ai').replace(/\/+$/, '');
    this.#timeout = Math.min(options.timeout ?? MAX_TIMEOUT, MAX_TIMEOUT);
    this.#maxRetries = options.maxRetries ?? 3;
  }

  /** Turn a photo of a product into a catalog image: background removed, product centered on a canvas of the size you choose. */
  productPhoto(image: ImageInput, options: ProductPhotoOptions = {}): Promise<PixelcutResult> {
    return this.#edit('/v1/product-photo', { image }, productPhotoFields(options), options);
  }

  /** Cut the subject out of an image. */
  removeBackground(image: ImageInput, options: RemoveBackgroundOptions = {}): Promise<PixelcutResult> {
    return this.#edit('/v1/remove-background', { image }, removeBackgroundFields(options), options);
  }

  /** Increase resolution by 2x or 4x, up to 6000x6000. */
  upscale(image: ImageInput, options: UpscaleOptions = {}): Promise<PixelcutResult> {
    return this.#edit('/v1/upscale', { image }, { scale: options.scale ?? 2 }, options);
  }

  /** Extend an image past its edges with generated content. */
  outpaint(image: ImageInput, options: OutpaintOptions): Promise<PixelcutResult> {
    const { left, right, top, bottom, creativity, format } = options;
    return this.#edit(
      '/v1/outpaint',
      { image },
      { left, right, top, bottom, creativity, output_format: format },
      options,
    );
  }

  /** Remove the area marked on a mask and fill it to match its surroundings. */
  inpaint(image: ImageInput, options: InpaintOptions): Promise<PixelcutResult> {
    return this.#edit('/v1/inpaint', { image, mask: options.mask }, { mode: options.mode }, options);
  }

  /** Place the subject of an image in a new scene. */
  generateBackground(image: ImageInput, options: GenerateBackgroundOptions): Promise<PixelcutResult> {
    const { prompt, negativePrompt, scene } = options;
    return this.#edit('/v1/generate-background', { image }, { prompt, negative_prompt: negativePrompt, scene }, options);
  }

  /** Dress a person in a garment. */
  tryOn(person: ImageInput, options: TryOnOptions): Promise<PixelcutResult> {
    return this.#edit(
      '/v1/try-on',
      { person_image: person, garment_image: options.garment },
      {
        preprocess_garment: options.preprocessGarment?.toString(),
        remove_background: options.removeBackground?.toString(),
      },
      options,
    );
  }

  /** Turn an image into a seamless looping MP4, and wait for it. */
  loopVideo(image: ImageInput, options: LoopVideoOptions = {}): Promise<PixelcutResult> {
    const { prompt, duration, resolution, motion, audio } = options;
    return this.#video('loop', { image }, { prompt, duration, resolution, motion, include_audio: audio }, options);
  }

  /** Remove the background from a video at a public URL, and wait for it. */
  removeVideoBackground(url: string | URL, options: RemoveVideoBackgroundOptions = {}): Promise<PixelcutResult> {
    return this.#video(
      'remove-background',
      {},
      { video_url: String(url), background_color: videoBackgroundField(options.background), output_format: options.format },
      options,
    );
  }

  /** Wait for a video job that has already started, such as one that timed out. */
  async waitForVideo(type: VideoJobType, jobId: string, options: VideoOptions = {}): Promise<PixelcutResult> {
    const timeout = options.timeout ?? 900_000;
    const deadline = Date.now() + timeout;
    const path = `/v1/video/${type}/job/${encodeURIComponent(jobId)}`;
    while (true) {
      const job = await this.#request('GET', path, {}, options.signal).catch((error) => {
        if (!(error instanceof PixelcutError)) throw error;
        const { message, code, status } = error;
        throw new PixelcutError(message, code, { status, jobId, cause: error });
      });
      if (job.status === 'completed') return toResult(job);
      if (job.status !== 'pending' && job.status !== 'running') {
        throw new PixelcutError(job.error?.message ?? 'The video could not be made', 'job_failed', { jobId });
      }
      if (Date.now() + POLL_INTERVAL > deadline) {
        throw new PixelcutError(`The video was not ready within ${timeout / 1000} seconds`, 'timeout', { jobId });
      }
      await sleep(POLL_INTERVAL, undefined, { signal: options.signal });
    }
  }

  /** API credits left in your account, or `null` if you are billed by invoice and have no balance. */
  async credits(options: RequestOptions = {}): Promise<number | null> {
    const { credits_remaining } = await this.#request('GET', '/v1/credits', {}, options.signal);
    return credits_remaining === undefined ? null : Number(credits_remaining);
  }

  async #edit(path: string, images: Record<string, ImageInput>, fields: Fields, options: RequestOptions) {
    return toResult(await this.#request('POST', path, await encode(images, fields), options.signal));
  }

  async #video(type: VideoJobType, images: Record<string, ImageInput>, fields: Fields, options: VideoOptions) {
    const job = await this.#request('POST', `/v1/video/${type}`, await encode(images, fields), options.signal);
    if (!job.job_id) throw new PixelcutError('The API did not return a job ID', 'unexpected_response');
    return this.waitForVideo(type, job.job_id, options);
  }

  async #request(method: 'GET' | 'POST', path: string, body: EncodedBody, signal?: AbortSignal): Promise<ApiResponse> {
    const { bytes } = await fetchBytes(this.#baseUrl + path, {
      init: {
        method,
        body: body.body,
        headers: {
          ...body.headers,
          'X-API-Key': this.#apiKey,
          Accept: 'application/json',
          'User-Agent': `pixelcut-node/${VERSION}`,
        },
        redirect: 'error',
      },
      timeout: this.#timeout,
      maxRetries: this.#maxRetries,
      repeatable: method === 'GET',
      signal,
    });
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (cause) {
      throw new PixelcutError('The API returned an unreadable response', 'unexpected_response', { cause });
    }
  }
}

interface EncodedBody {
  body?: string | FormData;
  headers?: Record<string, string>;
}

async function encode(images: Record<string, ImageInput>, fields: Fields): Promise<EncodedBody> {
  const loaded = await Promise.all(
    Object.entries(images).map(async ([name, input]) => [name, await loadImage(input)] as const),
  );
  const values: Fields = { ...fields };
  const files: [string, Blob][] = [];
  for (const [name, image] of loaded) {
    if ('url' in image) values[`${name}_url`] = image.url;
    else files.push([name, image.file]);
  }
  if (files.length === 0) {
    return { body: JSON.stringify(values), headers: { 'Content-Type': 'application/json' } };
  }
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) form.append(name, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  for (const [name, file] of files) form.append(name, file, name);
  return { body: form };
}

function toResult(response: ApiResponse): PixelcutResult {
  if (!response.result_url) throw new PixelcutError('The API did not return a result', 'unexpected_response');
  return new PixelcutResult(response.result_url);
}
