import { PixelcutError } from './error.js';
import type {
  DropShadow,
  LightSource,
  Margins,
  NaturalShadow,
  ProductPhotoOptions,
  RemoveBackgroundOptions,
  Watermark,
} from './types.js';

/** Convert friendly options into the request fields the API expects. */
export function productPhotoFields(options: ProductPhotoOptions) {
  const { size, background, margin, shadow, watermark, format } = options;
  return {
    image_size: typeof size === 'number' ? { width: size, height: size } : size,
    background: background === undefined ? undefined : backgroundField(background),
    margin: typeof margin === 'string' ? { all: margin } : margin,
    shadow: shadow === undefined ? undefined : shadowField(shadow),
    watermark: watermark && watermarkField(watermark),
    output_format: format,
  };
}

export function removeBackgroundFields(options: RemoveBackgroundOptions) {
  const { format, shadow, crop } = options;
  const margin: Margins = typeof options.margin === 'string' ? { all: options.margin } : (options.margin ?? {});
  const { opacity, lightSource } = typeof shadow === 'object' ? shadow : {};
  return {
    format: format ?? 'png',
    shadow: shadow ? { enabled: true, opacity, light_source: lightSource && lightField(lightSource) } : undefined,
    crop,
    margin: margin.all,
    margin_left: margin.left,
    margin_right: margin.right,
    margin_top: margin.top,
    margin_bottom: margin.bottom,
  };
}

export function videoBackgroundField(background: string | undefined) {
  if (background === undefined || background.toLowerCase() === 'transparent') return background?.toLowerCase();
  return `#${parseHex(background)}`;
}

function backgroundField(background: NonNullable<ProductPhotoOptions['background']>) {
  if (typeof background === 'object') {
    return {
      mode: 'Image',
      image_url: background.url,
      image_fit: background.fit,
      color: background.color && parseColor(background.color),
    };
  }
  if (background.toLowerCase() === 'transparent') return { mode: 'Transparent' };
  return { mode: 'Color', color: parseColor(background) };
}

function shadowField(shadow: NonNullable<ProductPhotoOptions['shadow']>) {
  const options = (typeof shadow === 'string' ? { type: shadow } : shadow) as NaturalShadow | DropShadow;
  if (options.type === 'natural') {
    const { opacity, lightSource } = options;
    return { type: 'Generative', generative: { opacity, light_source: lightSource && lightField(lightSource) } };
  }
  const { horizontal, vertical, blur, color, opacity } = options;
  return { type: 'Drop', drop: { horizontal, vertical, blur, color: color && parseColor(color), opacity } };
}

function watermarkField({ url, position, scale, opacity, margin, removeBackground }: Watermark) {
  return { image_url: url, position, scale, opacity, margin, remove_background: removeBackground };
}

function lightField({ size, x, y, z }: LightSource) {
  return { size, position: { x, y, z } };
}

function parseColor(value: string) {
  const n = parseInt(parseHex(value), 16);
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 };
}

function parseHex(value: string): string {
  let hex = value.replace(/^#/, '');
  if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
  if (!/^[0-9a-f]{6}$/i.test(hex)) {
    throw new PixelcutError(`"${value}" is not a hex color such as "#ffffff"`, 'invalid_parameter');
  }
  return hex;
}
