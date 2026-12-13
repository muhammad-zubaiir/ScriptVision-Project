const { createHash } = require('node:crypto');
const { imageSize } = require('image-size');
const { ImageError } = require('./imageErrors');
const MAX_BYTES = 30_000_000;
function inspectImage(bytes) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) throw new ImageError('IMAGE_INVALID');
    let info;
    try { info = imageSize(bytes); } catch { throw new ImageError('IMAGE_INVALID'); }
    if (!['png', 'jpg', 'webp'].includes(info.type) || !info.width || !info.height || info.width * info.height > 100_000_000) throw new ImageError('IMAGE_INVALID');
    return { format: info.type, width: info.width, height: info.height, bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex') };
}
async function readLimited(response, limit = MAX_BYTES) {
    if (Number(response.headers.get('content-length')) > limit) { await response.body?.cancel(); throw new ImageError('IMAGE_INVALID'); }
    const parts = []; let total = 0;
    if (!response.body) throw new ImageError('IMAGE_INVALID');
    for await (const part of response.body) {
        total += part.length;
        if (total > limit) throw new ImageError('IMAGE_INVALID');
        parts.push(Buffer.from(part));
    }
    return Buffer.concat(parts);
}
module.exports = { MAX_BYTES, inspectImage, readLimited };
