const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { ImageError } = require('./imageErrors');
const { inspectImage, readLimited } = require('./imageBytes');
const { retryAfter } = require('./groqService');

function createCloudinaryService({ cloudName = process.env.CLOUDINARY_CLOUD_NAME, apiKey = process.env.CLOUDINARY_API_KEY,
    apiSecret = process.env.CLOUDINARY_API_SECRET, fetchImpl = globalThis.fetch,
    sleep = (ms, signal) => delay(ms, undefined, { signal }), now = Date.now,
} = {}) {
    if (!/^[a-zA-Z0-9_-]+$/.test(cloudName || '') || !apiKey?.trim() || !apiSecret?.trim()) throw new ImageError('IMAGE_CONFIGURATION');
    return { async upload(bytes, publicId, { signal } = {}) {
        if (!/^scriptvision\/[a-f0-9-]{36}$/.test(publicId)) throw new ImageError('IMAGE_UPLOAD');
        const info = inspectImage(bytes);
        for (let attempt = 0; attempt < 3; attempt++) {
            signal?.throwIfAborted();
            // The operation ID is unique to this scene attempt. Replaying the
            // same original bytes to that ID recovers a lost upload response.
            const params = { overwrite: 'true', public_id: publicId, timestamp: String(Math.floor(now() / 1000)) };
            const signature = createHash('sha256').update(Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join('&') + apiSecret).digest('hex');
            const form = new FormData();
            for (const [key, value] of Object.entries(params)) form.append(key, value);
            form.append('api_key', apiKey); form.append('signature', signature);
            form.append('file', new Blob([bytes], { type: `image/${info.format === 'jpg' ? 'jpeg' : info.format}` }), `original.${info.format}`);
            try {
                const result = await fetchImpl(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
                    method: 'POST', body: form, redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(120000), ...(signal ? [signal] : [])]),
                });
                if (!result.ok) {
                    const wait = retryAfter(result.headers.get('retry-after'));
                    await result.body?.cancel();
                    if ([401, 403].includes(result.status)) throw new ImageError('IMAGE_AUTH');
                    if ((result.status === 429 || result.status >= 500) && attempt < 2 && wait <= 60000) {
                        await sleep(Math.max(wait, 1000 * 2 ** attempt), signal); continue;
                    }
                    throw new ImageError('IMAGE_UPLOAD');
                }
                const value = JSON.parse((await readLimited(result, 100000)).toString('utf8'));
                const url = new URL(value.secure_url);
                // No transformations or compression, either on upload or delivery.
                if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.username || url.password
                    || url.pathname !== `/${cloudName}/image/upload/v${value.version}/${publicId}.${info.format}` || url.search || url.hash
                    || value.public_id !== publicId || !value.asset_id || !Number.isInteger(value.version)
                    || value.width !== info.width || value.height !== info.height || value.bytes !== info.bytes
                    || value.format !== info.format) throw new ImageError('IMAGE_UPLOAD');
                return { secureUrl: url.href, publicId, assetId: value.asset_id, version: value.version, ...info };
            } catch (error) {
                signal?.throwIfAborted();
                if (error instanceof ImageError) throw error;
                if (attempt === 2) throw new ImageError('IMAGE_UPLOAD');
                await sleep(1000 * 2 ** attempt, signal); // same original bytes and operation ID
            }
        }
    } };
}
module.exports = { createCloudinaryService };
