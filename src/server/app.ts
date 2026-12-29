import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { z } from 'zod';
import { protectApi } from './access.js';
import { CohortlineStore, Conflict } from './store.js';

const identitySchema = z.strictObject({
  key: z.string().min(1).max(128),
  attributes: z
    .record(
      z.string().regex(/^[a-zA-Z][\w.-]{0,63}$/),
      z.union([z.string().max(500), z.number(), z.boolean()]),
    )
    .refine((values) => Object.keys(values).length <= 32)
    .default({}),
});

const eventSchema = z.strictObject({
  eventId: z.string().min(1).max(160),
  experimentId: z.string().min(1).max(128),
  subjectKey: z.string().min(1).max(128),
  kind: z.enum(['conversion', 'error', 'latency']),
  value: z.number().finite().min(0).max(86_400_000),
  occurredAt: z.iso.datetime(),
});

export async function buildApp(store: CohortlineStore) {
  const app = Fastify({ logger: false, bodyLimit: 96 * 1024 });

  const stream = await protectApi(app);

  app.get('/api/health', async () => ({ status: 'ok', service: 'cohortline' }));
  app.get('/api/overview', async () => store.overview());

  app.post('/api/evaluate', async (request) => {
    const body = z
      .strictObject({ flagKey: z.string().min(1), identity: identitySchema })
      .parse(request.body);
    return store.evaluate(body.flagKey, body.identity);
  });

  app.post('/api/experiments/:id/assign', async (request) => {
    const params = z.strictObject({ id: z.string().min(1) }).parse(request.params);
    const identity = identitySchema.parse(request.body);
    return store.assign(params.id, identity);
  });

  app.post('/api/events/batch', async (request) => {
    const body = z
      .strictObject({ events: z.array(eventSchema).min(1).max(100) })
      .parse(request.body);
    return store.ingestEvents(body.events);
  });

  app.post('/api/flags/:key/rollout', async (request) => {
    const params = z.strictObject({ key: z.string().min(1) }).parse(request.params);
    const body = z
      .strictObject({ rolloutBps: z.int().min(0).max(10_000), expectedVersion: z.int().positive() })
      .parse(request.body);
    return store.updateRollout(params.key, body.rolloutBps, 'console-demo', body.expectedVersion);
  });

  app.get('/api/stream', async (_request, reply) => {
    return stream(reply, (send) => store.subscribe(() => send('flag.updated')));
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) return reply.code(400).send({ error: 'Invalid request.' });
    if (error instanceof Conflict) return reply.code(409).send({ error: error.message });
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'Request rejected.' });
    }
    return reply.code(500).send({ error: 'Unable to complete request.' });
  });

  const clientRoot = join(process.cwd(), 'dist/client');
  if (existsSync(clientRoot)) {
    await app.register(fastifyStatic, { root: clientRoot });
    app.setNotFoundHandler((_request, reply) => reply.sendFile('index.html'));
  }

  return app;
}
