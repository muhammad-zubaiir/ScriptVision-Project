const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env.local'), quiet: true });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
const { startAnalysisWorker, workerOptions } = require('./analysisWorker');

try {
    const worker = startAnalysisWorker(workerOptions());
    console.log('Groq analysis worker started. It only claims script-analysis jobs.');
    for (const event of ['SIGINT', 'SIGTERM']) process.once(event, async () => { worker.stop(); await worker.done; process.exit(0); });
} catch {
    console.error('Cannot start analysis worker. Check GROQ_API_KEY, GROQ_MODEL, GROQ_TIMEOUT_MS, INTERNAL_API_BASE_URL and INTERNAL_JOB_TOKEN.');
    process.exitCode = 1;
}
