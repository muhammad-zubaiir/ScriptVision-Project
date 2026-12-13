const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const Workspace = require('../models/Workspace');
const Project = require('../models/Project');
const Job = require('../models/Job');
const { decrypt } = require('../utils/crypto');
const { MAX_SCENES, MAX_SCRIPT_CHARS, MIN_SCRIPT_CHARS } = require('../config/generationLimits');
const { sceneData } = require('./sceneData');
const { analysisFailure } = require('./analysisErrors');

function problem(status, message) { return Object.assign(new Error(message), { status }); }
function checkId(id) { if (!mongoose.isValidObjectId(id)) throw problem(400, 'Invalid resource ID.'); }
const active = (job) => job && ['queued', 'processing'].includes(job.status);
const jobKey = (type) => type === 'script-analysis' ? 'analysisJobId' : 'imageJobId';
const publicJob = (job) => job ? ({ id: String(job._id), type: job.type, status: job.status, progress: job.progress, error: job.error, errorCode: job.errorCode || '',
    ...(job.type === 'script-analysis' && job.status === 'failed' ? analysisFailure(job.errorCode) : {}),
    attempts: job.attempts || 0, createdAt: job.createdAt, updatedAt: job.updatedAt }) : null;

// Every lifecycle mutation first writes the same owner document. MongoDB retries
// conflicting transactions; a callback and cancellation cannot both win.
async function transact(owner, action) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
            return await mongoose.connection.transaction(async (db) => {
                const workspace = await Workspace.findOneAndUpdate({ owner }, { $inc: { revision: 1 }, $setOnInsert: { owner } }, { upsert: true, session: db, returnDocument: 'after', setDefaultsOnInsert: true });
                if (!await require('../models/User').exists({ _id: owner }).session(db)) throw problem(401, 'Account no longer exists.');
                return action(workspace, db);
            });
        } catch (error) {
            if (error.code !== 11000 || attempt === 2) throw error;
        }
    }
}

async function persist(workspace, generation, db) {
    if (generation) {
        if (!generation.id) generation.id = randomUUID();
        if (!generation.projectId) {
            const [project] = await Project.create([{ owner: workspace.owner, title: generation.config.name, style: generation.config.style, aspectRatio: generation.config.aspectRatio, scriptEncrypted: generation.config.scriptEncrypted }], { session: db });
            generation.projectId = project.id;
        }
        const result = await Project.updateOne({ _id: generation.projectId, owner: workspace.owner }, { $set: {
            generation, resumable: generation.status !== 'complete', title: generation.config.name, style: generation.config.style,
            aspectRatio: generation.config.aspectRatio, scriptEncrypted: generation.config.scriptEncrypted,
            status: generation.status === 'complete' ? 'completed' : generation.scenes?.length ? 'in_progress' : 'draft',
            sceneCount: generation.scenes?.length || 0,
        } }, { session: db });
        if (!result.matchedCount) throw problem(409, 'The project no longer exists.');
    }
    workspace.generation = generation;
    workspace.markModified('generation');
    await workspace.save({ session: db });
    return generation;
}

async function publicSession(generation, owner) {
    if (!generation) return null;
    const { scriptEncrypted, ...config } = generation.config;
    const result = { ...generation, scenes: (generation.scenes || []).map(sceneData), config: { ...config, script: decrypt(scriptEncrypted || '') } };
    for (const [key, id] of [['analysisJob', generation.analysisJobId], ['imageJob', generation.imageJobId]]) {
        result[key] = id ? publicJob(await Job.findOne({ _id: id, owner }).lean()) : null;
    }
    delete result.analysisJobId; delete result.imageJobId; delete result.owner;
    return result;
}

function validateConfig(input) {
    if (!input || typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 120) throw problem(400, 'Project name is required and must be at most 120 characters.');
    if (typeof input.script !== 'string' || input.script.trim().length < MIN_SCRIPT_CHARS || input.script.length > MAX_SCRIPT_CHARS) throw problem(400, `Script must contain ${MIN_SCRIPT_CHARS}–${MAX_SCRIPT_CHARS} characters.`);
    if (!['cinematic', 'anime', '3d'].includes(input.style || 'cinematic') || !['16:9', '1:1', '9:16'].includes(input.aspectRatio || '16:9')) throw problem(400, 'Unsupported style or aspect ratio.');
    const count = input.sceneCount ?? 'auto';
    if (count !== 'auto' && (!['number', 'string'].includes(typeof count) || !Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > MAX_SCENES)) throw problem(400, `Scene count must be auto or 1–${MAX_SCENES}.`);
}

function scenePatch(body = {}) {
    // Keep the established API/storage names while accepting Groq-style aliases.
    body = { ...body };
    for (const [alias, key] of [['sceneNumber', 'number'], ['imagePrompt', 'prompt']]) {
        if (!Object.hasOwn(body, alias)) continue;
        if (Object.hasOwn(body, key) && body[key] !== body[alias]) throw problem(400, `Conflicting ${key} fields.`);
        body[key] = body[alias];
    }
    const patch = {};
    for (const [key, max] of Object.entries({ title: 120, description: 2000, content: 2000, prompt: 2000 })) {
        if (!Object.hasOwn(body, key)) continue;
        if (typeof body[key] !== 'string' || body[key].length > max || (['title', 'description', 'content'].includes(key) && !body[key].trim())) throw problem(400, `Invalid ${key} (maximum ${max} characters).`);
        patch[key] = body[key].trim();
    }
    for (const key of ['order', 'number']) if (Object.hasOwn(body, key)) {
        if (!Number.isInteger(body[key]) || body[key] < (key === 'order' ? 0 : 1) || body[key] > (key === 'order' ? MAX_SCENES - 1 : MAX_SCENES)) throw problem(400, `Invalid ${key}.`);
        patch[key] = body[key];
    }
    if (patch.description) patch.content = patch.description;
    else if (patch.content) patch.description = patch.content;
    return patch;
}

function applyScenePatch(scene, patch) {
    const visualChanged = Object.hasOwn(patch, 'description') && (scene.description || scene.content || '') !== patch.description;
    const promptChanged = Object.hasOwn(patch, 'prompt') && scene.prompt !== patch.prompt;
    Object.assign(scene, patch);
    if (visualChanged || promptChanged || (Object.hasOwn(patch, 'prompt') && scene.promptDirty)) {
        scene.revision = (scene.revision || 0) + 1;
        if (!Object.hasOwn(patch, 'prompt')) scene.prompt = '';
        scene.promptDirty = !scene.prompt;
        if (visualChanged || promptChanged) scene.imageStale = Boolean(scene.image);
    }
    return scene;
}

function normalizeScenes(input, requestedCount) {
    if (!Array.isArray(input) || input.length < 1 || input.length > MAX_SCENES) throw problem(400, `Analysis must return 1–${MAX_SCENES} scenes.`);
    if (requestedCount !== 'auto' && requestedCount != null && input.length !== Number(requestedCount)) throw problem(400, 'Analysis scene count does not match the requested count.');
    const ids = new Set();
    return input.map((s, i) => {
        if (!s || typeof s.description !== 'string' || !s.description.trim()) throw problem(400, 'Each scene needs a nonempty description.');
        if ((s.number != null && s.number !== i + 1) || (s.sceneNumber != null && s.sceneNumber !== i + 1) || (s.order != null && s.order !== i)) throw problem(400, 'Scene numbering and order must be consecutive.');
        const patch = scenePatch(s);
        const id = s.id ?? `scene-${i + 1}`;
        if (typeof id !== 'string' || !id.trim() || id.length > 100 || ids.has(id)) throw problem(400, 'Scene IDs must be unique nonempty strings.');
        ids.add(id);
        return { ...patch, id, title: patch.title || `Scene ${i + 1}`, number: i + 1, order: i, prompt: patch.prompt || '', promptDirty: !patch.prompt, revision: 0, image: null, imageStatus: 'pending', imageVersion: 0, imageStale: false };
    });
}

function safeHttpsUrl(value) {
    if (typeof value !== 'string' || value.length > 2000) return false;
    try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; }
}

async function cancelSessionJobs(workspace, db) {
    const g = workspace.generation;
    if (!g || g.status === 'complete') return;
    await Job.updateMany({ owner: workspace.owner, _id: { $in: [g.analysisJobId, g.imageJobId].filter(Boolean) }, status: { $in: ['queued', 'processing'] } }, { $set: { status: 'cancelled', error: 'Cancelled by user.', completedAt: new Date(), leaseExpiresAt: null } }, { session: db });
    if (g.status === 'analyzing') g.status = g.analysisRecovery ? 'analysis-partial' : 'draft';
    if (g.status === 'generating') g.status = 'analyzed';
    g.scenes = (g.scenes || []).map((s) => ({ ...s, imageStatus: s.image && !s.imageStale ? 'done' : 'pending' }));
    await persist(workspace, g, db);
}

module.exports = { problem, checkId, active, jobKey, publicJob, transact, persist, publicSession, validateConfig, scenePatch, applyScenePatch, normalizeScenes, safeHttpsUrl, cancelSessionJobs };
