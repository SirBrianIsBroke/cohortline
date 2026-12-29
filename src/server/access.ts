import { randomBytes } from 'node:crypto';
import { parseCookie, stringifySetCookie } from 'cookie';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ServerResponse } from 'node:http';

const cookieName = 'cohortline_session';
const lifetime = 8 * 60 * 60;
const localHosts = ['localhost', '127.0.0.1'];

export async function protectApi(app: FastifyInstance) {
  const port = Number(process.env.PORT ?? 3006);
  const configured = process.env.COHORTLINE_ORIGIN;
  const origins = configured
    ? [configured]
    : localHosts.flatMap((host) => [`http://${host}:${port}`, `http://${host}:5175`]);
  const key = process.env.COHORTLINE_DEMO_KEY;
  if (!localHosts.includes(process.env.HOST ?? '127.0.0.1') && !key) {
    throw new Error('Set COHORTLINE_DEMO_KEY before binding outside loopback.');
  }
  const sessions = new Map<string, number>();
  const streams = new Set<ServerResponse>();

  await app.register(rateLimit, { max: 180, timeWindow: '1 minute' });
  app.addHook('preClose', async () => {
    for (const stream of streams) stream.end();
    sessions.clear();
  });

  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
    const path = request.routeOptions.url;
    if (!path?.startsWith('/api/') || path === '/api/health') return;
    reply.header('Cache-Control', 'no-store');
    const origin = request.headers.origin;
    if (
      (origin && !origins.includes(origin)) ||
      request.headers['sec-fetch-site'] === 'cross-site'
    ) {
      return reply.code(403).send({ error: 'Origin denied.' });
    }

    const supplied = request.headers['x-cohortline-key'];
    if (key && supplied === key) return;
    if (supplied || (key && request.method === 'POST' && path !== '/api/evaluate')) {
      return reply.code(401).send({ error: 'Operator key required.' });
    }

    const now = Date.now();
    const id = parseCookie(request.headers.cookie ?? '')[cookieName];
    const active = id && (sessions.get(id) ?? 0) > now;
    if (path === '/api/overview' && !active) {
      for (const [token, expiry] of sessions) {
        if (expiry <= now) sessions.delete(token);
      }
      if (sessions.size >= 512) return reply.code(503).send({ error: 'Session limit reached.' });
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, now + lifetime * 1000);
      reply.header(
        'Set-Cookie',
        stringifySetCookie(cookieName, token, {
          path: '/api',
          httpOnly: true,
          sameSite: 'strict',
          maxAge: lifetime,
          secure: configured?.startsWith('https://') ?? false,
        }),
      );
      return;
    }
    if (!active)
      return reply.code(401).send({ error: 'Refresh the workbench to start a session.' });
    if (request.method === 'POST' && !origin) {
      return reply.code(403).send({ error: 'Origin required.' });
    }
  });

  return function stream(
    reply: FastifyReply,
    subscribe: (send: (event: string) => void) => () => void,
  ) {
    if (streams.size >= 64) return reply.code(429).send({ error: 'Stream limit reached.' });
    const response = reply.raw;
    const token = parseCookie(reply.request.headers.cookie ?? '')[cookieName];
    const expiry = (token && sessions.get(token)) || Date.now() + lifetime * 1000;
    reply.hijack();
    response.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    });
    streams.add(response);
    const send = (event: string) => {
      if (Date.now() >= expiry || response.writableNeedDrain) return void response.end();
      response.write(`event: ${event}\ndata: {}\n\n`);
    };
    const unsubscribe = subscribe(send);
    const heartbeat = setInterval(() => send('heartbeat'), 15_000);
    const timeout = setTimeout(() => response.end(), expiry - Date.now());
    response.once('close', () => {
      clearInterval(heartbeat);
      clearTimeout(timeout);
      unsubscribe();
      streams.delete(response);
    });
    send('ready');
  };
}
