import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildApp } from './app.js';
import { CohortlineStore } from './store.js';

mkdirSync(resolve('.data'), { recursive: true });
const store = new CohortlineStore(resolve('.data/cohortline.db'));
store.seedDemo();
const app = await buildApp(store);
const host = process.env.HOST ?? '127.0.0.1';
const port = Number.parseInt(process.env.PORT ?? '3006', 10);

app.addHook('onClose', async () => store.close());
await app.listen({ host, port });
