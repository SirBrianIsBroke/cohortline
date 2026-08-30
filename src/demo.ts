import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CohortlineStore } from './server/store.js';

const store = new CohortlineStore();
store.seedDemo();
const overview = store.overview();
await mkdir(resolve('artifacts'), { recursive: true });
await writeFile(
  resolve('artifacts/latest-report.json'),
  `${JSON.stringify(overview, null, 2)}\n`,
  'utf8',
);

console.log(`Cohortline ${overview.report.experiment.id}`);
console.log(
  `Activation ${(overview.report.control.conversionRate * 100).toFixed(2)}% → ${(overview.report.treatment.conversionRate * 100).toFixed(2)}%`,
);
console.log(`Relative lift ${(overview.report.relativeLift * 100).toFixed(1)}%`);
console.log(`SRM p=${overview.report.sampleRatioPValue.toFixed(4)}`);
console.log(`Rollout decision: ${overview.gate.decision.toUpperCase()} to ${overview.gate.nextRolloutBps / 100}%`);
store.close();
