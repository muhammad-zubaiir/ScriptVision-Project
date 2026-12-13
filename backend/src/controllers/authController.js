const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");
const User = require("../models/User");

function publicUser(user) {
    return { id: user._id, name: user.name, email: user.email, role: user.role || "user", provider: user.provider || "password" };
}

function createToken(user) {
    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not configured.");
    return jwt.sign({ sub: user._id.toString(), ver: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: "7d", algorithm: "HS256", issuer: "scriptvision", audience: "scriptvision-client" });
}

async function register(req, res) {
    const { name, email, password } = req.body || {};
    if (typeof name !== "string" || !name.trim() || typeof email !== "string" || !email.trim() || typeof password !== "string") {
        return res.status(400).json({ message: "Name, email, and password are required." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({ message: "Enter a valid email address." });
    }
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
        return res.status(400).json({ message: "Password must be between 8 and 72 characters." });
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (await User.exists({ email: normalizedEmail })) {
        return res.status(409).json({ message: "An account with that email already exists." });
    }
    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await User.create({ name: name.trim(), email: normalizedEmail, password: hashedPassword });
    res.status(201).json({ token: createToken(user), user: publicUser(user) });
}

async function login(req, res) {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || Buffer.byteLength(password, "utf8") > 72) {
        return res.status(400).json({ message: "Email and password are required." });
    }
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+password +tokenVersion");
    if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
        return res.status(401).json({ message: "Email or password is incorrect." });
    }
    res.json({ token: createToken(user), user: publicUser(user) });
}

async function googleLogin(req, res) {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) return res.status(503).json({ message: "Google sign-in is not configured on the backend yet." });
    const { credential } = req.body || {};
    if (typeof credential !== "string" || credential.length < 100 || credential.length > 10000) {
        return res.status(400).json({ message: "A valid Google credential is required." });
    }

    let payload;
    try {
        const ticket = await new OAuth2Client(clientId).verifyIdToken({ idToken: credential, audience: clientId });
        payload = ticket.getPayload();
    } catch {
        return res.status(401).json({ message: "Google sign-in could not verify your account. Please try again." });
    }
    if (!payload?.sub || !payload.email || payload.email_verified !== true) {
        return res.status(401).json({ message: "Google must provide a verified email address to sign in." });
    }

    const email = payload.email.trim().toLowerCase();
    let user = await User.findOne({ googleId: payload.sub }).select("+tokenVersion +googleId");
    if (!user) {
        user = await User.findOne({ email }).select("+tokenVersion +googleId +password");
        if (user) {
            if (user.googleId && user.googleId !== payload.sub) {
                return res.status(409).json({ message: "This email is already linked to a different Google account." });
            }
            user.googleId = payload.sub;
            user.provider = user.password ? user.provider : "google";
            if (payload.name && !user.name) user.name = payload.name.slice(0, 80);
            await user.save();
        } else {
            user = await User.create({
                name: (payload.name || email.split("@")[0]).slice(0, 80),
                email,
                googleId: payload.sub,
                provider: "google",
                role: "user",
            });
        }
    }
    res.json({ token: createToken(user), user: publicUser(user) });
}

async function getMe(req, res) {
    res.json({ user: publicUser(req.user) });
}

async function updateProfile(req, res) {
    const updates = {};
    if (Object.hasOwn(req.body || {}, "name")) {
        if (typeof req.body.name !== "string" || req.body.name.trim().length < 2 || req.body.name.trim().length > 80) return res.status(400).json({ message: "Name must be between 2 and 80 characters." });
        updates.name = req.body.name.trim();
    }
    if (Object.hasOwn(req.body || {}, "email")) {
        if (typeof req.body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.email.trim())) return res.status(400).json({ message: "Enter a valid email address." });
        updates.email = req.body.email.trim().toLowerCase();
    }
    if (!Object.keys(updates).length) return res.status(400).json({ message: "Provide a name or email to update." });
    const user = await User.findByIdAndUpdate(req.user._id, updates, { returnDocument: "after", runValidators: true });
    res.json({ user: publicUser(user) });
}

async function logout(req, res) {
    await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
    res.json({ message: "Signed out." });
}

module.exports = { register, login, googleLogin, getMe, updateProfile, logout };
