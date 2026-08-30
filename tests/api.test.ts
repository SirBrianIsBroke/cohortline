import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app.js';
import { CohortlineStore } from '../src/server/store.js';

const apps: FastifyInstance[] = [];
const stores: CohortlineStore[] = [];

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
      payload: {
        flagKey: 'ai-briefing-card',
        identity: { key: 'enterprise_user', attributes: { plan: 'enterprise' } },
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().reason).toBe('targeted');
    expect(response.json().variantKey).toBe('on');
  });

  it('requires a write key for control-plane mutations', async () => {
    const { app } = await fixture();
    const response = await app.inject({
      method: 'POST',
      url: '/api/flags/ai-briefing-card/rollout',
      payload: { rolloutBps: 5_000 },
    });

    expect(response.statusCode).toBe(401);
  });

  it('accepts an authenticated staged rollout update', async () => {
    const { app } = await fixture();
    const response = await app.inject({
      method: 'POST',
      url: '/api/flags/ai-briefing-card/rollout',
      headers: { 'x-cohortline-key': 'demo_write_key' },
      payload: { rolloutBps: 5_000 },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().rolloutBps).toBe(5_000);
  });
});
