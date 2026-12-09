import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { guardRequest } from './http-guard.js';
import { buildMcpServer } from './mcp.js';
import type { FridgeService } from './service.js';

export const LOOPBACK_HOST = '127.0.0.1';

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

function refuse(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

export function startHttpServer(service: FridgeService, port: number): Server {
  const handler = createMcpHandler(() => buildMcpServer(service), { responseMode: 'json' });
  const nodeHandler = toNodeHandler(handler);
  const server = createServer((req, res) => {
    let pathname = '/';
    try {
      pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      refuse(res, 400, 'bad request');
      return;
    }
    const decision = guardRequest({
      method: req.method ?? 'GET',
      host: header(req, 'host'),
      secFetchSite: header(req, 'sec-fetch-site'),
      contentLength: header(req, 'content-length'),
      pathname,
    });
    if (!('ok' in decision)) {
      refuse(res, decision.status, decision.body);
      return;
    }
    void nodeHandler(req as unknown as Parameters<typeof nodeHandler>[0], res);
  });
  server.listen(port, LOOPBACK_HOST);
  return server;
}
