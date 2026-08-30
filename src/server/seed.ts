import { stableBucket } from '../core/hash.js';
import type { Experiment, FeatureFlag, MetricEvent } from '../core/types.js';

export const experimentFlag: FeatureFlag = {
  id: 'flag_command_palette',
  key: 'command-palette-v2',
  name: 'Command palette onboarding',
  description: 'Tests a guided command palette against the current keyboard-first onboarding.',
  environment: 'production',
  status: 'active',
  enabled: true,
  version: 14,
  salt: 'cohortline-command-palette-2026-08',
  rolloutBps: 5_000,
  offVariantKey: 'control',
  variants: [
    { key: 'control', label: 'Keyboard first', value: 'keyboard-first', weightBps: 5_000 },
    { key: 'guided', label: 'Guided palette', value: 'guided-palette', weightBps: 5_000 },
  ],
  rules: [],
  updatedAt: '2026-08-29T18:42:00.000Z',
};

export const rolloutFlag: FeatureFlag = {
  id: 'flag_ai_briefing',
  key: 'ai-briefing-card',
  name: 'AI briefing card',
  description: 'Progressively releases a contextual project briefing while preserving an enterprise preview lane.',
  environment: 'production',
  status: 'active',
  enabled: true,
  version: 9,
  salt: 'cohortline-ai-briefing-2026-08',
  rolloutBps: 3_500,
  offVariantKey: 'off',
  variants: [
    { key: 'off', label: 'Current experience', value: false, weightBps: 0 },
    { key: 'on', label: 'AI briefing enabled', value: true, weightBps: 10_000 },
  ],
  rules: [
    {
      id: 'rule_enterprise_preview',
      priority: 1,
      attribute: 'plan',
      operator: 'equals',
      value: 'enterprise',
      variantKey: 'on',
      description: 'Enterprise preview lane',
    },
    {
      id: 'rule_team_regions',
      priority: 2,
      attribute: 'region',
      operator: 'in',
      value: ['us-east', 'us-west'],
      variantKey: 'on',
      description: 'Approved regional cohort',
    },
  ],
  updatedAt: '2026-08-30T13:18:00.000Z',
};

export const commandPaletteExperiment: Experiment = {
  id: 'exp_command_palette',
  flagId: experimentFlag.id,
  name: 'Guided command palette activation',
  hypothesis: 'Showing a guided palette during onboarding increases first-session activation without harming reliability.',
  primaryMetric: 'first_session_activation',
  controlVariant: 'control',
  treatmentVariant: 'guided',
  expectedWeights: { control: 0.5, guided: 0.5 },
  minimumSampleSizePerVariant: 1_500,
  maximumErrorRateIncrease: 0.005,
  maximumLatencyIncreasePercent: 8,
  currentRolloutBps: 5_000,
  startedAt: '2026-08-18T14:00:00.000Z',
  status: 'running',
};

export interface SeedSubject {
  subjectKey: string;
  converted: boolean;
  errored: boolean;
  latencyMs: number;
}

export function outcomeFor(subjectKey: string, variant: string): SeedSubject {
  const conversionThreshold = variant === 'guided' ? 1_360 : 1_120;
  const errorThreshold = variant === 'guided' ? 185 : 180;
  const latencyFloor = variant === 'guided' ? 426 : 410;
  return {
    subjectKey,
    converted: stableBucket(subjectKey, 'cohortline-outcome', `${variant}:conversion`) < conversionThreshold,
    errored: stableBucket(subjectKey, 'cohortline-outcome', `${variant}:error`) < errorThreshold,
    latencyMs: latencyFloor + stableBucket(subjectKey, 'cohortline-outcome', `${variant}:latency`) % 42,
  };
}

export function eventsFor(subject: SeedSubject, experimentId: string): MetricEvent[] {
  const occurredAt = '2026-08-30T12:00:00.000Z';
  const events: MetricEvent[] = [
    {
      eventId: `latency_${subject.subjectKey}`,
      experimentId,
      subjectKey: subject.subjectKey,
      kind: 'latency',
      value: subject.latencyMs,
      occurredAt,
    },
  ];
  if (subject.converted) {
    events.push({
      eventId: `conversion_${subject.subjectKey}`,
      experimentId,
      subjectKey: subject.subjectKey,
      kind: 'conversion',
      value: 1,
      occurredAt,
    });
  }
  if (subject.errored) {
    events.push({
      eventId: `error_${subject.subjectKey}`,
      experimentId,
      subjectKey: subject.subjectKey,
      kind: 'error',
      value: 1,
      occurredAt,
    });
  }
  return events;
}
