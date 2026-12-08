/**
 * Server de desarrollo.
 *
 * Sirve la API y el cliente web desde un mismo proceso, para que el demo
 * corra con un solo comando y sin un host estático aparte.
 *
 * Correr: npx tsx src/server/dev.ts
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROUTES } from './routes.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const WEB_ROOT = join(here, '..', '..', 'web');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
};

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
  });
  res.end(JSON.stringify(body));
}

const web = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    json(res, 204, {});
    return;
  }

  const url = new URL(req.url ?? '/', 'http://localhost');

  // La API y el cliente comparten un puerto en desarrollo.
  const handler = ROUTES[url.pathname];
  if (handler) {
    try {
      const body = req.method === 'POST' ? await readJson(req) : {};
      const result = handler(body, url);
      json(res, 'error' in (result as object) ? 400 : 200, result);
    } catch (err) {
      json(res, 500, { error: (err as Error).message });
    }
    return;
  }

  const path = url.pathname === '/' ? '/index.html' : url.pathname;

  // Rechazá cualquier cosa que escape del web root.
  const resolved = join(WEB_ROOT, normalize(path).replace(/^(\.\.[/\\])+/, ''));
  if (!resolved.startsWith(WEB_ROOT)) {
    json(res, 403, { error: 'forbidden' });
    return;
  }

  try {
    const data = await readFile(resolved);
    res.writeHead(200, {
      'content-type': MIME[extname(resolved)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(data);
  } catch {
    json(res, 404, { error: 'not found' });
  }
});

const PORT = Number(process.env.PORT ?? 5173);
web.listen(PORT, () => {
  console.log(`\n  demo:  http://localhost:${PORT}`);
  console.log(`  api:   http://localhost:${PORT}/api/catalog\n`);
});
