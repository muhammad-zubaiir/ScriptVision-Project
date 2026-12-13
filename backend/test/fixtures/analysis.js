const config = { name: 'Observatory', script: 'Maya wears a red coat and carries a silver lantern into an old observatory. She studies a star map by the brass telescope before leaving.', style: 'cinematic', aspectRatio: '16:9', sceneCount: 2 };
const plan = (count = 2) => ({
    masterStyle: 'Muted blue dusk, warm amber practical lights and stable film grain',
    characters: [{ name: 'Maya', appearance: 'Young adult, dark braided hair, red wool coat, silver lantern' }],
    locations: [{ name: 'Observatory', visualIdentity: 'Weathered stone dome, brass telescope, curved windows' }],
    scenes: Array.from({ length: count }, (_, index) => ({ sceneNumber: index + 1, description: index === 0 ? 'Maya, wearing a red wool coat, enters the stone Observatory carrying her silver lantern with quiet curiosity.' : 'Maya in her red wool coat studies the map beside the brass telescope inside the Observatory, curious in the blue dusk.' })),
});
const prompts = (scenes) => ({ prompts: scenes.map((scene) => ({ sceneNumber: scene.sceneNumber, imagePrompt: `At the Observatory, Maya with dark braided hair wears her red wool coat and holds a silver lantern. ${scene.description} Wide camera composition frames the brass telescope and curved windows, with blue dusk and warm amber light, conveying curiosity.` })) });
const response = (content, extras = {}) => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(content) }, ...extras }] }), { headers: { 'content-type': 'application/json' } });
module.exports = { config, plan, prompts, response };
