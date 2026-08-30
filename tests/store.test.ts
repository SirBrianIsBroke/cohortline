import { afterEach, describe, expect, it } from 'vitest';
import type { CohortlineStore as StoreType } from '../src/server/store.js';
import { CohortlineStore } from '../src/server/store.js';

const stores: StoreType[] = [];

function store(): CohortlineStore {
  const instance = new CohortlineStore();
  instance.seedDemo();
  stores.push(instance);
  return instance;
}

afterEach(() => {
  while (stores.length > 0) stores.pop()?.close();
});

describe('CohortlineStore', () => {
  it('builds the seeded report from assignments and metric events', () => {
    const overview = store().overview();

    expect(overview.traffic.assignments).toBe(6_200);
    expect(overview.report.control.assigned + overview.report.treatment.assigned).toBe(6_200);
    expect(overview.report.verdict).toBe('RAMP');
    expect(overview.gate.decision).toBe('advance');
  });

  it('keeps an experiment assignment sticky', () => {
    const instance = store();
    let index = 20_000;
    let identity = { key: `visitor_${index}`, attributes: {} };
    while (instance.evaluate('command-palette-v2', identity).reason !== 'rollout') {
      index += 1;
      identity = { key: `visitor_${index}`, attributes: {} };
    }

    const first = instance.assign('exp_command_palette', identity);
    const second = instance.assign('exp_command_palette', identity);

    expect(first.assignment?.variant).toBe(second.assignment?.variant);
    expect(first.sticky).toBe(false);
    expect(second.sticky).toBe(true);
  });

  it('rejects duplicate metric events by event ID', () => {
    const instance = store();
    const event = {
      eventId: 'evt_test_idempotency',
      experimentId: 'exp_command_palette',
      subjectKey: 'subject_00001',
      kind: 'conversion' as const,
      value: 1,
      occurredAt: '2026-08-30T20:00:00.000Z',
    };

    expect(instance.ingestEvents([event])).toEqual({ accepted: 1, duplicates: 0 });
    expect(instance.ingestEvents([event])).toEqual({ accepted: 0, duplicates: 1 });
    expect(instance.overview().traffic.duplicatesRejected).toBe(1);
  });

  it('versions rollout changes and records the actor', () => {
    const instance = store();
    const before = instance.getFlag('ai-briefing-card')!;
    const after = instance.updateRollout('ai-briefing-card', 5_000, 'test-suite');

    expect(after.version).toBe(before.version + 1);
    expect(after.rolloutBps).toBe(5_000);
    expect(instance.getAudit()[0]?.actor).toBe('test-suite');
  });
});
