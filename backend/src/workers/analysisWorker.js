const { setTimeout: delay } = require('node:timers/promises');
const { createStoryboardAnalyzer } = require('../services/storyboardAnalysis');
const { boundedInteger, retryAfter } = require('../services/groqService');

class WorkerError extends Error {
    constructor(status = 0, retryAfterMs = 0) { super('Internal analysis worker request failed.'); this.name = 'WorkerError'; this.status = status; this.retryAfterMs = retryAfterMs; }
}

function createInternalClient({ baseUrl, token, fetchImpl = globalThis.fetch, timeoutMs = 10000, jobType = 'script-analysis',
    sleep = (ms, signal) => delay(ms, undefined, { signal }) } = {}) {
    if (!['script-analysis', 'image-generation', 'image-regeneration'].includes(jobType)) throw new WorkerError(400);
    const url = new URL(baseUrl);
    if (url.username || url.password || url.search || url.hash || !token || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('Configure a worker API URL using HTTPS or loopback HTTP and a server-side worker token.');
    const base = url.href.replace(/\/$/, '');
    async function request(path, { method = 'POST', body, claimToken, signal } = {}) {
        // Replay callbacks with the same claim token, never the Groq analysis.
        // Six bounded callback attempts bridge brief API restarts within the lease.
        const attempts = method === 'GET' ? 1 : jobType === 'script-analysis' ? 6 : 3;
        for (let attempt = 0; attempt < attempts; attempt++) {
            signal?.throwIfAborted();
            try {
                const deadline = AbortSignal.timeout(timeoutMs);
                const response = await fetchImpl(`${base}/internal/jobs${path}`, { method, redirect: 'error',
                    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
                    headers: { 'x-worker-token': token, 'x-worker-id': `scriptvision-${jobType}`, ...(claimToken ? { 'x-claim-token': claimToken } : {}), 'Content-Type': 'application/json' },
                    body: body === undefined ? undefined : JSON.stringify(body),
                });
                if (response.status === 204) return null;
                if (!response.ok) {
                    const wait = retryAfter(response.headers.get('retry-after'));
                    await response.body?.cancel(); throw new WorkerError(response.status, wait);
                }
                return await response.json();
            } catch (error) {
                signal?.throwIfAborted();
                const failure = error instanceof WorkerError ? error : new WorkerError();
                if (attempt === attempts - 1 || failure.retryAfterMs > 30000
                    || (failure.status && failure.status < 500 && ![408, 429].includes(failure.status))) throw failure;
                await sleep(Math.max(failure.retryAfterMs, 500 * 2 ** attempt), signal);
            }
        }
    }
    return {
        claim: (signal) => request(`/next?type=${jobType}`, { method: 'GET', signal }),
        update: (job, action, body, signal) => request(`/${encodeURIComponent(job.id)}/${action}`, { method: action === 'progress' ? 'PATCH' : 'POST', body, claimToken: job.claimToken, signal }),
    };
}

function createAnalysisWorker({ client, analyze = createStoryboardAnalyzer(), heartbeatMs = 10000, jobTimeoutMs = 25 * 60 * 1000 } = {}) {
    async function runOnce(signal) {
        const claimed = await client.claim(signal);
        if (!claimed) return 'idle';
        const { job, payload } = claimed;
        if (job.type !== 'script-analysis' || !job.claimToken) throw new WorkerError(409);
        const controller = new AbortController();
        const deadline = AbortSignal.timeout(jobTimeoutMs);
        const workSignal = AbortSignal.any([controller.signal, deadline, ...(signal ? [signal] : [])]);
        const heartbeatStop = new AbortController();
        const heartbeatSignal = AbortSignal.any([workSignal, heartbeatStop.signal]);
        let heartbeat;
        try {
            // Confirm ownership immediately before spending provider tokens.
            await client.update(job, 'heartbeat', {}, workSignal);
            heartbeat = (async () => {
                try {
                    while (!heartbeatSignal.aborted) {
                        await delay(heartbeatMs, undefined, { signal: heartbeatSignal });
                        await client.update(job, 'heartbeat', {}, heartbeatSignal);
                    }
                } catch (error) { if (!heartbeatSignal.aborted) controller.abort(error); }
            })();
            let latestProgress = 1;
            const result = await analyze(payload.config, { signal: workSignal, resume: payload.resume, onCheckpoint: async (analysisCheckpoint) => {
                workSignal.throwIfAborted();
                await client.update(job, 'progress', { progress: latestProgress, analysisCheckpoint }, workSignal);
            }, onProgress: async (progress) => {
                workSignal.throwIfAborted();
                latestProgress = Math.max(1, Math.min(99, progress));
                await client.update(job, 'progress', { progress }, workSignal);
            } });
            // A heartbeat racing a successful completion can receive 409 and
            // abort an otherwise safe replay of a lost completion response.
            heartbeatStop.abort();
            await heartbeat;
            workSignal.throwIfAborted();
            await client.update(job, 'complete', result, workSignal);
            return 'completed';
        } catch (error) {
            // Shutdown or uncertain/lost lease: let the existing recovery policy
            // handle it. A cancelled/stale claim must never overwrite newer work.
            if (signal?.aborted || controller.signal.aborted || (error instanceof WorkerError && error.status !== 400 && error.status !== 422)) return 'interrupted';
            const sourceFailure = error.code === 'GROQ_INVALID_OUTPUT'
                && ['continuity_profiles', 'continuity_frames'].includes(error.diagnostic?.stage)
                && ['source_quote', 'value_quote', 'source_reference'].includes(error.diagnostic?.rule);
            const code = deadline.aborted ? 'GROQ_TIMEOUT' : error instanceof WorkerError ? 'ANALYSIS_WORKER_REQUEST'
                : sourceFailure ? 'GROQ_CONTINUITY_SOURCE' : error.code || 'GROQ_UNAVAILABLE';
            try { await client.update(job, 'fail', { code, ...(error.retryAfterMs > 0 ? { retryAfterMs: error.retryAfterMs } : {}) }, signal); } catch { return 'interrupted'; }
            return 'failed';
        } finally {
            controller.abort();
            await heartbeat;
        }
    }
    return { runOnce };
}

function workerFailureMessage(error) {
    if ([401, 403].includes(error?.status)) return 'Analysis worker authentication failed. Check INTERNAL_JOB_TOKEN on the backend and worker.';
    if ([400, 404, 422].includes(error?.status)) return 'Analysis worker API configuration/version mismatch. Check INTERNAL_API_BASE_URL and restart matching backend/worker versions.';
    if (error?.status === 429) return 'The internal job API rate-limited the analysis worker; it will retry. This is not a Groq quota error.';
    return 'Analysis worker temporarily cannot reach the job API. Check backend availability and INTERNAL_API_BASE_URL; polling will retry without submitting a new analysis.';
}

function startAnalysisWorker({ baseUrl, token, pollMs = 5000, onError = (error) => console.error(workerFailureMessage(error)), ...options }) {
    const client = createInternalClient({ baseUrl, token });
    const worker = createAnalysisWorker({ client, ...options });
    const controller = new AbortController();
    const done = (async () => {
        while (!controller.signal.aborted) {
            try { await worker.runOnce(controller.signal); } catch (error) { if (!controller.signal.aborted) onError(error); }
            try { await delay(pollMs, undefined, { signal: controller.signal }); } catch { break; }
        }
    })();
    return { stop: () => controller.abort(), done };
}

function workerOptions(env = process.env) {
    return { baseUrl: env.INTERNAL_API_BASE_URL || `http://127.0.0.1:${env.PORT || 5000}/api`, token: env.INTERNAL_JOB_TOKEN,
        pollMs: boundedInteger(env.GROQ_WORKER_POLL_MS, 5000, 1000, 60000) };
}

module.exports = { createInternalClient, createAnalysisWorker, startAnalysisWorker, workerOptions, workerFailureMessage, WorkerError };
