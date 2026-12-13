const mongoose = require("mongoose");
const Project = require("../models/Project");
const Scene = require("../models/Scene");
const Job = require("../models/Job");
const { transact, problem, scenePatch, applyScenePatch } = require('../services/generationState');
const { MAX_SCENES } = require('../config/generationLimits');
const { sceneData } = require('../services/sceneData');

function validId(id) { return mongoose.isValidObjectId(id); }

async function listScenes(req, res) {
    if (!validId(req.params.projectId)) return res.status(400).json({ message: "Invalid project ID." });
    const project = await Project.exists({ _id: req.params.projectId, owner: req.user._id });
    if (!project) return res.status(404).json({ message: "Project not found." });
    const scenes = await Scene.find({ project: req.params.projectId, owner: req.user._id }).sort({ order: 1, createdAt: 1 });
    res.json({ scenes: scenes.map(sceneData) });
}

async function getStoryboard(req, res) {
    if (!validId(req.params.projectId)) return res.status(400).json({ message: "Invalid project ID." });
    const project = await Project.findOne({ _id: req.params.projectId, owner: req.user._id });
    if (!project) return res.status(404).json({ message: "Project not found." });
    const scenes = await Scene.find({ project: project._id, owner: req.user._id }).sort({ order: 1, createdAt: 1 });
    res.json({ projectId: project.id, source: "database", resumable: project.resumable, status: project.status, config: { name: project.title, style: project.style, aspectRatio: project.aspectRatio, sceneCount: scenes.length }, scenes: scenes.map(sceneData) });
}

async function createScene(req, res) {
    if (!validId(req.params.projectId)) throw problem(400, 'Invalid project ID.');
    const patch = scenePatch(req.body);
    if (!patch.description && !patch.prompt && !patch.title) throw problem(400, 'A scene description or image prompt is required.');
    const scene = await transact(req.user._id, async (_workspace, db) => {
        const project = await Project.findOne({ _id: req.params.projectId, owner: req.user._id }).session(db);
        if (!project) throw problem(404, 'Project not found.');
        if (project.resumable) throw problem(409, 'Complete the current generation workflow before adding scenes.');
        const count = await Scene.countDocuments({ project: project.id, owner: req.user._id }).session(db);
        if (count >= MAX_SCENES) throw problem(409, `A project can contain up to ${MAX_SCENES} scenes.`);
        const [created] = await Scene.create([{ ...patch, title: patch.title || `Scene ${count + 1}`, project: project.id, owner: req.user._id, number: count + 1, order: count, promptDirty: !patch.prompt }], { session: db });
        project.sceneCount = count + 1; await project.save({ session: db });
        return created;
    });
    res.status(201).json({ scene: sceneData(scene) });
}

async function getScene(req, res) {
    if (!validId(req.params.sceneId)) return res.status(400).json({ message: "Invalid scene ID." });
    const scene = await Scene.findOne({ _id: req.params.sceneId, owner: req.user._id });
    if (!scene) return res.status(404).json({ message: "Scene not found." });
    res.json({ scene: sceneData(scene) });
}

async function updateScene(req, res) {
    if (!validId(req.params.sceneId)) throw problem(400, 'Invalid scene ID.');
    const patch = scenePatch(req.body);
    const scene = await transact(req.user._id, async (_workspace, db) => {
        const current = await Scene.findOne({ _id: req.params.sceneId, owner: req.user._id }).session(db);
        if (!current) throw problem(404, 'Scene not found.');
        if (await Job.exists({ owner: req.user._id, 'payload.sceneId': current.id, type: 'image-regeneration', status: { $in: ['queued', 'processing'] } }).session(db)) throw problem(409, 'Wait for regeneration or cancel its job before editing.');
        applyScenePatch(current, patch);
        await current.save({ session: db });
        await Project.updateOne({ _id: current.project, owner: req.user._id }, { $set: { updatedAt: new Date() } }, { session: db });
        return current;
    });
    res.json({ scene: sceneData(scene) });
}

async function deleteScene(req, res) {
    if (!validId(req.params.sceneId)) throw problem(400, 'Invalid scene ID.');
    await transact(req.user._id, async (_workspace, db) => {
        const scene = await Scene.findOneAndDelete({ _id: req.params.sceneId, owner: req.user._id }, { session: db });
        if (!scene) throw problem(404, 'Scene not found.');
        await Job.updateMany({ owner: req.user._id, type: 'image-regeneration', 'payload.sceneId': scene.id, status: { $in: ['queued', 'processing'] } }, { $set: { status: 'cancelled', error: 'Scene deleted.', completedAt: new Date(), leaseExpiresAt: null } }, { session: db });
        const remaining = await Scene.find({ project: scene.project, owner: req.user._id }).sort({ order: 1, createdAt: 1 }).session(db);
        for (const [index, item] of remaining.entries()) await Scene.updateOne({ _id: item.id }, { $set: { order: index, number: index + 1 } }, { session: db });
        await Project.updateOne({ _id: scene.project, owner: req.user._id }, { $set: { sceneCount: remaining.length, updatedAt: new Date() } }, { session: db });
    });
    res.json({ message: 'Scene deleted.' });
}

module.exports = { listScenes, getStoryboard, createScene, getScene, updateScene, deleteScene };
