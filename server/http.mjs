import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { timingSafeEqual } from 'node:crypto';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { previewHeader, previewKeyPattern } from '../js/booking-preview.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const media = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
}));
const staticPath = /^(?:[a-z0-9-]+\.html|(?:assets|js|css|3KD\/frontend)\/[A-Za-z0-9_.\/-]+)$/;
const apiPath = /^api\/booking\/(dates|times|book|status)$/;

async function parseBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8192) throw new Error('Request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createBookingServer({ dispatch, origins, previewKey, projectPath = '/laundry-delivery/' }) {
  if (previewKey && !previewKeyPattern.test(previewKey)) throw new Error('Invalid local preview key');
  const expectedKey = previewKey ? Buffer.from(previewKey, 'hex') : null;
  const perClient = new Map();
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const path = new URL(request.url, 'http://local.invalid').pathname;
    if (!path.startsWith(projectPath)) return response.writeHead(404).end();
    const relative = path.slice(projectPath.length) || 'index.html';
    const action = relative.match(apiPath)?.[1];

    if (action) {
      const send = (status, body) => response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      }).end(body === undefined ? undefined : JSON.stringify(body));
      response.setHeader('Vary', 'Origin');
      const origin = request.headers.origin;
      if (!origins.includes(origin)) return send(403, { error: 'origin_not_allowed' });
      response.setHeader('Access-Control-Allow-Origin', origin);
      if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', expectedKey ? 'Content-Type, ' + previewHeader : 'Content-Type');
        return send(204);
      }
      if (request.method !== 'POST') return send(405, { error: 'method_not_allowed' });
      if (expectedKey) {
        const supplied = request.headers[previewHeader.toLowerCase()];
        if (typeof supplied !== 'string' || !previewKeyPattern.test(supplied) ||
            !timingSafeEqual(expectedKey, Buffer.from(supplied, 'hex'))) {
          return send(403, { error: 'preview_unauthorized' });
        }
      }
      if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
        return send(415, { error: 'invalid_request' });
      }
      const minute = Math.floor(Date.now() / 60000);
      const ip = request.socket.remoteAddress;
      const previous = perClient.get(ip);
      const count = previous?.minute === minute ? previous.count + 1 : 1;
      perClient.set(ip, { minute, count });
      if (count > 50) return send(429, { error: 'rate_limited' });
      let body;
      try { body = await parseBody(request); } catch { return send(400, { error: 'invalid_request' }); }
      const result = await dispatch(action, body);
      return send(result.status, result.body);
    }

    if (!['GET', 'HEAD'].includes(request.method) || !staticPath.test(relative) ||
        relative.split('/').some(part => !part || part.startsWith('.'))) return response.writeHead(404).end();
    const location = resolve(root, relative);
    const type = media.get(extname(location));
    if (!type || !location.startsWith(root + sep)) return response.writeHead(404).end();
    try {
      const bytes = await readFile(location);
      response.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length });
      return response.end(request.method === 'HEAD' ? undefined : bytes);
    } catch {
      return response.writeHead(404).end();
    }
  });
  server.requestTimeout = 20000;
  const cleanup = setInterval(() => {
    const now = Math.floor(Date.now() / 60000);
    for (const [ip, entry] of perClient) {
      if (entry.minute < now) perClient.delete(ip);
    }
  }, 60000).unref();
  server.on('close', () => clearInterval(cleanup));
  return server;
}
