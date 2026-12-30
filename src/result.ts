import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fetchBytes } from './http.js';

/** A finished image or video. The file is deleted from Pixelcut 24 hours after it was made. */
export class PixelcutResult {
  /** Temporary download URL. Save the file instead of storing this. */
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  /** Download the file into memory. */
  async bytes(): Promise<Uint8Array> {
    const { bytes } = await fetchBytes(this.url, { timeout: 300_000, maxRetries: 3, repeatable: true });
    return bytes;
  }

  /** Download the file to `path`, creating folders as needed and replacing any existing file. */
  async save(path: string): Promise<void> {
    const bytes = await this.bytes();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
}
