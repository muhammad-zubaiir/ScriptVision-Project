const mongoose = require("mongoose");

const sceneSchema = new mongoose.Schema({
    project: { type: mongoose.Schema.Types.ObjectId, ref: "Project", required: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    content: { type: String, trim: true, maxlength: 10000, default: "" },
    order: { type: Number, min: 0, max: require('../config/generationLimits').MAX_SCENES - 1, default: 0 },
    number: { type: Number, min: 1, max: require('../config/generationLimits').MAX_SCENES, default: 1 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    prompt: { type: String, trim: true, maxlength: 2000, default: "" },
    image: { type: String, maxlength: 2000, default: null },
    imageSeed: { type: String, maxlength: 180, default: "" },
    imageStatus: { type: String, enum: ["pending", "generating", "done", "error"], default: "pending" },
    imageVersion: { type: Number, min: 0, default: 0 },
    imageAsset: { type: mongoose.Schema.Types.Mixed, default: null },
    imageHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
    revision: { type: Number, default: 0 },
    promptDirty: { type: Boolean, default: true },
    imageStale: { type: Boolean, default: false }
}, { timestamps: true });

sceneSchema.index({ project: 1, order: 1 });
module.exports = mongoose.model("Scene", sceneSchema);
