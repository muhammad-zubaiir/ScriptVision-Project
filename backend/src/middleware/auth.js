const jwt = require("jsonwebtoken");
const User = require("../models/User");

async function requireAuth(req, res, next) {
    try {
        const authorization = req.get("authorization") || "";
        const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
        if (!match) {
            return res.status(401).json({ message: "Please sign in to continue." });
        }
        if (!process.env.JWT_SECRET) {
            return res.status(500).json({ message: "Authentication is not configured." });
        }
        const payload = jwt.verify(match[1], process.env.JWT_SECRET, { algorithms: ["HS256"], issuer: "scriptvision", audience: "scriptvision-client" });
        const user = await User.findById(payload.sub).select("name email role +tokenVersion");
        if (!user) return res.status(401).json({ message: "Your session is no longer valid." });
        if (payload.ver !== (user.tokenVersion || 0)) return res.status(401).json({ message: "Your session has ended. Please sign in again." });
        req.user = user;
        next();
    } catch (error) {
        if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
            return res.status(401).json({ message: "Your sign-in token is invalid or expired." });
        }
        next(error);
    }
}

module.exports = requireAuth;
