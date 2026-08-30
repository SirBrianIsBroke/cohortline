export type FlagStatus = 'active' | 'paused' | 'archived';
export type RuleOperator = 'equals' | 'in';
export type ExperimentVerdict = 'RAMP' | 'HOLD' | 'OBSERVE';
export type GuardrailStatus = 'clear' | 'blocked' | 'watch';

export interface Variant {
  key: string;
  label: string;
  value: boolean | string | number | Record<string, unknown>;
  weightBps: number;
}

export interface TargetingRule {
  id: string;
  priority: number;
  attribute: string;
  operator: RuleOperator;
  value: string | string[];
  variantKey: string;
  description: string;
}

export interface FeatureFlag {
  id: string;
  key: string;
  name: string;
  description: string;
  environment: string;
  status: FlagStatus;
  enabled: boolean;
  version: number;
  salt: string;
  rolloutBps: number;
  offVariantKey: string;
  variants: Variant[];
  rules: TargetingRule[];
  updatedAt: string;
}

export interface EvaluationIdentity {
  key: string;
  attributes: Record<string, string | number | boolean>;
}

export interface EvaluationTraceStep {
  label: string;
  detail: string;
  status: 'matched' | 'skipped' | 'selected';
}

export interface EvaluationResult {
  flagKey: string;
  flagVersion: number;
  identityKey: string;
  variantKey: string;
  value: Variant['value'];
  reason: 'disabled' | 'targeted' | 'rollout' | 'outside_rollout';
  rolloutBucket: number;
  variantBucket: number | null;
  trace: EvaluationTraceStep[];
}

export interface Experiment {
  id: string;
  flagId: string;
  name: string;
  hypothesis: string;
  primaryMetric: string;
  controlVariant: string;
  treatmentVariant: string;
  expectedWeights: Record<string, number>;
  minimumSampleSizePerVariant: number;
  maximumErrorRateIncrease: number;
  maximumLatencyIncreasePercent: number;
  currentRolloutBps: number;
  startedAt: string;
  status: 'running' | 'paused' | 'completed';
}

export interface Assignment {
  experimentId: string;
  subjectKey: string;
  variant: string;
  flagVersion: number;
  assignedAt: string;
}

export interface MetricEvent {
  eventId: string;
  experimentId: string;
  subjectKey: string;
  kind: 'conversion' | 'error' | 'latency';
  value: number;
  occurredAt: string;
}

export interface ConfidenceInterval {
  low: number;
  high: number;
}

export interface VariantMetrics {
  variant: string;
  assigned: number;
  conversions: number;
  conversionRate: number;
  conversionInterval: ConfidenceInterval;
  errors: number;
  errorRate: number;
  averageLatencyMs: number;
}

export interface Guardrail {
  id: string;
  label: string;
  observed: string;
  threshold: string;
  status: GuardrailStatus;
}

export interface ExperimentReport {
  experiment: Experiment;
  control: VariantMetrics;
  treatment: VariantMetrics;
  absoluteLift: number;
  relativeLift: number;
  differenceInterval: ConfidenceInterval;
  pValue: number;
  sampleRatioPValue: number;
  sampleSizeMet: boolean;
  guardrails: Guardrail[];
  verdict: ExperimentVerdict;
  generatedAt: string;
}

export interface RolloutGate {
  decision: 'advance' | 'hold' | 'observe' | 'complete';
  currentRolloutBps: number;
  nextRolloutBps: number;
  reason: string;
}

export interface AuditEntry {
  id: number;
  action: string;
  actor: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface Overview {
  project: string;
  environment: string;
  flags: FeatureFlag[];
  report: ExperimentReport;
  gate: RolloutGate;
  audit: AuditEntry[];
  traffic: {
    assignments: number;
    events: number;
    duplicatesRejected: number;
  };
}
