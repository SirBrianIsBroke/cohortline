import { stableBucket } from './hash.js';
import type {
  EvaluationIdentity,
  EvaluationResult,
  FeatureFlag,
  TargetingRule,
  Variant,
} from './types.js';

function matchesRule(rule: TargetingRule, identity: EvaluationIdentity): boolean {
  if (!Object.hasOwn(identity.attributes, rule.attribute)) return false;
  const observed = identity.attributes[rule.attribute];
  if (observed === undefined) return false;
  if (rule.operator === 'equals') return String(observed) === String(rule.value);
  return Array.isArray(rule.value) && rule.value.map(String).includes(String(observed));
}

function variantFor(flag: FeatureFlag, key: string): Variant {
  const variant = flag.variants.find((item) => item.key === key);
  if (!variant) throw new Error(`Flag ${flag.key} references unknown variant ${key}.`);
  return variant;
}

function weightedVariant(flag: FeatureFlag, bucket: number): Variant {
  const total = flag.variants.reduce((sum, variant) => sum + variant.weightBps, 0);
  if (total !== 10_000) {
    throw new Error(`Flag ${flag.key} variant weights must total 10,000 basis points.`);
  }
  let cursor = 0;
  for (const variant of flag.variants) {
    cursor += variant.weightBps;
    if (bucket < cursor) return variant;
  }
  return flag.variants[flag.variants.length - 1];
}

export function evaluateFlag(
  flag: FeatureFlag,
  identity: EvaluationIdentity,
): EvaluationResult {
  const rolloutBucket = stableBucket(identity.key, flag.salt, 'rollout');
  const base = {
    flagKey: flag.key,
    flagVersion: flag.version,
    identityKey: identity.key,
    rolloutBucket,
  };

  if (!flag.enabled || flag.status !== 'active') {
    const variant = variantFor(flag, flag.offVariantKey);
    return {
      ...base,
      variantKey: variant.key,
      value: variant.value,
      reason: 'disabled',
      variantBucket: null,
      trace: [{ label: 'Flag state', detail: 'Flag is not active.', status: 'selected' }],
    };
  }

  const trace: EvaluationResult['trace'] = [];
  for (const rule of [...flag.rules].sort((left, right) => left.priority - right.priority)) {
    if (matchesRule(rule, identity)) {
      const variant = variantFor(flag, rule.variantKey);
      trace.push({ label: rule.description, detail: `${rule.attribute} matched.`, status: 'matched' });
      trace.push({ label: 'Targeted variant', detail: variant.label, status: 'selected' });
      return {
        ...base,
        variantKey: variant.key,
        value: variant.value,
        reason: 'targeted',
        variantBucket: null,
        trace,
      };
    }
    trace.push({ label: rule.description, detail: `${rule.attribute} did not match.`, status: 'skipped' });
  }

  if (rolloutBucket >= flag.rolloutBps) {
    const variant = variantFor(flag, flag.offVariantKey);
    trace.push({
      label: 'Progressive rollout',
      detail: `Bucket ${rolloutBucket} is outside 0–${flag.rolloutBps - 1}.`,
      status: 'selected',
    });
    return {
      ...base,
      variantKey: variant.key,
      value: variant.value,
      reason: 'outside_rollout',
      variantBucket: null,
      trace,
    };
  }

  const variantBucket = stableBucket(identity.key, flag.salt, 'variant');
  const variant = weightedVariant(flag, variantBucket);
  trace.push({
    label: 'Progressive rollout',
    detail: `Bucket ${rolloutBucket} is inside 0–${flag.rolloutBps - 1}.`,
    status: 'matched',
  });
  trace.push({
    label: 'Weighted variant',
    detail: `Bucket ${variantBucket} selected ${variant.label}.`,
    status: 'selected',
  });
  return {
    ...base,
    variantKey: variant.key,
    value: variant.value,
    reason: 'rollout',
    variantBucket,
    trace,
  };
}
