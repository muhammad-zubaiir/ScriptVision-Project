const mongoose = require("mongoose");

const jobSchema = new mongoose.Schema({
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: "Project", default: null, index: true },
    type: { type: String, enum: ["script-analysis", "image-generation", "image-regeneration"], required: true, index: true },
    status: { type: String, enum: ["queued", "processing", "completed", "failed", "cancelled"], default: "queued", index: true },
    progress: { type: Number, min: 0, max: 100, default: 0 },
    attempts: { type: Number, default: 0 },
    leaseExpiresAt: { type: Date, default: null, index: true },
    claimToken: { type: String, default: '', select: false },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    imageWork: { type: [mongoose.Schema.Types.Mixed], default: [], select: false },
    error: { type: String, maxlength: 500, default: "" },
    errorCode: { type: String, maxlength: 80, default: "" },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    claimedBy: { type: String, maxlength: 120, default: "" }
}, { timestamps: true, minimize: false });

jobSchema.index({ status: 1, type: 1, createdAt: 1 });
module.exports = mongoose.model("Job", jobSchema);
