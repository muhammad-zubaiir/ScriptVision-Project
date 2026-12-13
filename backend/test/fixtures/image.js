const { inspectImage } = require('../../src/services/imageBytes');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6dXkAAAAASUVORK5CYII=', 'base64');
const id = '11111111-1111-4111-8111-111111111111';
function asset(operationId = id) {
    return { ...inspectImage(png), publicId: `scriptvision/${operationId}`, assetId: `asset-${operationId}`, version: 1,
        secureUrl: `https://res.cloudinary.com/test-cloud/image/upload/v1/scriptvision/${operationId}.png` };
}
module.exports = { png, id, asset };
