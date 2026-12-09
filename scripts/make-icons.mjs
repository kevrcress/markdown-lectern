/*
 * Builds the app icons from build/icon.svg (macOS only: uses AppKit via scripts/render-svg.swift, and
 * iconutil). Every size is rendered from the vector, with transparency.
 *
 *   build/icon-macos.svg  the artwork on Apple's icon grid (an 824px rounded square in a 1024px canvas),
 *                         so macOS shows it at the same size and shape as other apps
 *   build/icon.icns       macOS app icon, 16–1024px, from icon-macos.svg
 *   build/icon-windows.svg the artwork on a rounded tile that fills the canvas (Windows icons do not get
 *                         macOS's padding or shadow), with a faint outline so it shows on light taskbars
 *   build/icon.ico        Windows app and installer icon, 16–256px, from icon-windows.svg
 *   build/icon-1024.png   the macOS icon as a PNG, for the README and listings
 *
 * Run after changing build/icon.svg:  npm run icons
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUILD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
const SOURCE = path.join(BUILD, 'icon.svg');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-icons-'));

/** The source SVG's viewBox and inner markup, so it can be nested in another SVG. */
function parseSvg(text) {
  const open = /<svg\b[^>]*>/i.exec(text);
  const close = text.lastIndexOf('</svg>');
  if (!open || close < 0) throw new Error('build/icon.svg is not an SVG document');
  const viewBox = /viewBox="([^"]+)"/i.exec(open[0])?.[1] ?? '0 0 128 128';
  return { viewBox, inner: text.slice(open.index + open[0].length, close) };
}

/** Apple's macOS icon grid: an 824px rounded square (corner radius 185.4) centred on a 1024px canvas. */
function macosSvg({ viewBox, inner }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs><clipPath id="tile"><rect x="100" y="100" width="824" height="824" rx="185.4" ry="185.4"/></clipPath></defs>
  <g clip-path="url(#tile)">
    <rect x="100" y="100" width="824" height="824" fill="#fff"/>
    <svg x="100" y="100" width="824" height="824" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">${inner}</svg>
  </g>
</svg>
`;
}

/**
 * Windows: a rounded tile with the same corner shape as the macOS one (radius 22.5% of the tile), but
 * filling the canvas apart from a small margin, as Windows icons do. A faint outline keeps the white tile
 * visible on light backgrounds, since Windows adds no shadow.
 */
function windowsSvg({ viewBox, inner }) {
  const m = 24;
  const size = 1024 - 2 * m;
  const r = +(size * 0.225).toFixed(1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs><clipPath id="tile"><rect x="${m}" y="${m}" width="${size}" height="${size}" rx="${r}" ry="${r}"/></clipPath></defs>
  <g clip-path="url(#tile)">
    <rect x="${m}" y="${m}" width="${size}" height="${size}" fill="#fff"/>
    <svg x="${m}" y="${m}" width="${size}" height="${size}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid meet">${inner}</svg>
  </g>
  <rect x="${m + 6}" y="${m + 6}" width="${size - 12}" height="${size - 12}" rx="${r - 6}" ry="${r - 6}" fill="none" stroke="#000" stroke-opacity="0.14" stroke-width="12"/>
</svg>
`;
}

const RENDER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'render-svg.swift');

/** Render an SVG at each size (one Swift process); returns size → PNG file path. */
function renderSizes(svgFile, name, sizes) {
  const prefix = path.join(work, name);
  execFileSync('swift', [RENDER, svgFile, prefix, ...sizes.map(String)], { stdio: 'inherit' });
  return new Map(sizes.map((size) => [size, `${prefix}-${size}.png`]));
}

/** A Windows .ico holding PNG images (supported since Windows Vista). */
function writeIco(file, images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(png.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += png.length;
  });
  fs.writeFileSync(file, Buffer.concat([header, ...images.map((i) => i.png)]));
}

try {
  const source = fs.readFileSync(SOURCE, 'utf8');
  const macFile = path.join(BUILD, 'icon-macos.svg');
  fs.writeFileSync(macFile, macosSvg(parseSvg(source)));

  // macOS: an .iconset folder of every size, then iconutil.
  const mac = renderSizes(macFile, 'mac', [16, 32, 64, 128, 256, 512, 1024]);
  const iconset = path.join(work, 'icon.iconset');
  fs.mkdirSync(iconset);
  for (const base of [16, 32, 128, 256, 512]) {
    fs.copyFileSync(mac.get(base), path.join(iconset, `icon_${base}x${base}.png`));
    fs.copyFileSync(mac.get(base * 2), path.join(iconset, `icon_${base}x${base}@2x.png`));
  }
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(BUILD, 'icon.icns')]);
  fs.copyFileSync(mac.get(1024), path.join(BUILD, 'icon-1024.png'));

  // Windows: the artwork on a rounded tile.
  const winFile = path.join(BUILD, 'icon-windows.svg');
  fs.writeFileSync(winFile, windowsSvg(parseSvg(source)));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const win = renderSizes(winFile, 'win', sizes);
  writeIco(
    path.join(BUILD, 'icon.ico'),
    sizes.map((size) => ({ size, png: fs.readFileSync(win.get(size)) })),
  );

  if (process.env.ICON_PREVIEW_DIR) {
    for (const size of [16, 32, 256])
      fs.copyFileSync(win.get(size), path.join(process.env.ICON_PREVIEW_DIR, `win-${size}.png`));
  }
  console.log(
    'Wrote build/icon-macos.svg, build/icon-windows.svg, build/icon.icns, build/icon.ico and build/icon-1024.png',
  );
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
