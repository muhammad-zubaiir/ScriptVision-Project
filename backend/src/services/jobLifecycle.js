const Job = require('../models/Job');
const Scene = require('../models/Scene');
const { transact, persist, jobKey } = require('./generationState');
const { LEASE_MS, MAX_ATTEMPTS } = require('../config/generationLimits');

async function settleContext(workspace, job, db, cancelled = false) {
    if (job.type === 'image-regeneration') {
        const scene = await Scene.findOne({ _id: job.payload.sceneId, owner: job.owner }).session(db);
        if (scene && (job.payload.revision == null || job.payload.revision === (scene.revision || 0))) {
            scene.imageStatus = scene.image && !scene.imageStale ? 'done' : 'error';
            await scene.save({ session: db });
        }
        return;
    }
    const g = workspace.generation;
    if (!g || g[jobKey(job.type)] !== job.id) return;
    g.status = job.type === 'script-analysis' ? (g.analysisRecovery || g.scenes?.length ? 'analysis-partial' : cancelled ? 'draft' : 'analysis-failed') : (cancelled ? 'analyzed' : 'image-generation-failed');
    if (job.type !== 'script-analysis') g.scenes = (g.scenes || []).map((s) => ({ ...s, imageStatus: s.image && !s.imageStale ? 'done' : cancelled ? 'pending' : 'error' }));
    await persist(workspace, g, db);
}

async function recoverExpiredJobs() {
    const now = new Date();
    const expired = { status: 'processing', $or: [{ leaseExpiresAt: { $lte: now, $ne: null } }, { leaseExpiresAt: null, startedAt: { $lte: new Date(now - LEASE_MS) } }] };
    const jobs = await Job.find(expired).select('_id owner').limit(100).lean();
    for (const entry of jobs) await transact(entry.owner, async (workspace, db) => {
        const job = await Job.findOne({ _id: entry._id, ...expired }).select('+claimToken').session(db);
        if (!job) return;
        job.attempts = Math.max(1, job.attempts || 0);
        job.claimToken = ''; job.leaseExpiresAt = null;
        if (job.attempts >= MAX_ATTEMPTS) {
            job.status = 'failed'; job.error = 'Worker did not respond after repeated attempts. Please retry.'; job.errorCode = 'WORKER_EXPIRED'; job.completedAt = now;
            await settleContext(workspace, job, db);
        } else { job.status = 'queued'; job.error = 'Worker disconnected. Waiting for another worker.'; job.errorCode = 'WORKER_EXPIRED'; }
        await job.save({ session: db });
    });
}

function startRecovery() {
    let running = false;
    const recover = async () => {
        if (running) return;
        running = true;
        try { await recoverExpiredJobs(); } catch (error) { console.error('Job recovery failed:', error.name); } finally { running = false; }
    };
    void recover();
    const timer = setInterval(recover, 30000);
    timer.unref();
    return () => clearInterval(timer);
}
module.exports = { settleContext, recoverExpiredJobs, startRecovery };
