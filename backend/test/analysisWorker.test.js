const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAnalysisWorker, createInternalClient } = require('../src/workers/analysisWorker');
const { WorkerError, workerFailureMessage } = require('../src/workers/analysisWorker');

test('brief API restart and lost completion response replay callbacks, never Groq analysis', async () => {
    let claims = 0, analysisCalls = 0, completionCalls = 0, heartbeats = 0;
    const waits = [], tokens = [];
    const client = createInternalClient({ baseUrl: 'http://127.0.0.1:5000/api', token: 'test', sleep: async (ms) => waits.push(ms),
        fetchImpl: async (url, options) => {
            if (options.method === 'GET') {
                claims++;
                return Response.json({ job: { id: 'job', type: 'script-analysis', claimToken: 'same-claim' }, payload: { config: {} } });
            }
            tokens.push(options.headers['x-claim-token']);
            if (url.endsWith('/heartbeat')) { if (++heartbeats <= 3) return new Response('', { status: 503 }); }
            if (url.endsWith('/complete')) {
                assert.deepEqual(JSON.parse(options.body), { scenes: ['mock-result'] });
                if (++completionCalls === 1) throw new TypeError('Lost completion response');
            }
            return Response.json({ job: { status: completionCalls ? 'completed' : 'processing' } });
        } });
    const worker = createAnalysisWorker({ client, analyze: async () => { analysisCalls++; return { scenes: ['mock-result'] }; } });
    assert.equal(await worker.runOnce(), 'completed');
    assert.equal(claims, 1); assert.equal(analysisCalls, 1); assert.equal(completionCalls, 2);
    assert.ok(tokens.every((token) => token === 'same-claim'));
    assert.deepEqual(waits, [500, 1000, 2000, 500]);
});

test('callback retry exhaustion is bounded, stale claims never retry, and 429 respects Retry-After', async () => {
    for (const [status, expected] of [[503, 6], [409, 1], [401, 1], [429, 6]]) {
        let calls = 0; const waits = [];
        const client = createInternalClient({ baseUrl: 'http://127.0.0.1:5000/api', token: 'test', sleep: async (ms) => waits.push(ms),
            fetchImpl: async () => { calls++; return new Response('', { status, headers: { 'Retry-After': '2' } }); } });
        await assert.rejects(client.update({ id: 'job', claimToken: 'claim' }, 'heartbeat', {}), { name: 'WorkerError', status });
        assert.equal(calls, expected);
        if (status === 429) assert.ok(waits.every((ms) => ms >= 2000));
    }
});

test('cancellation during a callback backoff prevents every further callback and provider call', async () => {
    let calls = 0, analysisCalls = 0; const controller = new AbortController();
    const client = createInternalClient({ baseUrl: 'http://127.0.0.1:5000/api', token: 'test', sleep: async () => controller.abort(),
        fetchImpl: async (_url, options) => {
            calls++;
            if (options.method === 'GET') return Response.json({ job: { id: 'job', type: 'script-analysis', claimToken: 'claim' }, payload: { config: {} } });
            return new Response('', { status: 503 });
        } });
    assert.equal(await createAnalysisWorker({ client, analyze: async () => analysisCalls++ }).runOnce(controller.signal), 'interrupted');
    assert.equal(calls, 2); assert.equal(analysisCalls, 0);
});

test('backend rejection of completed analysis has a worker-contract error, not Groq quota', async () => {
    const updates = [];
    const client = { claim: async () => ({ job: { id: 'job', type: 'script-analysis', claimToken: 'claim' }, payload: { config: {} } }),
        update: async (_job, action, body) => { updates.push({ action, body }); if (action === 'complete') throw new WorkerError(400); } };
    assert.equal(await createAnalysisWorker({ client, analyze: async () => ({}) }).runOnce(), 'failed');
    assert.deepEqual(updates.at(-1), { action: 'fail', body: { code: 'ANALYSIS_WORKER_REQUEST' } });
    assert.match(workerFailureMessage(new WorkerError(401)), /authentication/);
    assert.match(workerFailureMessage(new WorkerError(404)), /configuration\/version/);
    assert.match(workerFailureMessage(new WorkerError()), /backend availability/);
});

test('heartbeat stops before completion retries so a completed job cannot abort its own acknowledgement', async () => {
    let heartbeatCalls = 0, completing = false;
    let releaseAnalysis;
    const pulse = new Promise((resolve) => { releaseAnalysis = resolve; });
    const client = { claim: async () => ({ job: { id: 'job', type: 'script-analysis', claimToken: 'claim' }, payload: { config: {} } }),
        update: async (_job, action) => {
            if (action === 'heartbeat') {
                assert.equal(completing, false);
                if (++heartbeatCalls === 2) releaseAnalysis();
            }
            if (action === 'complete') {
                completing = true;
                await new Promise((resolve) => setTimeout(resolve, 10));
            }
        } };
    assert.equal(await createAnalysisWorker({ client, heartbeatMs: 1, analyze: async () => { await pulse; return {}; } }).runOnce(), 'completed');
    assert.equal(heartbeatCalls, 2);
});

test('worker deadline reports a safe failure and stops provider work', async () => {
    const updates = [];
    const client = { claim: async () => ({ job: { id: 'job', type: 'script-analysis', claimToken: 'test-claim' }, payload: { config: {} } }), update: async (_job, action, body) => { updates.push({ action, body }); } };
    const analyze = (_config, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    const keepAlive = setInterval(() => {}, 1000);
    try {
        assert.equal(await createAnalysisWorker({ client, analyze, jobTimeoutMs: 20 }).runOnce(), 'failed');
        assert.deepEqual(updates.at(-1), { action: 'fail', body: { code: 'GROQ_TIMEOUT' } });
    } finally { clearInterval(keepAlive); }
});

test('worker shutdown leaves claimed work for lease recovery instead of marking failure', async () => {
    const updates = [];
    const controller = new AbortController();
    const client = { claim: async () => ({ job: { id: 'job', type: 'script-analysis', claimToken: 'test-claim' }, payload: { config: {} } }), update: async (_job, action) => { updates.push(action); } };
    const analyze = async (_config, { signal }) => { controller.abort(); signal.throwIfAborted(); };
    assert.equal(await createAnalysisWorker({ client, analyze }).runOnce(controller.signal), 'interrupted');
    assert.deepEqual(updates, ['heartbeat']);
});

test('internal worker requires secure destination and never retries uncertain claims', async () => {
    assert.throws(() => createInternalClient({ baseUrl: 'http://example.test/api', token: 'test' }));
    assert.throws(() => createInternalClient({ baseUrl: 'https://user:pass@example.test/api', token: 'test' }));
    let calls = 0;
    const client = createInternalClient({ baseUrl: 'http://127.0.0.1:5000/api', token: 'test', fetchImpl: async () => { calls++; throw new Error('transport failure'); } });
    await assert.rejects(client.claim(), { name: 'WorkerError' });
    assert.equal(calls, 1);
});
