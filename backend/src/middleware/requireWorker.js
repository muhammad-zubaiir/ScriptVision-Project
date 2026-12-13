const crypto = require("node:crypto");

function requireWorker(req, res, next) {
    const expected = process.env.INTERNAL_JOB_TOKEN || "";
    const supplied = req.get("x-worker-token") || "";
    if (!expected) return res.status(503).json({ message: "Background job processing is not configured." });
    const expectedBytes = Buffer.from(expected);
    const suppliedBytes = Buffer.from(supplied);
    if (expectedBytes.length !== suppliedBytes.length || !crypto.timingSafeEqual(expectedBytes, suppliedBytes)) return res.status(401).json({ message: "Worker authentication failed." });
    next();
}

module.exports = requireWorker;
