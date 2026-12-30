/** A local file path, an http(s) URL, or the image itself. */
export type ImageInput = string | URL | Uint8Array | Blob;

export interface PixelcutOptions {
  /** Defaults to the `PIXELCUT_API_KEY` environment variable. */
  apiKey?: string;
  /** Time allowed for one request, in milliseconds. The default, 300,000 (5 minutes), is also the maximum. */
  timeout?: number;
  /** How many times to retry a rate-limited request. Default 3. */
  maxRetries?: number;
  baseUrl?: string;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface VideoOptions extends RequestOptions {
  /** Time to wait for the video, in milliseconds. Default 900,000 (15 minutes). */
  timeout?: number;
}

export interface Margins {
  all?: string;
  left?: string;
  right?: string;
  top?: string;
  bottom?: string;
}

/** Where the light comes from. Leave it out to have it estimated from the photo. */
export interface LightSource {
  /** 0 to 1. Larger is softer. */
  size: number;
  /** -1 to 1. */
  x: number;
  /** -1 to 1. */
  y: number;
  /** 0 to 2. */
  z: number;
}

export interface NaturalShadow {
  type: 'natural';
  /** 0 to 1. Default 0.2 for product photos and 0.5 for background removal. */
  opacity?: number;
  lightSource?: LightSource;
}

export interface DropShadow {
  type: 'drop';
  /** -100 to 100. Positive moves the shadow right. Default 50. */
  horizontal?: number;
  /** -100 to 100. Positive moves the shadow down. Default 8. */
  vertical?: number;
  /** 0 to 100. Default 24. */
  blur?: number;
  /** Hex color. Default black. */
  color?: string;
  /** 0 to 1. Default 0.25. */
  opacity?: number;
}

export interface BackgroundImage {
  /** Public URL of the background image. */
  url: string;
  /** Default `cover`. */
  fit?: 'cover' | 'contain' | 'stretch';
  /** Hex color behind a `contain` image. Default white. */
  color?: string;
}

export interface Watermark {
  /** Public URL of the logo. */
  url: string;
  /** Default `bottom_right`. */
  position?: 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right' | 'center';
  /** Logo width as a fraction of the canvas width, 0.01 to 1. Default 0.1. */
  scale?: number;
  /** 0 to 1. Default 1. */
  opacity?: number;
  /** Distance from the edges, such as `"3%"` (default) or `"40px"`. */
  margin?: string;
  /** Remove the logo's own background first. */
  removeBackground?: boolean;
}

export interface ProductPhotoOptions extends RequestOptions {
  /** Output size in pixels, 64 to 6000 per side. A number makes a square. Default 1024. */
  size?: number | { width: number; height: number };
  /** Hex color, `"transparent"`, or an image. Default white. */
  background?: string | BackgroundImage;
  /** Space around the product, such as `"20%"` (default) or `"40px"`. */
  margin?: string | Margins;
  /** `"natural"` is AI-generated, `"drop"` is a simple offset shadow. Default none. */
  shadow?: 'natural' | 'drop' | NaturalShadow | DropShadow;
  watermark?: Watermark;
  /** Defaults to jpeg for a JPEG photo on a color or image background, otherwise png. */
  format?: 'png' | 'jpeg';
}

export interface RemoveBackgroundOptions extends RequestOptions {
  /** `zip` holds the color image and the alpha mask as separate files. Default `png`. */
  format?: 'png' | 'zip';
  /** Add an AI-generated shadow. */
  shadow?: boolean | Omit<NaturalShadow, 'type'>;
  /** Crop to the subject. */
  crop?: boolean;
  /** Space around the subject when `crop` is on, such as `"10%"` or `"40px"`. */
  margin?: string | Margins;
}

export interface UpscaleOptions extends RequestOptions {
  /** Default 2. */
  scale?: 2 | 4;
}

export interface OutpaintOptions extends RequestOptions {
  /** Pixels to add on each side, 0 to 2000. */
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  /** 0 to 1. Higher is more inventive and less predictable. Default 0. */
  creativity?: number;
  /** Default `jpeg`. */
  format?: 'jpeg' | 'png';
}

export interface InpaintOptions extends RequestOptions {
  /** Same size as the image. White marks the area to remove and fill. */
  mask: ImageInput;
  /** Default `fast`. */
  mode?: 'fast' | 'generative';
}

export interface GenerateBackgroundOptions extends RequestOptions {
  /** Describe the scene. Ignored when `scene` is set. */
  prompt?: string;
  negativePrompt?: string;
  scene?: 'marble' | 'wood' | 'industrial' | 'linen' | 'brick' | 'counter';
}

export interface TryOnOptions extends RequestOptions {
  garment: ImageInput;
  /** Cut the garment out of its photo first. Default true. */
  preprocessGarment?: boolean;
  /** Remove the background from the result. Default false. */
  removeBackground?: boolean;
}

export interface LoopVideoOptions extends VideoOptions {
  prompt?: string;
  /** Whole seconds, 5 to 15. Default 5. */
  duration?: number;
  /** Default `768p`. */
  resolution?: '480p' | '768p' | '1080p';
  /** `subtle` adds gentle movement, `spin` turns the subject all the way round. Default `subtle`. */
  motion?: 'subtle' | 'spin';
  /** Default true. */
  audio?: boolean;
}

export interface RemoveVideoBackgroundOptions extends VideoOptions {
  /** Hex color or `"transparent"`. Transparency needs `webm_vp9`, `mov_h265`, `mov_proresks`, `mkv_vp9` or `gif`. Default black. */
  background?: string;
  /** Default `mp4_h264`. */
  format?:
    | 'mp4_h264'
    | 'mp4_h265'
    | 'webm_vp9'
    | 'mov_h265'
    | 'mov_proresks'
    | 'mkv_h264'
    | 'mkv_h265'
    | 'mkv_vp9'
    | 'gif';
}

export type VideoJobType = 'loop' | 'remove-background';
