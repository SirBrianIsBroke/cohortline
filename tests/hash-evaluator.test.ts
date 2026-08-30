import { describe, expect, it } from 'vitest';
import { evaluateFlag } from '../src/core/evaluator.js';
import { stableBucket } from '../src/core/hash.js';
import type { FeatureFlag } from '../src/core/types.js';

function flag(overrides: Partial<FeatureFlag> = {}): FeatureFlag {
  return {
    id: 'flag_test',
    key: 'test-flag',
    name: 'Test flag',
    description: 'Test fixture',
    environment: 'test',
    status: 'active',
    enabled: true,
    version: 1,
    salt: 'fixture-salt',
    rolloutBps: 10_000,
    offVariantKey: 'off',
    variants: [
      { key: 'off', label: 'Off', value: false, weightBps: 5_000 },
      { key: 'on', label: 'On', value: true, weightBps: 5_000 },
    ],
    rules: [],
    updatedAt: '2026-08-30T00:00:00.000Z',
    ...overrides,
  };
}

describe('stableBucket', () => {
  it('returns a stable basis-point bucket for the same identity and channel', () => {
    const first = stableBucket('user_42', 'salt', 'rollout');
    expect(stableBucket('user_42', 'salt', 'rollout')).toBe(first);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(10_000);
  });

  it('produces a balanced split over a large deterministic cohort', () => {
    const left = Array.from({ length: 10_000 }, (_, index) =>
      stableBucket(`subject_${index}`, 'distribution', 'variant'),
    ).filter((bucket) => bucket < 5_000).length;

    expect(left).toBeGreaterThan(4_800);
    expect(left).toBeLessThan(5_200);
  });
});

describe('evaluateFlag', () => {
  it('honors targeting rules before progressive rollout', () => {
    const result = evaluateFlag(flag({
      rolloutBps: 0,
      rules: [{
        id: 'enterprise',
        priority: 1,
        attribute: 'plan',
        operator: 'equals',
        value: 'enterprise',
        variantKey: 'on',
        description: 'Enterprise preview',
      }],
    }), { key: 'user_1', attributes: { plan: 'enterprise' } });

    expect(result.variantKey).toBe('on');
    expect(result.reason).toBe('targeted');
  });

  it('returns the off variant outside the rollout boundary', () => {
    const result = evaluateFlag(flag({ rolloutBps: 0 }), {
      key: 'user_2',
      attributes: {},
    });

    expect(result.variantKey).toBe('off');
    expect(result.reason).toBe('outside_rollout');
    expect(result.variantBucket).toBeNull();
  });

  it('returns the off variant when a flag is paused', () => {
    const result = evaluateFlag(flag({ status: 'paused' }), {
      key: 'user_3',
      attributes: {},
    });

    expect(result.reason).toBe('disabled');
  });

  it('rejects invalid variant weights instead of silently biasing traffic', () => {
    expect(() => evaluateFlag(flag({
      variants: [
        { key: 'off', label: 'Off', value: false, weightBps: 2_000 },
        { key: 'on', label: 'On', value: true, weightBps: 2_000 },
      ],
    }), { key: 'user_4', attributes: {} })).toThrow('10,000 basis points');
  });
});
