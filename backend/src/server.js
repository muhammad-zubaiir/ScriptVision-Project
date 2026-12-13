const express = require("express");
const dotenv = require("dotenv");
const path = require("node:path");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const projectRoutes = require("./routes/projectRoutes");
const sceneRoutes = require("./routes/sceneRoutes");
const workspaceRoutes = require("./routes/workspaceRoutes");
const internalJobRoutes = require("./routes/internalJobRoutes");
const adminRoutes = require("./routes/adminRoutes");
const { notFound, errorHandler } = require("./middleware/errors");

dotenv.config({ path: path.resolve(__dirname, "../.env.local") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });
const app = express();

if (process.env.NODE_ENV === "production") {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error("Production requires a JWT_SECRET of at least 32 characters.");
    if (!process.env.DATA_ENCRYPTION_KEY || process.env.DATA_ENCRYPTION_KEY.length < 32) throw new Error("Production requires a DATA_ENCRYPTION_KEY of at least 32 characters.");
    if (!process.env.INTERNAL_JOB_TOKEN || process.env.INTERNAL_JOB_TOKEN.length < 32) throw new Error("Production requires an INTERNAL_JOB_TOKEN of at least 32 characters.");
}

app.use(helmet());
const allowedOrigins = (process.env.CORS_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173").split(",").map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin(origin, callback) { if (!origin || allowedOrigins.includes(origin)) return callback(null, true); return callback(new Error("Origin is not allowed by CORS.")); }, methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] }));
app.disable("x-powered-by");
app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : false);
app.use(express.json({ limit: "1mb", strict: true }));
app.get("/", (req, res) => res.json({ message: "ScriptVision Backend is running" }));
const isPolling = (req) => req.method === 'GET' && (/^\/workspace\/jobs\/[^/]+$/.test(req.path) || req.path === '/workspace/generation');
app.use('/api/internal/jobs', rateLimit({ windowMs: 60000, limit: 240, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 1800, standardHeaders: 'draft-8', legacyHeaders: false, skip: (req) => !isPolling(req) }));
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false, skip: (req) => isPolling(req) || req.path.startsWith('/internal/jobs') }));
app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false }));
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/projects", projectRoutes);
app.use("/api/scenes", sceneRoutes);
app.use("/api/workspace", workspaceRoutes);
app.use("/api/internal/jobs", internalJobRoutes);
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
if (require.main === module) {
    connectDB()
        .then(() => {
            require('./services/jobLifecycle').startRecovery();
            const server = app.listen(PORT, () => {
                console.log(`Server running on port ${PORT}`);
                if (process.env.GROQ_WORKER_ENABLED === 'true') {
                    try {
                        const { startAnalysisWorker, workerOptions } = require('./workers/analysisWorker');
                        const worker = startAnalysisWorker(workerOptions());
                        server.on('close', () => worker.stop());
                        console.log('Groq analysis worker enabled.');
                    } catch {
                        console.error('Groq worker could not start. Check its server-side configuration.');
                        server.close(() => process.exit(1));
                    }
                }
                if (process.env.IMAGE_WORKER_ENABLED === 'true') {
                    try {
                        const worker = require('./workers/imageWorker').startImageWorker();
                        server.on('close', () => worker.stop());
                        console.log('Agnes image worker enabled.');
                    } catch {
                        console.error('Image worker could not start. Check server-side image provider configuration.');
                        server.close(() => process.exit(1));
                    }
                }
            });
        })
        .catch((error) => {
            console.error(error.code === 'REPLICA_SET_REQUIRED' ? error.message : "Could not start the backend. Check your database settings and network access.");
            process.exit(1);
        });
}

module.exports = app;

