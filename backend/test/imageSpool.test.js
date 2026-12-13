const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createImageSpool } = require('../src/services/imageSpool');
const { png, id } = require('./fixtures/image');

test('original image bytes survive a new spool instance and are removed after commit', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'scriptvision-image-spool-'));
    try {
        const first = createImageSpool(root);
        await first.save(id, png);
        assert.deepEqual(await createImageSpool(root).read(id), png);
        await first.remove(id);
        assert.equal(await createImageSpool(root).read(id), null);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('spool rejects invalid operation IDs and unsupported originals', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'scriptvision-image-spool-'));
    try {
        const spool = createImageSpool(root);
        await assert.rejects(spool.save('../outside', png), { code: 'IMAGE_RECOVERY_REQUIRED' });
        await assert.rejects(spool.save(id, Buffer.from('<svg/>')), { code: 'IMAGE_INVALID' });
    } finally { await fs.rm(root, { recursive: true, force: true }); }
});
