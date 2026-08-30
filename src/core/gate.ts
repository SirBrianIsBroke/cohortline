import type { ExperimentReport, RolloutGate } from './types.js';

const rolloutStages = [500, 2_500, 5_000, 10_000];

export function evaluateRolloutGate(report: ExperimentReport): RolloutGate {
  const current = report.experiment.currentRolloutBps;
  if (current >= 10_000) {
    return {
      decision: 'complete',
      currentRolloutBps: current,
      nextRolloutBps: current,
      reason: 'The treatment is already available to the full eligible audience.',
    };
  }
  if (report.verdict === 'HOLD') {
    return {
      decision: 'hold',
      currentRolloutBps: current,
      nextRolloutBps: current,
      reason: 'A statistical or operational guardrail is blocking expansion.',
    };
  }
  if (report.verdict === 'OBSERVE') {
    return {
      decision: 'observe',
      currentRolloutBps: current,
      nextRolloutBps: current,
      reason: 'The result needs more evidence before the audience expands.',
    };
  }
  const next = rolloutStages.find((stage) => stage > current) ?? 10_000;
  return {
    decision: 'advance',
    currentRolloutBps: current,
    nextRolloutBps: next,
    reason: `Primary metric improved and every guardrail is clear. Advance to ${next / 100}%.`,
  };
}
