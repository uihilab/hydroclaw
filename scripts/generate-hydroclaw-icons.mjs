import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'public', 'hydroclaw-logo.svg');
const outputs = [
  ...[72, 96, 128, 144, 152, 192, 384, 512].map((size) => ({
    path: path.join(root, 'public', 'icons', `icon-${size}x${size}.png`),
    size,
  })),
  { path: path.join(root, 'public', 'favicon.png'), size: 64 },
];

// The mark on a white tile with a margin, so it reads on any launcher background.
await Promise.all(outputs.map(({ path: outputPath, size }) => {
  const inner = Math.round(size * 0.84);
  const pad = Math.floor((size - inner) / 2);
  return sharp(source).resize(inner, inner)
    .extend({ top: pad, bottom: size - inner - pad, left: pad, right: size - inner - pad, background: '#ffffff' })
    .flatten({ background: '#ffffff' }).png().toFile(outputPath);
}));
