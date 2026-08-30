import { describe, expect, it } from 'vitest';
import { evaluateRolloutGate } from '../src/core/gate.js';
import { analyzeExperiment, wilsonInterval } from '../src/core/stats.js';
import type { Assignment, Experiment, MetricEvent } from '../src/core/types.js';

function experiment(overrides: Partial<Experiment> = {}): Experiment {
  return {
    id: 'exp_test',
    flagId: 'flag_test',
    name: 'Test experiment',
    hypothesis: 'Treatment improves activation.',
    primaryMetric: 'activation',
    controlVariant: 'control',
    treatmentVariant: 'treatment',
    expectedWeights: { control: 0.5, treatment: 0.5 },
    minimumSampleSizePerVariant: 50,
    maximumErrorRateIncrease: 0.01,
    maximumLatencyIncreasePercent: 10,
    currentRolloutBps: 2_500,
    startedAt: '2026-08-30T00:00:00.000Z',
    status: 'running',
    ...overrides,
  };
}

function fixture(controlCount: number, treatmentCount: number, controlWins: number, treatmentWins: number) {
  const assignments: Assignment[] = [];
  const events: MetricEvent[] = [];
  for (const [variant, count, conversions] of [
    ['control', controlCount, controlWins],
    ['treatment', treatmentCount, treatmentWins],
  ] as const) {
    for (let index = 0; index < count; index += 1) {
      const subjectKey = `${variant}_${index}`;
      assignments.push({
        experimentId: 'exp_test',
        subjectKey,
        variant,
        flagVersion: 1,
        assignedAt: '2026-08-30T00:00:00.000Z',
      });
      events.push({
        eventId: `latency_${subjectKey}`,
        experimentId: 'exp_test',
        subjectKey,
        kind: 'latency',
        value: variant === 'control' ? 400 : 420,
        occurredAt: '2026-08-30T00:00:00.000Z',
      });
      if (index < conversions) {
        events.push({
          eventId: `conversion_${subjectKey}`,
          experimentId: 'exp_test',
          subjectKey,
          kind: 'conversion',
          value: 1,
          occurredAt: '2026-08-30T00:00:00.000Z',
        });
      }
    }
  }
  return { assignments, events };
}

describe('experiment statistics', () => {
  it('returns a bounded Wilson interval', () => {
    const interval = wilsonInterval(12, 100);
    expect(interval.low).toBeGreaterThan(0);
    expect(interval.high).toBeLessThan(1);
    expect(interval.low).toBeLessThan(0.12);
    expect(interval.high).toBeGreaterThan(0.12);
  });

  it('recommends a ramp when lift is significant and guardrails are clear', () => {
    const data = fixture(1_000, 1_000, 100, 150);
    const report = analyzeExperiment(experiment(), data.assignments, data.events);

    expect(report.verdict).toBe('RAMP');
    expect(report.pValue).toBeLessThan(0.05);
    expect(report.guardrails.every((guardrail) => guardrail.status === 'clear')).toBe(true);
  });

  it('holds an experiment with a severe sample ratio mismatch', () => {
    const data = fixture(1_900, 100, 190, 15);
    const report = analyzeExperiment(experiment(), data.assignments, data.events);

    expect(report.verdict).toBe('HOLD');
    expect(report.sampleRatioPValue).toBeLessThan(0.001);
  });

  it('observes rather than declares a winner before minimum sample size', () => {
    const data = fixture(20, 20, 2, 10);
    const report = analyzeExperiment(experiment(), data.assignments, data.events);

    expect(report.sampleSizeMet).toBe(false);
    expect(report.verdict).toBe('OBSERVE');
  });
});

describe('rollout gate', () => {
  it('advances to the next staged boundary after a ramp verdict', () => {
    const data = fixture(1_000, 1_000, 100, 150);
    const gate = evaluateRolloutGate(
      analyzeExperiment(experiment({ currentRolloutBps: 2_500 }), data.assignments, data.events),
    );

    expect(gate.decision).toBe('advance');
    expect(gate.nextRolloutBps).toBe(5_000);
  });

  it('marks a full rollout complete', () => {
    const data = fixture(1_000, 1_000, 100, 150);
    const gate = evaluateRolloutGate(
      analyzeExperiment(experiment({ currentRolloutBps: 10_000 }), data.assignments, data.events),
    );

    expect(gate.decision).toBe('complete');
  });
});
