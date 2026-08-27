import type { NextFunction, Request, Response } from 'express';
import { createReadStream, statSync } from 'fs';
import path from 'path';

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'application/javascript; charset=UTF-8',
  '.mjs': 'application/javascript; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=UTF-8',
  '.txt': 'text/plain; charset=UTF-8',
  '.xml': 'application/xml; charset=UTF-8',
  '.html': 'text/html; charset=UTF-8',
  '.webmanifest': 'application/manifest+json; charset=UTF-8',
  '.map': 'application/json; charset=UTF-8',
};

const ENCODINGS = [
  { name: 'br', extension: '.br' },
  { name: 'gzip', extension: '.gz' },
] as const;

/**
 * Serve build-time precompressed siblings (`.br`/`.gz`, see
 * bin/precompress.mjs) for static assets instead of compressing responses on
 * the fly. Falls through to the regular handler when no sibling exists or the
 * client does not accept a precompressed encoding.
 *
 * @param urlPrefix URL path prefix to intercept (e.g. `/_next/static`)
 * @param rootDir directory the prefix maps to on disk
 * @param cacheControl Cache-Control header for served assets
 */
const servePrecompressed = (
  urlPrefix: string,
  rootDir: string,
  cacheControl: string
) => {
  const normalizedRoot = path.resolve(rootDir);

  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }

    const requestPath = decodeURIComponent(req.path);
    if (!requestPath.startsWith(`${urlPrefix}/`)) {
      next();
      return;
    }

    const extension = path.extname(requestPath);
    const contentType = CONTENT_TYPES[extension];
    if (!contentType) {
      next();
      return;
    }

    const relativePath = requestPath.slice(urlPrefix.length + 1);
    const filePath = path.resolve(normalizedRoot, relativePath);
    if (!filePath.startsWith(normalizedRoot + path.sep)) {
      next();
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] ?? '');

    for (const encoding of ENCODINGS) {
      if (!acceptEncoding.includes(encoding.name)) {
        continue;
      }

      const compressedPath = `${filePath}${encoding.extension}`;
      let stats;
      try {
        stats = statSync(compressedPath);
      } catch {
        continue;
      }
      if (!stats.isFile()) {
        continue;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Encoding', encoding.name);
      res.setHeader('Content-Length', stats.size);
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('Vary', 'Accept-Encoding');

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      createReadStream(compressedPath)
        .on('error', () => {
          if (!res.headersSent) {
            next();
          } else {
            res.destroy();
          }
        })
        .pipe(res);
      return;
    }

    next();
  };
};

export default servePrecompressed;
