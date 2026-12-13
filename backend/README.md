# ScriptVision backend

Express 5 REST API and MongoDB persistence for the ScriptVision frontend. Run commands from this directory:

```sh
npm ci
npm run dev
```

Configure `MONGODB_URI` (or the existing `MONGODB_URL` alias), `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, and `INTERNAL_JOB_TOKEN` in `.env`. Use separate random secrets for the three keys; production requires at least 32 characters each. Keep the encryption key stable or existing encrypted screenplay text cannot be decrypted. `.env` is ignored by Git. Set `CORS_ORIGINS` to the comma-separated frontend origins for your deployment. The frontend uses `VITE_API_BASE_URL` or defaults to `http://localhost:5000/api`.

`.env.local` takes precedence over `.env`. Use MongoDB Atlas or a replica set: standalone MongoDB cannot execute the transactions used for reliable project/job updates. Run `npm test` for isolated replica-set integration tests; the test suite never connects to the configured application database.

## Authenticated API

Send `Authorization: Bearer <token>` to private endpoints.

- `POST /api/auth/register` (`name`, `email`, `password`)
- `POST /api/auth/login` (`email`, `password`), `GET|PATCH /api/auth/me`, `POST /api/auth/logout`
- `GET|POST /api/projects`, `GET|PATCH|DELETE /api/projects/:projectId`, `GET /api/projects/:projectId/script`
- `GET /api/scenes/project/:projectId/storyboard`, `GET|POST /api/scenes/project/:projectId`, `GET|PATCH|DELETE /api/scenes/:sceneId`
- `POST /api/scenes/:sceneId/regenerate-image` queues one-scene regeneration and returns `202 { job }`.
- `GET|PUT|DELETE /api/workspace/draft`, `GET|PATCH /api/workspace/settings`
- `POST /api/workspace/generation` saves a project script; `GET|DELETE /api/workspace/generation` reads or clears the current session.
- `POST /api/workspace/generation/resume/:projectId` reopens a saved generation session belonging to the authenticated owner. Starting generation immediately creates a durable project; clearing a session preserves that project.
- `POST /api/workspace/generation/analyze` queues script analysis; `POST /api/workspace/generation/images` queues image creation. Both return `202 { job, session }`.
- `PATCH /api/workspace/generation/scenes/:sceneId` saves scene-review edits.
- `GET /api/workspace/jobs/:jobId` polls job state; `POST /api/workspace/jobs/:jobId/cancel` cancels it.
- `POST /api/workspace/generation/return-to-script` saves the current config as a draft; `POST /api/workspace/generation/complete` saves the analyzed, imaged project and its scenes to MongoDB.
- `DELETE /api/workspace/account` removes the account and its projects, scenes, jobs, and workspace.

## Background job contract (AI/image integration)

The API persists long-running work and immediately returns a job ID; the browser polls the authenticated job endpoint. The bundled Node.js Groq worker now performs script analysis and prompt synthesis. Enable it with server-only `GROQ_WORKER_ENABLED=true` and `GROQ_API_KEY`; it starts with the API. The existing external-worker contract remains available. Image generation and Cloudinary are deferred. Workers call the internal API using `x-worker-token: <INTERNAL_JOB_TOKEN>`; never put this token or provider keys in the frontend.

1. `GET /api/internal/jobs/next?type=script-analysis|image-generation|image-regeneration` claims one queued job (204 means the queue is empty). The response includes `job` and `payload`. Analysis payload contains the decrypted script and style/ratio/count config. Image-generation payload also contains the reviewed scenes. Regeneration payload contains one scene and its project settings.
2. Optionally report `PATCH /api/internal/jobs/:jobId/progress` with `{ "progress": 35 }`.
3. Finish analysis with `POST /api/internal/jobs/:jobId/complete` and `{ "scenes": [{ "id": "scene-1", "description": "...", "characters": [], "location": "...", "mood": "...", "prompt": "..." }] }`.
4. Finish image-generation with `{ "images": [{ "sceneId": "scene-1", "image": "https://..." }] }`. Finish one-scene regeneration with `{ "image": "https://..." }`. The backend stores only the secure HTTPS image references; the worker uploads the actual bytes to Cloudinary.
5. On provider errors call `POST /api/internal/jobs/:jobId/fail` with `{ "message": "..." }`.

Worker claims and lifecycle changes use MongoDB transactions, so concurrent requests cannot claim or enqueue the same active job twice. Each claim adds `job.claimToken`, `attempts`, and `leaseExpiresAt`. Send `x-claim-token` with every callback. A first-attempt legacy worker can still omit it; reclaimed jobs require the current token. Send `POST /api/internal/jobs/:jobId/heartbeat` before the five-minute lease expires (for example, every minute). Progress also renews the lease. Recovery runs every 30 seconds and on claim; it requeues expired work up to three claims, then fails it safely.

Image progress accepts partial `images` and optional `scenes: [{ sceneId, status }]` updates. Previously saved images survive failure/retry. Completion may submit only remaining images, or `images: []` when all results were checkpointed. Unknown/duplicate IDs and incomplete final results are rejected. Manual analysis must return the requested scene count; auto results must contain 1–20 scenes. Scene edits clear stale prompts and mark existing images stale; the future worker must rebuild dirty prompts and skip only current, completed images. Failure responses deliberately use a generic message instead of exposing provider output.

Clients may send `requestId` on generation start for retries of the current start request, and `sessionId` on generation mutations to reject stale tabs. Existing response envelopes and routes remain available. See [Phase 1 report](../docs/PHASE1.md) for details.

The Groq worker uses `openai/gpt-oss-20b` with strict structured JSON, creates a shared character/location/style bible, then generates prompts in batches of at most five scenes. It validates all results before submitting completion. Continuity and provider metadata are additive generation snapshot fields. Provider errors are converted to fixed public messages; arbitrary provider bodies are not exposed.

For a separate worker process, set `GROQ_WORKER_ENABLED=false` on the API, configure the same `INTERNAL_JOB_TOKEN` in both processes, then run `npm run worker:analysis` in the backend. `INTERNAL_API_BASE_URL` defaults to `http://127.0.0.1:5000/api` (using `PORT` if set); remote API URLs require HTTPS. The worker only claims `script-analysis` jobs and never claims image jobs. Run `npm test` for mocked-provider integration coverage. See [the Phase 2 guide](../docs/PHASE2.md) for the optional controlled live test and limits.

The backend does not generate images or upload to Cloudinary; those integrations remain deferred.

Passwords use bcrypt hashes, JWTs use HS256 with expiry, issuer, audience, and per-account revocation, and screenplay text is encrypted with AES-256-GCM before MongoDB persistence. Every user-facing project, scene, workspace, and job query is scoped to the authenticated owner.
