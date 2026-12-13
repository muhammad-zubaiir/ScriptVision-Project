// Explicit opt-in: one fictional image, one signed upload, no database.
const path = require('node:path');
const { randomUUID } = require('node:crypto');
async function main() {
    if (!process.argv.includes('--live')) {
        console.log('No provider requests made. Obtain approval before running with --live.');
        return;
    }
    require('dotenv').config({ path: path.resolve(__dirname, '../.env.local'), quiet: true });
    require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
    const { createAgnesService } = require('../src/services/agnesService');
    const { createCloudinaryService } = require('../src/services/cloudinaryService');
    // Explicit smoke budget: no provider retries, including rate-limit retries.
    let generationRequests = 0; let uploadRequests = 0;
    const nativeFetch = globalThis.fetch;
    const generateFetch = (url, options) => {
        if (options?.method !== 'POST' || ++generationRequests > 1) throw new Error('SMOKE_LIMIT');
        return nativeFetch(url, options);
    };
    const uploadFetch = (url, options) => {
        if (++uploadRequests > 1) throw new Error('SMOKE_LIMIT');
        return nativeFetch(url, options);
    };
    const image = await createAgnesService({ fetchImpl: generateFetch }).generate(
        'Cinematic storyboard: a silver lantern rests beside a brass telescope in a quiet stone observatory at dusk. Wide composition, blue window light and warm amber lantern light. Single frame, no captions or watermarks.',
        '16:9', { signal: AbortSignal.timeout(240000) });
    const asset = await createCloudinaryService({ fetchImpl: uploadFetch }).upload(image.data, `scriptvision/${randomUUID()}`, { signal: AbortSignal.timeout(150000) });
    console.log(JSON.stringify({ success: true, generationRequests, uploadRequests, width: asset.width, height: asset.height, bytes: asset.bytes,
        originalBytesPreserved: asset.sha256 === image.sha256, databaseUsed: false, image: asset.secureUrl }));
}
main().catch((error) => {
    const { MESSAGES } = require('../src/services/imageErrors');
    console.error(Object.hasOwn(MESSAGES, error.code || '') ? error.code : 'IMAGE_SMOKE_FAILED');
    process.exitCode = 1;
});
