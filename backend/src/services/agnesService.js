const { setTimeout: delay } = require('node:timers/promises');
const { ImageError } = require('./imageErrors');
const { MAX_BYTES, inspectImage, readLimited } = require('./imageBytes');
const { boundedInteger, retryAfter } = require('./groqService');
const ENDPOINT = 'https://apihub.agnes-ai.com/v1/images/generations';
const MODEL = 'agnes-image-2.5-flash';

function createAgnesService({ apiKey = process.env.AGNES_API_KEY, size = process.env.AGNES_IMAGE_SIZE || '1K',
    timeoutMs = 210000, intervalMs = process.env.AGNES_MIN_INTERVAL_MS, fetchImpl = globalThis.fetch,
    downloadHosts = (process.env.AGNES_IMAGE_HOSTS || 'apihub.agnes-ai.com').split(',').map((s) => s.trim()),
    sleep = (ms, signal) => delay(ms, undefined, { signal }), now = Date.now,
} = {}) {
    const interval = boundedInteger(intervalMs, 7000, 0, 60000);
    if (!apiKey?.trim() || !['1K', '2K', '3K', '4K'].includes(size)) throw new ImageError('IMAGE_CONFIGURATION');
    let lastRequest = null;
    return {
        async generate(prompt, aspectRatio, { signal } = {}) {
            if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 25000 || !['16:9', '9:16', '1:1'].includes(aspectRatio)) throw new ImageError('IMAGE_PROMPT');
            for (let attempt = 0; attempt < 3; attempt++) {
                signal?.throwIfAborted();
                if (lastRequest !== null) await sleep(Math.max(0, interval - (now() - lastRequest)), signal);
                lastRequest = now();
                const workSignal = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
                let response;
                try {
                    response = await fetchImpl(ENDPOINT, { method: 'POST', redirect: 'error', signal: workSignal,
                        headers: { Authorization: `Bearer ${apiKey.trim()}`, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ model: MODEL, prompt, size, ratio: aspectRatio, extra_body: { response_format: 'b64_json' } }),
                    });
                } catch { signal?.throwIfAborted(); throw new ImageError('IMAGE_OUTCOME_UNKNOWN'); }
                if (!response.ok) {
                    const wait = retryAfter(response.headers.get('retry-after'));
                    await response.body?.cancel();
                    if (response.status === 429) {
                        if (attempt === 2 || wait > 60000) throw new ImageError('IMAGE_RATE_LIMIT');
                        await sleep(Math.max(wait, 1000 * 2 ** attempt), signal);
                        continue; // Explicitly rejected, unlike uncertain 5xx/network outcomes.
                    }
                    if ([401, 403].includes(response.status)) throw new ImageError('IMAGE_AUTH');
                    if (response.status >= 500 || response.status === 408) throw new ImageError('IMAGE_OUTCOME_UNKNOWN');
                    throw new ImageError('IMAGE_INVALID');
                }
                try {
                    const json = JSON.parse((await readLimited(response, Math.ceil(MAX_BYTES * 4 / 3) + 100000)).toString('utf8'));
                    if (!Array.isArray(json.data) || json.data.length !== 1) throw new ImageError('IMAGE_INVALID');
                    const item = json.data[0];
                    let bytes;
                    if (typeof item?.b64_json === 'string') {
                        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(item.b64_json) || item.b64_json.length % 4) throw new ImageError('IMAGE_INVALID');
                        bytes = Buffer.from(item.b64_json, 'base64');
                    } else {
                        const url = new URL(item?.url);
                        if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !downloadHosts.includes(url.hostname)) throw new ImageError('IMAGE_INVALID');
                        const download = await fetchImpl(url.href, { redirect: 'error', signal: workSignal });
                        if (!download.ok) { await download.body?.cancel(); throw new ImageError('IMAGE_INVALID'); }
                        bytes = await readLimited(download);
                    }
                    signal?.throwIfAborted();
                    return { data: bytes, ...inspectImage(bytes), model: MODEL, size };
                } catch (error) {
                    signal?.throwIfAborted();
                    if (error instanceof ImageError) throw error;
                    throw new ImageError('IMAGE_INVALID');
                }
            }
        },
    };
}
module.exports = { createAgnesService, MODEL };
