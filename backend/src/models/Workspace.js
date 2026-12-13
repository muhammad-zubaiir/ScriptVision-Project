const mongoose = require("mongoose");

const workspaceSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    revision: { type: Number, default: 0 },
    draft: { type: mongoose.Schema.Types.Mixed, default: null },
    generation: { type: mongoose.Schema.Types.Mixed, default: null },
    settings: {
        defaultStyle: { type: String, enum: ["cinematic", "anime", "3d"], default: "cinematic" },
        defaultAspectRatio: { type: String, enum: ["16:9", "1:1", "9:16"], default: "16:9" },
        autoSave: { type: Boolean, default: true },
        notifications: { type: Boolean, default: false }
    }
}, { timestamps: true, minimize: false });

module.exports = mongoose.model("Workspace", workspaceSchema);
