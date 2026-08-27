#!/usr/bin/env node
/**
 * Precompress static build assets with Brotli and Gzip so the server can
 * serve `.br`/`.gz` siblings instead of compressing on every request.
 *
 * Walks the Next.js static output (content-hashed, immutable assets) and the
 * public directory, writing a sibling file for every compressible asset that
 * is large enough to benefit.
 */
import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import zlib from 'zlib';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const TARGET_DIRS = [path.join(root, '.next', 'static'), path.join(root, 'public')];

const COMPRESSIBLE = new Set([
  '.js',
  '.mjs',
  '.css',
  '.svg',
  '.json',
  '.txt',
  '.xml',
  '.html',
  '.webmanifest',
  '.map',
]);

// Below this size the compressed sibling saves less than a packet.
const MIN_SIZE = 1024;

async function* walk(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

let count = 0;
let saved = 0;

for (const dir of TARGET_DIRS) {
  for await (const file of walk(dir)) {
    const ext = path.extname(file);
    if (!COMPRESSIBLE.has(ext)) continue;
    const source = await fs.readFile(file);
    if (source.length < MIN_SIZE) continue;

    const br = await brotli(source, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: source.length,
      },
    });
    const gz = await gzip(source, { level: zlib.constants.Z_BEST_COMPRESSION });

    // Only keep siblings that actually shrink the file.
    if (br.length < source.length) await fs.writeFile(`${file}.br`, br);
    if (gz.length < source.length) await fs.writeFile(`${file}.gz`, gz);

    count += 1;
    saved += Math.max(0, source.length - Math.min(br.length, gz.length, source.length));
  }
}

console.log(`precompress: ${count} assets, best-case ${(saved / 1024).toFixed(0)}KB smaller than raw`);
