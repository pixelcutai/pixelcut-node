import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { ImageInput } from './types.js';

export type LoadedImage = { url: string } | { file: Blob };

export async function loadImage(input: ImageInput): Promise<LoadedImage> {
  if (input instanceof Blob) {
    return { file: input.type ? input : toBlob(new Uint8Array(await input.arrayBuffer())) };
  }
  if (input instanceof Uint8Array) return { file: toBlob(input) };
  if (/^https?:\/\//i.test(String(input))) return { url: String(input) };
  const path = input instanceof URL ? fileURLToPath(input) : input;
  return { file: toBlob(await readFile(path)) };
}

function toBlob(bytes: Uint8Array): Blob {
  return new Blob([new Uint8Array(bytes)], { type: detectType(bytes) });
}

function detectType(bytes: Uint8Array): string {
  const head = Buffer.from(bytes.subarray(0, 16)).toString('latin1');
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('\x89PNG')) return 'image/png';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  if (head.slice(4, 8) === 'ftyp') {
    const brand = head.slice(8, 12);
    if (brand.startsWith('avi')) return 'image/avif';
    if (brand.startsWith('he')) return 'image/heic';
    if (brand === 'mif1' || brand === 'msf1') return 'image/heif';
  }
  return 'application/octet-stream';
}
