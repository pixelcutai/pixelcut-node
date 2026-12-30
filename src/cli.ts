#!/usr/bin/env node
import { access, stat } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { Pixelcut } from './client.js';
import { PixelcutError } from './error.js';
import type { PixelcutResult } from './result.js';
import { VERSION } from './version.js';

type FlagTypes = NonNullable<ParseArgsConfig['options']>;
type Flags = Record<string, string | boolean | undefined>;

interface Command {
  usage: string;
  summary: string;
  help: string;
  options: FlagTypes;
  run(client: Pixelcut, input: string, flags: Flags): Promise<PixelcutResult>;
}

const text = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;

const commands: Record<string, Command> = {
  'product-photo': {
    usage: 'product-photo <image>',
    summary: 'Make a catalog image: background removed, product centered at the size you choose',
    help: `  --size <n|WxH>        Output size in pixels, such as 2000 or 1200x1600 (default 1024)
  --background <value>  Hex color, "transparent", or an image URL (default #ffffff)
  --margin <value>      Space around the product, such as 7% or 40px (default 20%)
  --shadow <type>       natural or drop (default none)
  --format <type>       png or jpeg`,
    options: { size: text, background: text, margin: text, shadow: text, format: text },
    run: (client, input, flags) => {
      const background = string(flags.background);
      return client.productPhoto(input, {
        size: size(flags.size),
        background: background && isUrl(background) ? { url: background } : background,
        margin: string(flags.margin),
        shadow: choice('shadow', flags.shadow, ['natural', 'drop']),
        format: imageFormat(flags),
      });
    },
  },
  'remove-background': {
    usage: 'remove-background <image>',
    summary: 'Cut out the subject as a transparent PNG',
    help: `  --shadow              Add an AI-generated shadow
  --crop                Crop to the subject
  --margin <value>      Space around the subject with --crop, such as 10% or 40px
  --format <type>       png or zip (color image and mask as separate files)`,
    options: { shadow: flag, crop: flag, margin: text, format: text },
    run: (client, input, flags) =>
      client.removeBackground(input, {
        shadow: flags.shadow === true,
        crop: flags.crop === true || undefined,
        margin: string(flags.margin),
        format: choice('format', flags.format, ['png', 'zip']),
      }),
  },
  upscale: {
    usage: 'upscale <image>',
    summary: 'Increase resolution 2x or 4x',
    help: '  --scale <n>           2 or 4 (default 2)',
    options: { scale: text },
    run: (client, input, flags) => {
      const scale = choice('scale', flags.scale, ['2', '4']);
      return client.upscale(input, { scale: scale === '4' ? 4 : 2 });
    },
  },
  outpaint: {
    usage: 'outpaint <image>',
    summary: 'Extend an image past its edges',
    help: `  --left, --right, --top, --bottom <n>
                        Pixels to add on each side, up to 2000
  --creativity <n>      0 to 1 (default 0)
  --format <type>       jpeg or png (default jpeg)`,
    options: { left: text, right: text, top: text, bottom: text, creativity: text, format: text },
    run: (client, input, flags) =>
      client.outpaint(input, {
        left: number('left', flags.left),
        right: number('right', flags.right),
        top: number('top', flags.top),
        bottom: number('bottom', flags.bottom),
        creativity: number('creativity', flags.creativity),
        format: imageFormat(flags),
      }),
  },
  inpaint: {
    usage: 'inpaint <image> --mask <image>',
    summary: 'Remove the area marked white on a mask',
    help: `  --mask <image>        Same size as the image, white where it should be filled
  --mode <type>         fast or generative (default fast)`,
    options: { mask: text, mode: text },
    run: (client, input, flags) =>
      client.inpaint(input, {
        mask: required('mask', flags.mask),
        mode: choice('mode', flags.mode, ['fast', 'generative']),
      }),
  },
  'generate-background': {
    usage: 'generate-background <image> --prompt <text>',
    summary: 'Place the subject in a new scene',
    help: `  --prompt <text>       Describe the scene
  --negative-prompt <text>
                        What to avoid
  --scene <type>        marble, wood, industrial, linen, brick or counter, instead of a prompt`,
    options: { prompt: text, 'negative-prompt': text, scene: text },
    run: (client, input, flags) =>
      client.generateBackground(input, {
        prompt: string(flags.prompt),
        negativePrompt: string(flags['negative-prompt']),
        scene: choice('scene', flags.scene, ['marble', 'wood', 'industrial', 'linen', 'brick', 'counter']),
      }),
  },
  'try-on': {
    usage: 'try-on <person> --garment <image>',
    summary: 'Dress a person in a garment',
    help: `  --garment <image>     Photo of the garment
  --remove-background   Remove the background from the result`,
    options: { garment: text, 'remove-background': flag },
    run: (client, input, flags) =>
      client.tryOn(input, {
        garment: required('garment', flags.garment),
        removeBackground: flags['remove-background'] === true,
      }),
  },
  'loop-video': {
    usage: 'loop-video <image>',
    summary: 'Turn an image into a looping MP4',
    help: `  --prompt <text>       What should move
  --duration <n>        Seconds, 5 to 15 (default 5)
  --resolution <type>   480p, 768p or 1080p (default 768p)
  --motion <type>       subtle or spin (default subtle)
  --no-audio            Leave out the audio track`,
    options: { prompt: text, duration: text, resolution: text, motion: text, 'no-audio': flag },
    run: (client, input, flags) =>
      client.loopVideo(input, {
        prompt: string(flags.prompt),
        duration: number('duration', flags.duration),
        resolution: choice('resolution', flags.resolution, ['480p', '768p', '1080p']),
        motion: choice('motion', flags.motion, ['subtle', 'spin']),
        audio: flags['no-audio'] ? false : undefined,
      }),
  },
  'remove-video-background': {
    usage: 'remove-video-background <url>',
    summary: 'Remove the background from a video at a public URL',
    help: `  --background <value>  Hex color or "transparent" (default #000000)
  --format <type>       mp4_h264, mp4_h265, webm_vp9, mov_h265, mov_proresks, mkv_h264,
                        mkv_h265, mkv_vp9 or gif (default mp4_h264)`,
    options: { background: text, format: text },
    run: (client, input, flags) => {
      if (!isUrl(input)) throw usageError('remove-video-background needs a public video URL');
      return client.removeVideoBackground(input, {
        background: string(flags.background),
        format: choice('format', flags.format, [
          'mp4_h264',
          'mp4_h265',
          'webm_vp9',
          'mov_h265',
          'mov_proresks',
          'mkv_h264',
          'mkv_h265',
          'mkv_vp9',
          'gif',
        ]),
      });
    },
  },
};

const SHARED_HELP = `  -o, --output <path>   Where to save the result (default: named after the input)
  --json                Print the result as JSON
  -h, --help            Show help`;

const HELP = `Edit product photos, images and video with the Pixelcut API.

Usage: pixelcut <command> [options]

Commands:
${Object.entries(commands)
  .map(([name, { summary }]) => `  ${name.padEnd(25)}${summary}`)
  .join('\n')}
  ${'credits'.padEnd(25)}Show how many API credits you have left

Images can be local files or URLs. Run "pixelcut <command> --help" for its options.

Set PIXELCUT_API_KEY first. Get a key at https://www.pixelcut.ai/developer-settings`;

async function main(argv: string[]): Promise<void> {
  const [name, ...rest] = argv;
  if (name === undefined || name === 'help' || name === '--help' || name === '-h') return console.log(HELP);
  if (name === '--version' || name === '-v') return console.log(VERSION);

  const command = commands[name];
  if (!command && name !== 'credits') throw usageError(`Unknown command "${name}". Run "pixelcut --help".`);

  const { values, positionals } = parse(rest, command?.options);
  if (values.help) {
    return console.log(
      command
        ? `${command.summary}.\n\nUsage: pixelcut ${command.usage} [options]\n\n${command.help}\n${SHARED_HELP}`
        : 'Show how many API credits you have left.\n\nUsage: pixelcut credits [--json]',
    );
  }

  if (!command) {
    const credits = await new Pixelcut().credits();
    return console.log(values.json ? JSON.stringify({ credits }) : (credits ?? 'Billed by invoice'));
  }

  const [input, ...extra] = positionals;
  if (input === undefined || extra.length > 0) throw usageError(`Usage: pixelcut ${command.usage} [options]`);
  const requested = string(values.output);
  if (requested !== undefined && (await isFolder(requested))) throw usageError(`${requested} is a folder`);

  const result = await command.run(new Pixelcut(), input, values);
  const output = requested ?? (await defaultOutput(input, name, result.url));
  try {
    await result.save(output);
  } catch (error) {
    throw Object.assign(error as Error, { url: result.url });
  }
  console.log(values.json ? JSON.stringify({ output, url: result.url }) : `Saved ${output}`);
}

function parse(args: string[], options: FlagTypes = {}) {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { ...options, output: { type: 'string', short: 'o' }, json: flag, help: { type: 'boolean', short: 'h' } },
    });
    return { values: values as Flags, positionals };
  } catch (error) {
    throw usageError((error as Error).message);
  }
}

/** Name the result after its input, without replacing a file that is already there. */
async function defaultOutput(input: string, command: string, resultUrl: string): Promise<string> {
  const path = isUrl(input) ? new URL(input).pathname : input;
  const stem = basename(path, extname(path)) || 'pixelcut';
  const extension = extname(new URL(resultUrl).pathname) || '.png';
  for (let n = 1; ; n++) {
    const candidate = `${stem}-${command}${n > 1 ? `-${n}` : ''}${extension}`;
    const taken = await access(candidate).then(
      () => true,
      () => false,
    );
    if (!taken) return candidate;
  }
}

async function isFolder(path: string): Promise<boolean> {
  return stat(path).then(
    (stats) => stats.isDirectory(),
    () => path.endsWith('/'),
  );
}

function isUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function string(value: string | boolean | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function required(name: string, value: string | boolean | undefined): string {
  if (typeof value !== 'string') throw usageError(`--${name} is required`);
  return value;
}

function number(name: string, value: string | boolean | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (value === '' || Number.isNaN(parsed)) throw usageError(`--${name} must be a number`);
  return parsed;
}

function choice<T extends string>(
  name: string,
  value: string | boolean | undefined,
  choices: readonly T[],
): T | undefined {
  if (value === undefined) return undefined;
  if (!choices.includes(value as T)) throw usageError(`--${name} must be one of: ${choices.join(', ')}`);
  return value as T;
}

function size(value: string | boolean | undefined) {
  if (value === undefined) return undefined;
  const match = /^(\d+)(?:x(\d+))?$/i.exec(String(value));
  if (!match) throw usageError('--size must look like 2000 or 1200x1600');
  return { width: Number(match[1]), height: Number(match[2] ?? match[1]) };
}

/** Follow the output file's extension unless a format was given. */
function imageFormat(flags: Flags): 'png' | 'jpeg' | undefined {
  const format = choice('format', flags.format, ['png', 'jpeg']);
  if (format) return format;
  const extension = extname(string(flags.output) ?? '').toLowerCase();
  if (extension === '.png') return 'png';
  return extension === '.jpg' || extension === '.jpeg' ? 'jpeg' : undefined;
}

function usageError(message: string): PixelcutError {
  return new PixelcutError(message, 'invalid_usage');
}

const argv = process.argv.slice(2);
main(argv).catch((error: Error & { code?: string; jobId?: string; url?: string }) => {
  if (argv.includes('--json')) {
    console.error(JSON.stringify({ error: error.message, error_code: error.code, job_id: error.jobId, url: error.url }));
  } else {
    console.error(`Error: ${error.message}${error.jobId ? ` (job ${error.jobId})` : ''}`);
    if (error.url) console.error(`The result is ready to download: ${error.url}`);
  }
  process.exitCode = error.code === 'invalid_usage' ? 2 : 1;
});
