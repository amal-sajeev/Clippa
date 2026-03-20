/**
 * Effects preview for the subtitle canvas.
 * Applies CSS filters and pixel-manipulation effects
 * to approximate the FFmpeg rendering pipeline.
 */

export function applyCanvasEffects(ctx, canvas, effects) {
  if (!effects) return;

  const hasEffects =
    effects.gaussian_blur > 0 ||
    effects.chromatic_aberration > 0 ||
    effects.outer_glow > 0 ||
    effects.neon_glow > 0 ||
    effects.pixelate > 0;

  if (!hasEffects) return;

  if (effects.chromatic_aberration > 0) {
    applyChromaticAberration(ctx, canvas, effects.chromatic_aberration);
  }

  if (effects.pixelate > 0) {
    applyPixelate(ctx, canvas, effects.pixelate);
  }
}

function applyChromaticAberration(ctx, canvas, intensity) {
  const offset = Math.round(intensity);
  if (offset < 1) return;

  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const copy = new Uint8ClampedArray(data);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const rSrc = Math.min(width - 1, x + offset);
      const bSrc = Math.max(0, x - offset);

      data[i] = copy[(y * width + rSrc) * 4];
      data[i + 2] = copy[(y * width + bSrc) * 4 + 2];
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

function applyPixelate(ctx, canvas, size) {
  const blockSize = Math.max(2, Math.round(size));
  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  for (let y = 0; y < height; y += blockSize) {
    for (let x = 0; x < width; x += blockSize) {
      let r = 0, g = 0, b = 0, a = 0, count = 0;

      for (let dy = 0; dy < blockSize && y + dy < height; dy++) {
        for (let dx = 0; dx < blockSize && x + dx < width; dx++) {
          const i = ((y + dy) * width + (x + dx)) * 4;
          r += data[i]; g += data[i + 1]; b += data[i + 2]; a += data[i + 3];
          count++;
        }
      }

      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);
      a = Math.round(a / count);

      for (let dy = 0; dy < blockSize && y + dy < height; dy++) {
        for (let dx = 0; dx < blockSize && x + dx < width; dx++) {
          const i = ((y + dy) * width + (x + dx)) * 4;
          data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
        }
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

export function buildCSSFilter(effects) {
  if (!effects) return "none";
  const filters = [];
  if (effects.gaussian_blur > 0) filters.push(`blur(${effects.gaussian_blur}px)`);
  return filters.length > 0 ? filters.join(" ") : "none";
}
