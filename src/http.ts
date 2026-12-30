import { setTimeout as sleep } from 'node:timers/promises';
import { PixelcutError } from './error.js';

export interface FetchOptions {
  init?: RequestInit;
  timeout: number;
  maxRetries: number;
  /** Also retry server and network errors. Only safe when repeating the request cannot be billed twice. */
  repeatable: boolean;
  signal?: AbortSignal;
}

const MAX_DELAY = 30_000;

export async function fetchBytes(
  url: string,
  { init, timeout, maxRetries, repeatable, signal }: FetchOptions,
): Promise<{ bytes: Uint8Array; type: string }> {
  for (let attempt = 0; ; attempt++) {
    const deadline = AbortSignal.timeout(timeout);
    let response: Response;
    let bytes: Uint8Array;
    try {
      response = await fetch(url, {
        ...init,
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      signal?.throwIfAborted();
      if (repeatable && attempt < maxRetries) {
        await sleep(backoff(attempt), undefined, { signal });
        continue;
      }
      if (deadline.aborted) {
        throw new PixelcutError(`No response within ${timeout / 1000} seconds`, 'timeout', { cause });
      }
      throw new PixelcutError('Could not reach Pixelcut', 'connection_error', { cause });
    }

    if (response.ok) return { bytes, type: response.headers.get('content-type') ?? '' };

    const retry = response.status === 429 || (repeatable && response.status >= 500);
    if (!retry || attempt >= maxRetries) throw toError(response.status, bytes);
    const retryAfter = Number(response.headers.get('retry-after')) * 1000 || 0;
    await sleep(Math.min(MAX_DELAY, Math.max(retryAfter, backoff(attempt))), undefined, { signal });
  }
}

function backoff(attempt: number): number {
  return 500 * 2 ** attempt + Math.random() * 250;
}

function toError(status: number, bytes: Uint8Array): PixelcutError {
  if (status === 429) return new PixelcutError('Rate limit exceeded', 'rate_limited', { status });
  let body: { error?: unknown; error_code?: unknown } | null = null;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {}
  const message = typeof body?.error === 'string' ? body.error : `Request failed with status ${status}`;
  const code = typeof body?.error_code === 'string' ? body.error_code : 'unexpected_response';
  return new PixelcutError(message, code, { status });
}
