# Phase 1 — foundation, reliability, and persistence

Verified on 2026-10-20 using Node 24.22.0, npm 11.19.1, and an isolated MongoDB 8.2.6 replica set. Work continues from baseline `c3f93cc`; the original React design and Express/MongoDB collections remain in place. No Groq, Agnes, or Cloudinary integration was added. The notebook and proposal were not modified.

## Implemented behavior

- All job lifecycle writers use an owner-scoped workspace transaction. Duplicate starts (same current request ID), analysis/image enqueue, regeneration requests, completion, cancellation, and deletion have consistent outcomes under concurrency.
- Worker claims have five-minute leases and claim tokens. Heartbeats and progress renew leases. Recovery runs at startup, every 30 seconds, and before a claim. Expired processing jobs are requeued, with a maximum of three claims. Results from an expired/replaced claim cannot commit. Legacy first-attempt callbacks remain compatible without a token; all reclaimed callbacks require one.
- User polling has a separate budget (1,800 requests per 15 minutes per IP) from other API requests (300 per 15 minutes); workers have 240 requests per minute. Browser polling runs every three seconds, aborts on unmount, backs off for temporary failures/429, and stops after 30 minutes without cancelling the saved job or resubmitting paid work.
- Generation starts persist an unfinished Project immediately. Scene edits, status changes, and partial image results update its saved generation snapshot. Switching projects cancels active work on the old session and keeps its saved progress. Dashboard cards reopen the correct saved workflow; script drafts reopen the editor. Legacy workspace-only generations are promoted lazily on access.
- Returning to the script retains the project ID. Draft saves synchronize the project and active workspace. Frontend autosaves, explicit saves, discard, and start requests are ordered. Save failures are visible. Hydration reloads server data on authenticated workspace mount. In-flight responses and queued draft operations are rejected if the signed-in account changes.
- Scene validation enforces persisted field sizes, unique IDs, valid HTTPS image references, and the current 1–20 limit. Manual analysis must match the requested count. Description/content stay synchronized. Visual or prompt changes invalidate old images; visual changes clear old prompts unless a replacement prompt accompanies the edit.
- Partial image results survive failure and retry. Finalization is idempotent. Failed/cancelled regeneration preserves the prior image. Scene deletion cancels its job and repairs order/count. Completed generation snapshots cannot reset a storyboard that was subsequently edited.
- Existing routes and response envelopes remain available. New fields and the resume/heartbeat routes are additive. New writes deliberately reject invalid counts/fields and state conflicts. Existing projects remain readable even when they predate the new limit.

## Files changed

Paths below are relative to the repository root.

| Area | Modified files |
| --- | --- |
| Setup and documentation | `README.md`, `backend/README.md`, `backend/package.json`, `backend/package-lock.json`, `frontend/package.json` |
| Backend entry/configuration | `backend/src/server.js`, `backend/src/config/db.js`, `backend/src/middleware/errors.js` |
| Backend controllers | `backend/src/controllers/jobController.js`, `projectController.js`, `sceneController.js`, `workspaceController.js` |
| MongoDB models | `backend/src/models/Job.js`, `Project.js`, `Scene.js`, `Workspace.js` |
| Backend routes | `backend/src/routes/internalJobRoutes.js`, `workspaceRoutes.js` |
| Frontend services | `frontend/src/services/api.js`, `generationService.js`, `sceneService.js` |
| Frontend pages | `frontend/src/pages/CreateProject.jsx`, `Dashboard.jsx`, `ImageGeneration.jsx`, `SceneAnalysis.jsx`, `SceneEditor.jsx`, `SceneReview.jsx`, `Storyboard.jsx` |
| Frontend routing and layout | `frontend/src/routes/AppRoutes.jsx`, `frontend/src/components/layout/AppLayout.jsx`, `frontend/src/components/projects/ProjectCard.jsx` |
| Storyboard components | `frontend/src/components/storyboard/SceneEditModal.jsx`, `SceneThumbnail.jsx`, `useSceneActions.js` |
| Existing lint cleanup | `frontend/src/components/common/BlurText.jsx`, `Reveal.jsx`, `Toast.jsx` |

New files:

- `backend/src/config/generationLimits.js`
- `backend/src/services/generationState.js`
- `backend/src/services/jobLifecycle.js`
- `backend/test/phase1.test.js`
- `frontend/src/pages/ResumeProject.jsx`
- `frontend/src/services/polling.js`
- `frontend/src/services/serialQueue.js`
- `frontend/test/polling.test.js`
- `frontend/test/serialQueue.test.js`
- `frontend/test/api.test.js`
- `frontend/test/generation.test.js`
- `docs/PHASE1.md`

The root `.gitignore` was already protected in baseline `c3f93cc`. Dependencies, local environment files, credentials, generated images, build outputs, and browser-test evidence remain ignored.

## Verification

| Check | Result |
| --- | --- |
| Frontend ESLint | Pass, no errors or warnings |
| Frontend production build | Pass; advisory about the approximately 574 kB JavaScript chunk remains |
| Frontend automated tests | 9 passed, 0 failed |
| Backend unit/integration tests | 19 passed, 0 failed |
| Production dependency audits | Both `npm audit --omit=dev` runs report zero known vulnerabilities |
| Browser smoke test | Pass: disposable account, save draft, reload, start queued analysis, cancel, return to dashboard, reopen same unfinished project with original script/settings |

Backend tests cover count/field validation; prompt/image invalidation; concurrent start and enqueue; owner isolation; lease recovery, heartbeat and stale-worker fencing; bounded retries; cancellation/completion races; switching sessions; partial image retry; idempotent finalization; unknown/duplicate image results; scene cap; encrypted draft/project identity; polling budgets; settings hydration; reconnect-and-resume persistence; legacy session promotion; completed-board preservation; duplicate regeneration and scene deletion races; stale-tab clearing; and worker authentication.

Frontend tests cover polling completion, abort cleanup, transient retry/permanent rejection, terminal failure without re-enqueue, ordered draft writes/start, queue recovery after a failed save, stale authentication responses, and cancellation before image enqueue returns. The browser test exercised the existing interface against a second temporary replica set, without provider calls. No application or production MongoDB data was accessed or deleted. Test credentials are explicit disposable fixtures, not deployment credentials.

One intermediate test failure came from using `/regenerate` in the new test instead of the existing `/regenerate-image` endpoint; the test was corrected and the full suite passed. No failing tests remain.

## Local commands

```powershell
Set-Location D:\ScriptVision-final
npm ci --prefix backend
npm ci --prefix frontend
npm run dev
```

Before `npm run dev`, configure the backend variables from `backend/.env.example` in your existing `.env.local` or `.env`. `.env.local` has precedence. Required: `MONGODB_URI` (or `MONGODB_URL`), `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, and `INTERNAL_JOB_TOKEN`. Use independent random secrets of at least 32 characters. Keep the encryption key stable. Use Atlas or a local replica set, not a standalone MongoDB server. `PORT` defaults to 5000. `CORS_ORIGINS` must include the frontend origin. Google client IDs are optional public identifiers; no OAuth client secret belongs in the browser. Do not add provider keys to any `VITE_` variable.

Frontend: `http://127.0.0.1:5173`; backend: `http://localhost:5000`. `Ctrl+C` stops both development services. Separate terminals can use `npm run dev:backend` and `npm run dev:frontend` from the root.

```powershell
npm test --prefix backend
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
npm audit --omit=dev --prefix backend
npm audit --omit=dev --prefix frontend
```

Backend tests create their own temporary replica set regardless of application environment settings. A fresh machine needs permission/network access to obtain the MongoDB test binary, or a compatible cached/system binary supported by mongodb-memory-server.

## Remaining scope and operational limits

- Phase 1 is ready for Phase 2, subject to user approval. No real analysis or image worker exists in this codebase yet: a queued job waits until a worker claims it. Tests simulate callbacks; they do not validate Groq, Agnes, Cloudinary, image quality, or consistency.
- Real provider integration, full download/edit/regeneration end-to-end tests, public deployment, and load testing remain in the later approved phases. Optional Google OAuth was not exercised with real credentials.
- The MongoDB replica-set requirement is intentional: transactions prevent partial writes across jobs, workspace, projects, and scenes. Deployment must provision it before using the application. No production database migration was run.
- The limit is centralized on the backend for later batching. Raising it also needs frontend controls, request/batch sizing, and capacity tests; simply increasing the constant is not a supported larger-batch implementation.
- Transactional result commits prevent duplicate database outcomes. Future workers still need provider-side idempotency/checkpoints to avoid duplicate external charges after a crash between a provider response and result persistence.
- Preserve the legacy worker exception only for compatibility. New workers should always use claim tokens and heartbeat during long provider calls. Worker endpoints must remain server-to-server, with separate worker credentials and HTTPS in deployment.
- Rate limits currently use the existing in-process store. Multi-instance public deployment needs a shared store and a verified proxy configuration. Set `TRUST_PROXY=true` only for the actual supported single-proxy topology.
- Draft autosave is debounced and depends on network availability. Use the explicit Save Draft button and wait for confirmation before immediately closing the browser. Cross-tab edits use the latest successfully committed save; this phase does not introduce collaborative editing.
- The build size warning is advisory. Code splitting can be addressed in deployment preparation without redesigning the UI.
