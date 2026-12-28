import { workerData } from 'node:worker_threads';
import { tsImport } from 'tsx/esm/api';
const { runReportBatch }=await tsImport('../server/historicalRunner.ts',import.meta.url);
await runReportBatch(workerData.directory);
