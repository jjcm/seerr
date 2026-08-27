import type { NextFunction, Request, Response } from 'express';
import { promises as fs } from 'fs';
import path from 'path';
import zlib from 'zlib';

/**
 * Inline the render-blocking stylesheets of public entry pages directly into
 * the HTML document so first paint does not wait on an extra round trip.
 *
 * The wrapped handler (Next.js) is asked for an identity-encoded response;
 * the rewritten document is then compressed here according to the client's
 * Accept-Encoding.
 */

// In-memory cache of stylesheet contents keyed by their content-hashed URL.
const cssCache = new Map<string, string>();

const STYLESHEET_LINK =
  /<link[^>]+rel="stylesheet"[^>]+href="(\/_next\/static\/[^"]+\.css)"[^>]*\/?>/g;
const STYLE_PRELOAD =
  /<link[^>]+rel="preload"[^>]+href="\/_next\/static\/[^"]+\.css"[^>]+as="style"[^>]*\/?>/g;

const readCss = async (href: string): Promise<string | null> => {
  const cached = cssCache.get(href);
  if (cached !== undefined) {
    return cached;
  }
  const relative = href.replace(/^\/_next\/static\//, '');
  const filePath = path.resolve(__dirname, '../../.next/static', relative);
  const staticRoot = path.resolve(__dirname, '../../.next/static');
  if (!filePath.startsWith(staticRoot + path.sep)) {
    return null;
  }
  try {
    const contents = await fs.readFile(filePath, 'utf8');
    cssCache.set(href, contents);
    return contents;
  } catch {
    return null;
  }
};

const inlineStylesheets = async (html: string): Promise<string> => {
  const links = [...html.matchAll(STYLESHEET_LINK)];
  if (links.length === 0) {
    return html;
  }

  let result = html;
  for (const match of links) {
    const css = await readCss(match[1]);
    if (css === null) {
      continue;
    }
    result = result.replace(match[0], `<style>${css}</style>`);
  }
  // The preload hints for inlined stylesheets no longer serve a purpose.
  return result.replace(STYLE_PRELOAD, '');
};

const inlineCssRoutes = (routes: string[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method !== 'GET' || !routes.includes(req.path)) {
      next();
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
    // Ask the downstream handler for an identity response so the document can
    // be rewritten; it is re-compressed below.
    delete req.headers['accept-encoding'];

    const chunks: Buffer[] = [];
    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);

    // Next flushes headers before streaming the body; defer that so the
    // rewritten document can still adjust encoding and length headers. The
    // interception is lifted before the buffered body is finally written so
    // Node can serialize the headers normally.
    const originalWriteHead = res.writeHead.bind(res);
    const originalFlushHeaders = res.flushHeaders.bind(res);
    let deferHeaders = true;
    res.flushHeaders = () => {
      if (!deferHeaders) {
        originalFlushHeaders();
      }
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    res.writeHead = ((status: number, ...args: any[]) => {
      if (!deferHeaders) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return originalWriteHead(status, ...(args as any[]));
      }
      res.statusCode = status;
      const headers = args.find((arg) => arg && typeof arg === 'object');
      if (headers) {
        for (const [key, value] of Object.entries(headers)) {
          if (value !== undefined) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            res.setHeader(key, value as any);
          }
        }
      }
      return res;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    res.write = ((chunk: any, ...rest: any[]) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const callback = rest.find((arg) => typeof arg === 'function');
      callback?.();
      return true;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    res.end = ((chunk: any, ...rest: any[]) => {
      if (chunk && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const endCallback = [chunk, ...rest].find(
        (arg) => typeof arg === 'function'
      );

      const finish = async () => {
        let body = Buffer.concat(chunks);

        try {
          const contentType = String(res.getHeader('content-type') ?? '');
          if (res.statusCode === 200 && contentType.includes('text/html')) {
            const rewritten = await inlineStylesheets(body.toString('utf8'));
            body = Buffer.from(rewritten, 'utf8');

            if (acceptEncoding.includes('br')) {
              body = zlib.brotliCompressSync(body, {
                params: {
                  [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
                  [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length,
                },
              });
              res.setHeader('Content-Encoding', 'br');
            } else if (acceptEncoding.includes('gzip')) {
              body = zlib.gzipSync(body);
              res.setHeader('Content-Encoding', 'gzip');
            }
            res.setHeader('Vary', 'Accept-Encoding');
            res.removeHeader('Transfer-Encoding');
            res.setHeader('Content-Length', body.length);
          }
        } catch {
          // Fall through and send the unmodified body.
        }

        deferHeaders = false;
        originalWrite(body);
        originalEnd(endCallback);
      };

      void finish();
      return res;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any;

    next();
  };
};

export default inlineCssRoutes;
