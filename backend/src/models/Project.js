const mongoose = require("mongoose");

const projectSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    generation: { type: mongoose.Schema.Types.Mixed, select: false, default: null },
    resumable: { type: Boolean, default: false },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    status: { type: String, enum: ["draft", "in_progress", "completed"], default: "draft" },
    style: { type: String, enum: ["cinematic", "anime", "3d", "Cinematic", "Anime", "3D Render"], default: "cinematic" },
    aspectRatio: { type: String, enum: ["16:9", "1:1", "9:16"], default: "16:9" },
    thumbnailSeed: { type: String, maxlength: 180, default: "" },
    sceneCount: { type: Number, min: 0, max: require('../config/generationLimits').MAX_SCENES, default: 0 },
    scriptEncrypted: { type: String, select: false, default: "" }
}, { timestamps: true });

module.exports = mongoose.model("Project", projectSchema);
