// Pixel statistics read from the real uploaded file (problem 06 R3: W = pixels with R ≥ 230 and G ≥ 230 and B ≥ 230,
// P = all pixels). PNG: lib/rules/image.ts pngBrightCount (exact, own inflate). JPEG: lib/jpeg.ts, a decoder that
// gives the same RGB as libjpeg-turbo / Pillow (islow IDCT, fancy upsampling), so web W = Python W. JPEGs it does not
// decode (CMYK / YCCK or any other component count than 1 or 3, fractional sampling, arithmetic-coded, 12-bit,
// lossless) → null, and the adapter treats "cannot count" as INVALID. ai/problems/p06.py image_stats rejects the
// same non-gray / non-RGB JPEGs (Pillow mode other than L / RGB → None), so both sides give INVALID (ADAPTER-06-CHECK).

import { decodeJpegRgb } from './jpeg';
import { pngBrightCount, sniffImageType, type BrightCount } from './rules';

export type { BrightCount } from './rules';

export function brightCount(buf: Uint8Array, min: number): BrightCount | null {
  const type = sniffImageType(buf);
  if (type === 'png') return pngBrightCount(buf, min);
  if (type !== 'jpeg') return null;
  const rgb = decodeJpegRgb(buf);
  if (!rgb) return null;
  const d = rgb.data;
  let bright = 0;
  for (let k = 0; k + 2 < d.length; k += 3) if (d[k] >= min && d[k + 1] >= min && d[k + 2] >= min) bright++;
  return { bright, total: rgb.width * rgb.height, width: rgb.width, height: rgb.height };
}
