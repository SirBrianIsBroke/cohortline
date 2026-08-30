import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { z } from 'zod';
import type { MetricEvent } from '../core/types.js';
import { CohortlineStore } from './store.js';

const identitySchema = z.object({
  key: z.string().min(1).max(128),
  attributes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});

const eventSchema = z.object({
  eventId: z.string().min(1).max(160),
  experimentId: z.string().min(1).max(128),
  subjectKey: z.string().min(1).max(128),
  kind: z.enum(['conversion', 'error', 'latency']),
  value: z.number().finite(),
  occurredAt: z.iso.datetime(),
});

function requireWriteKey(header: string | string[] | undefined): void {
  if (header !== 'demo_write_key') throw new Error('A valid write key is required.');
}

export async function buildApp(store: CohortlineStore) {
  const app = Fastify({ logger: false });

  app.get('/api/health', async () => ({ status: 'ok', service: 'cohortline' }));
  app.get('/api/overview', async () => store.overview());

  app.post('/api/evaluate', async (request) => {
    const body = z.object({ flagKey: z.string().min(1), identity: identitySchema }).parse(request.body);
    return store.evaluate(body.flagKey, body.identity);
  });

  app.post('/api/experiments/:id/assign', async (request) => {
    const params = z.object({ id: z.string().min(1) }).parse(request.params);
    const identity = identitySchema.parse(request.body);
    return store.assign(params.id, identity);
  });

  app.post('/api/events/batch', async (request) => {
    requireWriteKey(request.headers['x-cohortline-key']);
    const body = z.object({ events: z.array(eventSchema).min(1).max(100) }).parse(request.body);
    return store.ingestEvents(body.events as MetricEvent[]);
  });

  app.post('/api/flags/:key/rollout', async (request) => {
    requireWriteKey(request.headers['x-cohortline-key']);
    const params = z.object({ key: z.string().min(1) }).parse(request.params);
    const body = z.object({ rolloutBps: z.number().int().min(0).max(10_000) }).parse(request.body);
    return store.updateRollout(params.key, body.rolloutBps, 'console-demo');
  });

  app.get('/api/stream', async (request, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'content-type': 'text/event-stream',
    });
    reply.raw.write('event: ready\ndata: {"connected":true}\n\n');
    const unsubscribe = store.subscribe((flag) => {
      reply.raw.write(`event: flag.updated\ndata: ${JSON.stringify(flag)}\n\n`);
    });
    const heartbeat = setInterval(() => reply.raw.write(': heartbeat\n\n'), 15_000);
    request.raw.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  app.setErrorHandler((error, _request, reply) => {
    const message = error instanceof Error ? error.message : String(error);
    const statusCode = error instanceof z.ZodError ? 400 : message.includes('write key') ? 401 : 500;
    reply.status(statusCode).send({ error: message });
  });

  const clientRoot = join(process.cwd(), 'dist/client');
  if (existsSync(clientRoot)) {
    await app.register(fastifyStatic, { root: clientRoot });
    app.setNotFoundHandler((_request, reply) => reply.sendFile('index.html'));
  }

  return app;
}
