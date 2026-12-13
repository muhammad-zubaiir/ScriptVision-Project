const fs = require('node:fs/promises');
const path = require('node:path');
const { ImageError } = require('./imageErrors');
const { inspectImage } = require('./imageBytes');
function createImageSpool(root = path.resolve(__dirname, '../../.cache/image-spool')) {
    function file(id) {
        if (!/^[a-f0-9-]{36}$/.test(id)) throw new ImageError('IMAGE_RECOVERY_REQUIRED');
        return path.join(root, `${id}.original`);
    }
    return {
        async save(id, bytes) {
            inspectImage(bytes);
            await fs.mkdir(root, { recursive: true, mode: 0o700 });
            await fs.writeFile(`${file(id)}.tmp`, bytes, { mode: 0o600 });
            await fs.rename(`${file(id)}.tmp`, file(id));
        },
        async read(id) {
            try { const bytes = await fs.readFile(file(id)); inspectImage(bytes); return bytes; }
            catch (error) { if (error.code === 'ENOENT') return null; throw new ImageError('IMAGE_RECOVERY_REQUIRED'); }
        },
        async remove(id) { await fs.rm(file(id), { force: true }); },
    };
}
module.exports = { createImageSpool };
