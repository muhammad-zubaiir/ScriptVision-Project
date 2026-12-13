const MESSAGES = Object.freeze({
    IMAGE_CONFIGURATION: 'Image generation is not configured. Ask the administrator to configure Agnes and Cloudinary on the server.',
    IMAGE_AUTH: 'The image provider or storage credentials were rejected. Ask the administrator to check them.',
    IMAGE_RATE_LIMIT: 'The image provider is rate limited. Saved images are retained; wait before retrying unfinished scenes.',
    IMAGE_OUTCOME_UNKNOWN: 'The image request outcome is uncertain. Automatic regeneration was stopped to avoid another charge. Check provider usage before retrying.',
    IMAGE_INVALID: 'The provider did not return a supported original image. Saved images are retained; retry the unfinished scene.',
    IMAGE_UPLOAD: 'The original image could not be stored. It is retained on this worker for upload recovery. Retry on the same worker.',
    IMAGE_RECOVERY_REQUIRED: 'This image operation cannot be safely resumed on this worker. Recover the original worker files or explicitly retry after checking provider usage.',
    IMAGE_PROMPT: 'The scene needs a valid image prompt. Review its description and prompt before retrying.',
    IMAGE_PROMPT_RATE_LIMIT: 'Groq rate-limited image-prompt preparation. Saved images are retained; wait for the provider limit to reset before retrying unfinished scenes.',
    IMAGE_CONTINUITY_LENGTH: 'The scene has too many fixed visual details for one prompt. Split the scene or shorten nonessential details. No identity attributes were discarded and no image request was sent.',
    IMAGE_PARTIAL: 'Some scenes could not finish. Successful images are saved; retry to process unfinished scenes only.',
    IMAGE_TIMEOUT: 'Image generation reached its time limit. Successful images are saved; retry unfinished scenes.',
});
class ImageError extends Error {
    constructor(code) {
        super(MESSAGES[code] || MESSAGES.IMAGE_INVALID);
        this.name = 'ImageError';
        this.code = Object.hasOwn(MESSAGES, code) ? code : 'IMAGE_INVALID';
    }
}
function requireImageConfig(env = process.env) {
    if (['AGNES_API_KEY', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'INTERNAL_JOB_TOKEN'].some((key) => !env[key]?.trim())) throw new ImageError('IMAGE_CONFIGURATION');
}
module.exports = { ImageError, MESSAGES, requireImageConfig };
