/**
 * Production HTTP API.
 *
 * The server is the authority for everything that matters. The client sends
 * intent (which car, which slot) and receives state. The client never sends
 * a position, a time or a result.
 *
 * For the demo this runs on Node's built-in http module, with no framework
 * and no dependencies, so it can be dropped into a container as-is.
 */

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { ROUTES } from './routes.js';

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

export function createApiServer(port: number): ReturnType<typeof createServer> {
  const server = createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      json(res, 204, {});
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');
    const handler = ROUTES[url.pathname];
    if (!handler) {
      json(res, 404, { error: 'not found' });
      return;
    }

    try {
      const body = req.method === 'POST' ? await readJson(req) : {};
      const result = handler(body, url);
      json(res, 'error' in (result as object) ? 400 : 200, result);
    } catch (err) {
      json(res, 500, { error: (err as Error).message });
    }
  });

  server.listen(port, () => {
    console.log(`hot rod api listening on http://localhost:${port}`);
  });

  return server;
}

// Run directly: npx tsx src/server/index.ts
if (process.argv[1] && process.argv[1].includes('index')) {
  createApiServer(Number(process.env.PORT ?? 3000));
}
