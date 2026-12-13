const mongoose = require("mongoose");
const Project = require("../models/Project");
const Scene = require("../models/Scene");
const Job = require("../models/Job");
const { decrypt } = require("../utils/crypto");
const { transact, problem } = require('../services/generationState');
const { MAX_SCENES } = require('../config/generationLimits');

function validId(id) { return mongoose.isValidObjectId(id); }

async function listProjects(req, res) {
    const projects = await Project.find({ owner: req.user._id }).sort({ updatedAt: -1 }).lean();
    const projectIds = projects.map((project) => project._id);
    const counts = await Scene.aggregate([{ $match: { owner: req.user._id } }, { $group: { _id: "$project", count: { $sum: 1 } } }]);
    const countMap = new Map(counts.map((row) => [row._id.toString(), row.count]));
    const coverScenes = projectIds.length
        ? await Scene.find({ owner: req.user._id, project: { $in: projectIds }, imageStatus: "done", image: { $type: "string", $ne: "" } })
            .select("project image order number")
            .sort({ order: 1, number: 1, createdAt: 1 })
            .lean()
        : [];
    const coverMap = new Map();
    for (const scene of coverScenes) {
        const projectId = scene.project.toString();
        if (!coverMap.has(projectId)) coverMap.set(projectId, scene.image);
    }
    for (const project of projects) {
        project.id = project._id;
        project.name = project.title;
        project.scenes = countMap.get(project._id.toString()) ?? project.sceneCount ?? 0;
        project.coverImage = coverMap.get(project._id.toString()) || null;
        project.style = ({ cinematic: "Cinematic", anime: "Anime", "3d": "3D Render" })[project.style] || project.style;
    }
    res.json({ projects });
}

async function createProject(req, res) {
    const { title, name, description, status, style, aspectRatio, thumbnailSeed, scenes } = req.body || {};
    const projectTitle = title ?? name;
    if (typeof projectTitle !== "string" || !projectTitle.trim()) return res.status(400).json({ message: "Project title is required." });
    if (description != null && typeof description !== "string") return res.status(400).json({ message: "Description must be text." });
    if (scenes != null && (!Number.isInteger(scenes) || scenes < 0 || scenes > MAX_SCENES)) throw problem(400, `Scene count must be 0–${MAX_SCENES}.`);
    const project = await Project.create({ owner: req.user._id, title: projectTitle.trim(), description, status, style, aspectRatio, thumbnailSeed, sceneCount: Number.isInteger(scenes) ? scenes : undefined });
    res.status(201).json({ project });
}

async function getProject(req, res) {
    if (!validId(req.params.projectId)) return res.status(400).json({ message: "Invalid project ID." });
    const project = await Project.findOne({ _id: req.params.projectId, owner: req.user._id });
    if (!project) return res.status(404).json({ message: "Project not found." });
    res.json({ project });
}

async function updateProject(req, res) {
    if (!validId(req.params.projectId)) return res.status(400).json({ message: "Invalid project ID." });
    const updates = {};
    if (Object.hasOwn(req.body, "title") || Object.hasOwn(req.body, "name")) updates.title = req.body.title ?? req.body.name;
    for (const field of ["description", "status", "style", "aspectRatio", "thumbnailSeed"]) if (Object.hasOwn(req.body, field)) updates[field] = req.body[field];
    if (Object.hasOwn(updates, "title") && (typeof updates.title !== "string" || !updates.title.trim())) {
        return res.status(400).json({ message: "Project title cannot be empty." });
    }
    if (typeof updates.title === "string") updates.title = updates.title.trim();
    const project = await transact(req.user._id, async (workspace, db) => {
        const current = await Project.findOne({ _id: req.params.projectId, owner: req.user._id }).select('+generation').session(db);
        if (!current) throw problem(404, 'Project not found.');
        if (current.resumable && ['status', 'style', 'aspectRatio'].some((key) => Object.hasOwn(updates, key))) throw problem(409, 'Change generation settings from the script editor.');
        Object.assign(current, updates);
        if (current.generation && updates.title) {
            current.generation.config.name = updates.title;
            current.markModified('generation');
            if (String(workspace.generation?.projectId) === current.id) {
                workspace.generation.config.name = updates.title;
                workspace.markModified('generation');
                await workspace.save({ session: db });
            }
        }
        await current.save({ session: db });
        const output = current.toObject(); delete output.generation;
        return output;
    });
    res.json({ project });
}

async function getProjectScript(req, res) {
    if (!validId(req.params.projectId)) return res.status(400).json({ message: "Invalid project ID." });
    const project = await Project.findOne({ _id: req.params.projectId, owner: req.user._id }).select("+scriptEncrypted");
    if (!project) return res.status(404).json({ message: "Project not found." });
    res.json({ script: decrypt(project.scriptEncrypted) });
}

async function deleteProject(req, res) {
    if (!validId(req.params.projectId)) return res.status(400).json({ message: "Invalid project ID." });
    await transact(req.user._id, async (workspace, db) => {
        const project = await Project.findOneAndDelete({ _id: req.params.projectId, owner: req.user._id }, { session: db });
        if (!project) throw problem(404, 'Project not found.');
        await Scene.deleteMany({ project: project._id, owner: req.user._id }, { session: db });
        await Job.deleteMany({ project: project._id, owner: req.user._id }, { session: db });
        if (String(workspace.draft?.projectId) === project.id) workspace.draft = null;
        if (String(workspace.generation?.projectId) === project.id) workspace.generation = null;
        await workspace.save({ session: db });
    });
    res.json({ message: "Project deleted." });
}

module.exports = { listProjects, createProject, getProject, getProjectScript, updateProject, deleteProject };
