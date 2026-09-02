"use client";

import { useEffect, useState, type CSSProperties } from "react";

// Renders an emoji the way an old handheld would have: drawn onto a tiny
// canvas (so the glyph is sampled down to a coarse grid), its colours
// posterised to a few levels per channel, its edges hardened to fully opaque
// or fully transparent, then scaled back up with pixelated interpolation.
// Until the canvas has produced its image (the first client render), the plain
// emoji is shown at the same size so nothing jumps.
type PixelEmojiProps = {
  emoji: string;
  // Rendered size in CSS pixels.
  size?: number;
  // Resolution of the sampling grid: fewer pixels, chunkier sprite.
  grid?: number;
  // Mirror horizontally, so two fighters can face each other.
  flip?: boolean;
  className?: string;
  style?: CSSProperties;
};

const COLOUR_LEVELS = 6;
const ALPHA_CUTOFF = 96;

const cache = new Map<string, string>();

function renderPixelEmoji(emoji: string, grid: number): string | null {
  const key = `${emoji}@${grid}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = grid;
  canvas.height = grid;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.clearRect(0, 0, grid, grid);
  ctx.font = `${Math.floor(grid * 0.84)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", "Twemoji Mozilla", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, grid / 2, grid / 2 + grid * 0.05);

  const image = ctx.getImageData(0, 0, grid, grid);
  const data = image.data;
  const step = 255 / (COLOUR_LEVELS - 1);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < ALPHA_CUTOFF) {
      data[i + 3] = 0;
      continue;
    }
    data[i + 3] = 255;
    data[i] = Math.round(data[i] / step) * step;
    data[i + 1] = Math.round(data[i + 1] / step) * step;
    data[i + 2] = Math.round(data[i + 2] / step) * step;
  }
  ctx.putImageData(image, 0, 0);

  const url = canvas.toDataURL("image/png");
  cache.set(key, url);
  return url;
}

export function PixelEmoji({ emoji, size = 96, grid = 24, flip = false, className, style }: PixelEmojiProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    // Canvas work has to happen on the client after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSrc(renderPixelEmoji(emoji, grid));
  }, [emoji, grid]);

  const transform = flip ? "scaleX(-1)" : undefined;
  if (!src) {
    return (
      <span
        aria-hidden
        className={className}
        style={{ display: "inline-block", width: size, height: size, fontSize: size * 0.78, lineHeight: `${size}px`, textAlign: "center", transform, ...style }}
      >
        {emoji}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={emoji}
      width={size}
      height={size}
      draggable={false}
      className={`pixelated select-none ${className ?? ""}`}
      style={{ width: size, height: size, transform, ...style }}
    />
  );
}
