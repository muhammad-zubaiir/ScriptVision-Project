const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { createAgnesService } = require('../src/services/agnesService');
const { createCloudinaryService } = require('../src/services/cloudinaryService');
const { inspectImage } = require('../src/services/imageBytes');
const { png, id, asset } = require('./fixtures/image');
const generated = () => new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }));
const agnes = (fetchImpl, extra = {}) => createAgnesService({ apiKey: 'mock-key', fetchImpl, intervalMs: 0, sleep: async () => {}, ...extra });
const cloud = (fetchImpl, extra = {}) => createCloudinaryService({ cloudName: 'test-cloud', apiKey: 'mock-key', apiSecret: 'mock-secret', sleep: async () => {}, fetchImpl, ...extra });
function uploaded(overrides = {}) {
    const a = asset();
    return new Response(JSON.stringify({ secure_url: a.secureUrl, public_id: a.publicId, asset_id: a.assetId, version: a.version,
        width: a.width, height: a.height, bytes: a.bytes, format: a.format, ...overrides }));
}

test('Agnes uses the tested model/ratio/size format and preserves original bytes', async () => {
    for (const ratio of ['16:9', '1:1', '9:16']) {
        const result = await agnes(async (url, options) => {
            assert.equal(url, 'https://apihub.agnes-ai.com/v1/images/generations');
            assert.equal(options.headers.Authorization, 'Bearer mock-key');
            assert.equal(options.redirect, 'error');
            assert.deepEqual(JSON.parse(options.body), { model: 'agnes-image-2.5-flash', prompt: 'fictional prompt', size: '1K', ratio, extra_body: { response_format: 'b64_json' } });
            return generated();
        }).generate('fictional prompt', ratio);
        assert.deepEqual(result.data, png); assert.equal(result.width, 1); assert.equal(result.bytes, png.length);
    }
});

test('Cloudinary signs a deterministic ID and uploads exactly the original without transforms', async () => {
    const result = await cloud(async (url, options) => {
        assert.equal(url, 'https://api.cloudinary.com/v1_1/test-cloud/image/upload');
        assert.equal(options.body.get('overwrite'), 'true');
        assert.deepEqual(Buffer.from(await options.body.get('file').arrayBuffer()), png);
        assert.equal(options.body.get('transformation'), null);
        assert.equal(options.body.get('quality'), null);
        const expected = createHash('sha256').update(`overwrite=true&public_id=scriptvision/${id}&timestamp=1000mock-secret`).digest('hex');
        assert.equal(options.body.get('signature'), expected);
        return uploaded();
    }, { now: () => 1000000 }).upload(png, `scriptvision/${id}`);
    assert.deepEqual(result, asset());
});

test('Cloudinary retries same bytes/ID safely and rejects altered image dimensions/size', async () => {
    let calls = 0;
    await cloud(async (_url, options) => {
        calls++; assert.equal(options.body.get('public_id'), `scriptvision/${id}`);
        if (calls === 1) throw new Error('private network details');
        return uploaded();
    }).upload(png, `scriptvision/${id}`);
    assert.equal(calls, 2);
    for (const changes of [{ width: 100 }, { bytes: 999 }, { format: 'jpg' }, { secure_url: 'https://evil.test/image.png' }]) {
        await assert.rejects(cloud(async () => uploaded(changes)).upload(png, `scriptvision/${id}`), { code: 'IMAGE_UPLOAD' });
    }
});

test('Agnes rate limits are bounded and auth/ambiguous failures never regenerate automatically', async () => {
    let calls = 0; const waits = [];
    await agnes(async () => { calls++; return calls < 3 ? new Response('', { status: 429, headers: { 'retry-after': '2' } }) : generated(); },
        { sleep: async (ms) => waits.push(ms) }).generate('prompt', '16:9');
    assert.equal(calls, 3); assert.ok(waits.includes(2000));
    for (const status of [401, 403, 500, 503, 408]) {
        calls = 0;
        await assert.rejects(agnes(async () => { calls++; return new Response('private error body', { status }); }).generate('prompt', '1:1'),
            (error) => !error.message.includes('private') && ['IMAGE_AUTH', 'IMAGE_OUTCOME_UNKNOWN'].includes(error.code));
        assert.equal(calls, 1);
    }
    calls = 0;
    await assert.rejects(agnes(async () => { calls++; throw new Error('private URL'); }).generate('prompt', '1:1'), { code: 'IMAGE_OUTCOME_UNKNOWN' });
    assert.equal(calls, 1);
});

test('Agnes rejects invalid bytes, multiple outputs and untrusted URLs without downloading them', async () => {
    for (const data of [[{ b64_json: Buffer.from('<svg/>').toString('base64') }], [], [{}, {}], [{ url: 'https://127.0.0.1/private' }], [{ url: 'https://evil.test/image.png' }]]) {
        let calls = 0;
        await assert.rejects(agnes(async () => { calls++; return new Response(JSON.stringify({ data })); }).generate('prompt', '1:1'), { code: 'IMAGE_INVALID' });
        assert.equal(calls, 1);
    }
    assert.throws(() => inspectImage(Buffer.alloc(30_000_001)), { code: 'IMAGE_INVALID' });
});

test('allowed provider URL download sends no authorization and refuses redirects', async () => {
    let calls = 0;
    const result = await agnes(async (_url, options) => {
        if (++calls === 1) return new Response(JSON.stringify({ data: [{ url: 'https://apihub.agnes-ai.com/image.png' }] }));
        assert.equal(options.headers, undefined); assert.equal(options.redirect, 'error');
        return new Response(png);
    }).generate('prompt', '1:1');
    assert.deepEqual(result.data, png);
});

test('missing configuration and cancellation prevent billable provider work', async () => {
    assert.throws(() => createAgnesService({ apiKey: '' }), { code: 'IMAGE_CONFIGURATION' });
    assert.throws(() => createCloudinaryService({ cloudName: 'test', apiKey: '', apiSecret: '' }), { code: 'IMAGE_CONFIGURATION' });
    const controller = new AbortController(); controller.abort();
    await assert.rejects(agnes(async () => { assert.fail('must not fetch'); }).generate('prompt', '1:1', { signal: controller.signal }), { name: 'AbortError' });
});
