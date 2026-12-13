const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // Google-only accounts do not have a local password.
    password: { type: String, required: false, select: false },
    googleId: { type: String, unique: true, sparse: true, select: false },
    provider: { type: String, enum: ["password", "google"], default: "password", required: true },
    role: { type: String, enum: ["user", "admin"], default: "user", required: true },
    tokenVersion: { type: Number, required: true, default: 0, select: false }
}, { timestamps: true });

module.exports = mongoose.model("User", userSchema);
