import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app.js';
import { CohortlineStore } from '../src/server/store.js';

const apps: FastifyInstance[] = [];
const stores: CohortlineStore[] = [];

async function session(app: Awaited<ReturnType<typeof buildApp>>) {
  const response = await app.inject({ url: '/api/overview' });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  const cookie = String(response.headers['set-cookie']).split(';')[0];
  expect(response.headers['set-cookie']).toContain('HttpOnly');
  return { cookie, origin: 'http://127.0.0.1:3006' };
}

async function fixture() {
  const store = new CohortlineStore();
  store.seedDemo();
  const app = await buildApp(store);
  apps.push(app);
  stores.push(store);
  return { app, store };
}

afterEach(async () => {
  while (apps.length > 0) await apps.pop()?.close();
  while (stores.length > 0) stores.pop()?.close();
});

describe('Cohortline API', () => {
  it('evaluates an identity with a trace', async () => {
    const { app } = await fixture();
    const response = await app.inject({
      method: 'POST',
      url: '/api/evaluate',
      headers: await session(app),
      payload: {
        flagKey: 'ai-briefing-card',
        identity: { key: 'enterprise_user', attributes: { plan: 'enterprise' } },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().reason).toBe('targeted');
    expect(response.json().variantKey).toBe('on');
  });

  it('requires a session for control-plane mutations', async () => {
    const { app } = await fixture();
    const response = await app.inject({
      method: 'POST',
      url: '/api/flags/ai-briefing-card/rollout',
      payload: { rolloutBps: 5_000 },
    });

    expect(response.statusCode).toBe(401);
  });

  it('accepts a versioned staged rollout update', async () => {
    const { app, store } = await fixture();
    const response = await app.inject({
      method: 'POST',
      url: '/api/flags/ai-briefing-card/rollout',
      headers: await session(app),
      payload: { rolloutBps: 5_000, expectedVersion: store.getFlag('ai-briefing-card')!.version },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().rolloutBps).toBe(5_000);
  });
  it('rejects anonymous streams and cross-site requests', async () => {
    const { app } = await fixture();
    expect((await app.inject({ url: '/api/stream' })).statusCode).toBe(401);
    const headers = { ...(await session(app)), origin: 'https://other.example' };
    const response = await app.inject({
      method: 'POST',
      url: '/api/evaluate',
      headers,
      payload: {},
    });
    expect(response.statusCode).toBe(403);
  });
  it('rejects a stale rollout without another audit entry', async () => {
    const { app, store } = await fixture();
    const key = 'command-palette-v2';
    const expectedVersion = store.getFlag(key)!.version;
    const change = {
      method: 'POST' as const,
      url: '/api/flags/' + key + '/rollout',
      headers: await session(app),
      payload: { rolloutBps: 7500, expectedVersion },
    };
    expect((await app.inject(change)).statusCode).toBe(200);
    const audit = store.getAudit();
    expect((await app.inject(change)).statusCode).toBe(409);
    expect(store.getAudit()).toEqual(audit);
  });

  it('requires an assignment and rejects conflicting metric retries atomically', async () => {
    const { store } = await fixture();
    const event = {
      eventId: 'fixture-id',
      experimentId: 'exp_command_palette',
      subjectKey: 'subject_00001',
      kind: 'conversion' as const,
      value: 1,
      occurredAt: '2026-08-30T20:00:00.000Z',
    };
    expect(() => store.ingestEvents([{ ...event, subjectKey: 'missing' }])).toThrow('assignment');
    expect(() => store.ingestEvents([event, { ...event, value: 0 }])).toThrow('Metric ID');
    expect(store.ingestEvents([event]).accepted).toBe(1);
  });
});
