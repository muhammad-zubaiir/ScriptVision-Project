const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env.local'), quiet: true });
require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
try {
    const worker = require('./imageWorker').startImageWorker();
    for (const event of ['SIGINT', 'SIGTERM']) process.on(event, () => worker.stop());
    worker.done.catch(() => { console.error('Image worker stopped unexpectedly.'); process.exitCode = 1; });
} catch { console.error('Image worker configuration is incomplete. Check backend image provider settings.'); process.exitCode = 1; }
