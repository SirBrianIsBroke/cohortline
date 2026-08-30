import type {
  Assignment,
  ConfidenceInterval,
  Experiment,
  ExperimentReport,
  MetricEvent,
  VariantMetrics,
} from './types.js';

function erf(value: number): number {
  const sign = value < 0 ? -1 : 1;
  const x = Math.abs(value);
  const t = 1 / (1 + 0.3275911 * x);
  const polynomial =
    (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - polynomial * Math.exp(-x * x));
}

function normalCdf(value: number): number {
  return 0.5 * (1 + erf(value / Math.sqrt(2)));
}

function erfc(value: number): number {
  return 1 - erf(value);
}

export function wilsonInterval(successes: number, total: number): ConfidenceInterval {
  if (total === 0) return { low: 0, high: 0 };
  const z = 1.96;
  const rate = successes / total;
  const denominator = 1 + (z * z) / total;
  const center = (rate + (z * z) / (2 * total)) / denominator;
  const margin =
    (z / denominator) *
    Math.sqrt((rate * (1 - rate)) / total + (z * z) / (4 * total * total));
  return { low: Math.max(0, center - margin), high: Math.min(1, center + margin) };
}

function metricsFor(
  variant: string,
  assignments: Assignment[],
  events: MetricEvent[],
): VariantMetrics {
  const subjects = new Set(
    assignments.filter((assignment) => assignment.variant === variant).map((assignment) => assignment.subjectKey),
  );
  const relevant = events.filter((event) => subjects.has(event.subjectKey));
  const conversions = new Set(
    relevant.filter((event) => event.kind === 'conversion' && event.value > 0).map((event) => event.subjectKey),
  ).size;
  const errors = new Set(
    relevant.filter((event) => event.kind === 'error' && event.value > 0).map((event) => event.subjectKey),
  ).size;
  const latencies = relevant.filter((event) => event.kind === 'latency').map((event) => event.value);
  const assigned = subjects.size;
  return {
    variant,
    assigned,
    conversions,
    conversionRate: assigned === 0 ? 0 : conversions / assigned,
    conversionInterval: wilsonInterval(conversions, assigned),
    errors,
    errorRate: assigned === 0 ? 0 : errors / assigned,
    averageLatencyMs:
      latencies.length === 0 ? 0 : latencies.reduce((sum, value) => sum + value, 0) / latencies.length,
  };
}

function twoProportionPValue(control: VariantMetrics, treatment: VariantMetrics): number {
  if (control.assigned === 0 || treatment.assigned === 0) return 1;
  const pooled =
    (control.conversions + treatment.conversions) / (control.assigned + treatment.assigned);
  const standardError = Math.sqrt(
    pooled * (1 - pooled) * (1 / control.assigned + 1 / treatment.assigned),
  );
  if (standardError === 0) return 1;
  const z = (treatment.conversionRate - control.conversionRate) / standardError;
  return Math.min(1, 2 * (1 - normalCdf(Math.abs(z))));
}

function sampleRatioPValue(
  control: VariantMetrics,
  treatment: VariantMetrics,
  experiment: Experiment,
): number {
  const total = control.assigned + treatment.assigned;
  if (total === 0) return 1;
  const controlWeight = experiment.expectedWeights[experiment.controlVariant] ?? 0.5;
  const treatmentWeight = experiment.expectedWeights[experiment.treatmentVariant] ?? 0.5;
  const expectedControl = total * controlWeight;
  const expectedTreatment = total * treatmentWeight;
  if (expectedControl === 0 || expectedTreatment === 0) return 0;
  const chiSquare =
    ((control.assigned - expectedControl) ** 2) / expectedControl +
    ((treatment.assigned - expectedTreatment) ** 2) / expectedTreatment;
  return Math.max(0, erfc(Math.sqrt(chiSquare / 2)));
}

export function analyzeExperiment(
  experiment: Experiment,
  assignments: Assignment[],
  events: MetricEvent[],
  generatedAt = new Date().toISOString(),
): ExperimentReport {
  const control = metricsFor(experiment.controlVariant, assignments, events);
  const treatment = metricsFor(experiment.treatmentVariant, assignments, events);
  const absoluteLift = treatment.conversionRate - control.conversionRate;
  const relativeLift = control.conversionRate === 0 ? 0 : absoluteLift / control.conversionRate;
  const differenceError = 1.96 * Math.sqrt(
    (control.conversionRate * (1 - control.conversionRate)) / Math.max(1, control.assigned) +
    (treatment.conversionRate * (1 - treatment.conversionRate)) / Math.max(1, treatment.assigned),
  );
  const pValue = twoProportionPValue(control, treatment);
  const sampleRatio = sampleRatioPValue(control, treatment, experiment);
  const sampleSizeMet =
    control.assigned >= experiment.minimumSampleSizePerVariant &&
    treatment.assigned >= experiment.minimumSampleSizePerVariant;
  const errorIncrease = treatment.errorRate - control.errorRate;
  const latencyIncrease = control.averageLatencyMs === 0
    ? 0
    : ((treatment.averageLatencyMs - control.averageLatencyMs) / control.averageLatencyMs) * 100;

  const guardrails: ExperimentReport['guardrails'] = [
    {
      id: 'sample-size',
      label: 'Minimum sample per variant',
      observed: `${Math.min(control.assigned, treatment.assigned).toLocaleString()} subjects`,
      threshold: `≥ ${experiment.minimumSampleSizePerVariant.toLocaleString()}`,
      status: sampleSizeMet ? 'clear' : 'watch',
    },
    {
      id: 'sample-ratio',
      label: 'Sample ratio mismatch',
      observed: `p=${sampleRatio.toFixed(4)}`,
      threshold: 'p ≥ 0.001',
      status: sampleRatio >= 0.001 ? 'clear' : 'blocked',
    },
    {
      id: 'error-rate',
      label: 'Error rate increase',
      observed: `${(errorIncrease * 100).toFixed(2)} pts`,
      threshold: `≤ ${(experiment.maximumErrorRateIncrease * 100).toFixed(2)} pts`,
      status: errorIncrease <= experiment.maximumErrorRateIncrease ? 'clear' : 'blocked',
    },
    {
      id: 'latency',
      label: 'Average latency increase',
      observed: `${latencyIncrease >= 0 ? '+' : ''}${latencyIncrease.toFixed(1)}%`,
      threshold: `≤ +${experiment.maximumLatencyIncreasePercent}%`,
      status: latencyIncrease <= experiment.maximumLatencyIncreasePercent ? 'clear' : 'blocked',
    },
  ];

  const blocked = guardrails.some((guardrail) => guardrail.status === 'blocked');
  const verdict = blocked
    ? 'HOLD'
    : sampleSizeMet && pValue < 0.05 && absoluteLift > 0
      ? 'RAMP'
      : 'OBSERVE';

  return {
    experiment,
    control,
    treatment,
    absoluteLift,
    relativeLift,
    differenceInterval: { low: absoluteLift - differenceError, high: absoluteLift + differenceError },
    pValue,
    sampleRatioPValue: sampleRatio,
    sampleSizeMet,
    guardrails,
    verdict,
    generatedAt,
  };
}
