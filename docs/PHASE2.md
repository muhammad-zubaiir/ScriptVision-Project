# Phase 2 — Groq script analysis and image prompts

Implemented on branch `phase2/groq-integration`, created from the verified Phase 1 checkpoint `ce45fbd` before code changes. The React frontend, API routes, owner-scoped database transactions, 1–20 scene limit, and worker lease safeguards remain intact. No Python/Gradio code, Agnes client, Cloudinary client, production database mutation, or deployment was introduced.

## Architecture

1. The existing Create Project page starts a durable project and queues `script-analysis` using the unchanged authenticated API.
2. The server-side Node worker claims only this job type through `GET /api/internal/jobs/next?type=script-analysis`. It uses the worker token and per-claim token, not a browser token or direct database writes.
3. The reusable Groq transport calls the fixed HTTPS chat-completions endpoint with `openai/gpt-oss-20b`, low reasoning effort, temperature 0.25, and a strict JSON schema. Credentials are transmitted only in the server-side authorization header. Native Node fetch is used, with no additional runtime dependencies.
4. Planning produces chronological scenes and a compact shared bible of character appearances/outfits, location landmarks, and master visual style. Manual counts must match exactly; Auto chooses meaningful scene boundaries within 1–20. Script text is supplied as narrative data separately from system instructions.
5. Prompt generation uses batches of at most five scenes, each supplied with the same bible and selected style/aspect ratio. Prompts include camera/composition, action, lighting, setting, and mood. Shared style and framing are explicitly repeated in every final prompt. Model prompts must include the canonical names of the scene's characters and location.
6. Local validation checks counts, consecutive numbers, unique profile names, character/location references, text lengths, and complete prompt coverage. No scene plan is committed without all its prompts. Planning allows one bounded output repair. Prompt batches retain individually valid entries and recover only missing/invalid scenes with at most two single-scene requests each. See [multi-scene recovery](PHASE2_PROMPT_RECOVERY.md) for limits and verification.
7. Progress and heartbeat use the Phase 1 endpoints. Final completion writes scenes plus additive `consistency` and `analysis` metadata into the existing Workspace/Project generation snapshots within the original transaction. Scene Review reads the existing response shape and receives those scenes without UI changes. Completed storyboard Scene documents are still created by the existing later finalization step.

The notebook supplied the two-stage continuity-bible/prompt approach and the tested Groq model. Its UI, storage scheme, Python execution, and image workflow were not copied.

Current compatibility was checked against [Groq's model page](https://console.groq.com/docs/model/openai/gpt-oss-20b), [structured-output documentation](https://console.groq.com/docs/structured-outputs), and [API error documentation](https://console.groq.com/docs/errors). Groq documents strict structured output support for the selected model. Runtime validation still treats provider output as untrusted.

## Reliability and security

- Per-request timeout: 90 seconds by default; up to three transport attempts for network errors, timeouts, HTTP 408/429/5xx. Exponential backoff honors Retry-After up to one minute. A longer Retry-After ends the job with an actionable rate-limit message instead of retrying early.
- Planning allows at most one output repair. Prompt generation disables the transport's whole-batch output repair and uses bounded single-scene recovery instead. Transport retry bounds still apply to each request. Provider refusals, authentication failures and non-transient request errors are not retried automatically.
- Each claimed job has a ten-minute total execution deadline. Heartbeat runs every ten seconds while analysis is active, against the existing five-minute lease. Progress also renews the lease.
- A cancellation or lease conflict aborts the provider request when observed. Completion remains fenced by the active job/session and claim token even if Groq responds before the next heartbeat. Shutdown leaves unfinished claims to existing recovery; three expired claims remain the Phase 1 maximum.
- A lost claim response is not blindly retried within the internal client. Ambiguous claimed work can recover through its lease. Completion retries use the existing idempotent endpoint.
- Only allowlisted error codes map to fixed user messages. API keys, worker tokens, provider bodies, raw scripts, and model reasoning are not logged. Refusals become a clear failed analysis rather than fake scenes.
- With the bundled worker enabled, missing Groq credentials produce a clear configuration failure. Invalid worker startup configuration stops the API process. In external-worker mode, the existing queue remains available and needs a running worker.
- All existing Phase 1 owner scoping, script encryption, stale-edit guards, and recovery behavior remain. Reanalysis/return-to-script clears obsolete consistency metadata.

## Files

Created:

- `backend/src/services/analysisErrors.js` — fixed safe error vocabulary.
- `backend/src/services/groqService.js` — reusable structured Groq transport, timeout/retry/repair handling.
- `backend/src/services/storyboardAnalysis.js` — planning/prompt schemas, validation, continuity and batch orchestration.
- `backend/src/workers/analysisWorker.js` — internal API client, heartbeat/cancellation-aware worker and loop.
- `backend/src/workers/runAnalysisWorker.js` — optional separate worker entry point.
- `backend/scripts/groq-smoke.js` — explicit opt-in live test; never connects to MongoDB.
- `backend/test/fixtures/analysis.js` — synthetic mocked provider fixtures.
- `backend/test/groq.test.js` — transport, structured output, consistency and scene-count tests.
- `backend/test/analysisWorker.test.js` — deadlines, shutdown and claim transport tests.
- `backend/test/phase2.test.js` — full HTTP worker + isolated MongoDB integration tests.
- `docs/PHASE2.md` — this guide.

Modified:

- `backend/src/controllers/jobController.js` — persist validated consistency metadata and safe analysis failures.
- `backend/src/controllers/workspaceController.js` — missing-configuration guard and obsolete metadata cleanup.
- `backend/src/middleware/errors.js` — safe analysis configuration response.
- `backend/src/server.js` — opt-in bundled worker startup.
- `backend/package.json` — worker/smoke commands.
- `backend/.env.example` — server-only Groq settings.
- `backend/test/phase1.test.js` — explicitly selects external-worker mode for isolation; existing assertions retained.
- `README.md`, `backend/README.md` — setup and worker documentation.

No frontend source or lockfile changes were required; no new packages were installed.

## Environment and local testing

Use Node.js 24 and MongoDB Atlas or a local replica set, as required by Phase 1. For local functional testing use a dedicated development database, never a production URI. Configure the existing backend `.env.local` or `.env` (`.env.local` takes precedence). Do not overwrite existing encryption or authentication secrets.

Existing required backend settings: `MONGODB_URI` (or `MONGODB_URL`), `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, `INTERNAL_JOB_TOKEN`. Keep independent secrets of at least 32 characters. Keep the encryption key stable. `PORT` defaults to 5000 and `CORS_ORIGINS` must include the frontend origin.

| Setting | Default / meaning |
| --- | --- |
| `GROQ_API_KEY` | Required secret in backend configuration only |
| `GROQ_WORKER_ENABLED` | `true` starts bundled worker; unset/`false` keeps external-worker mode |
| `GROQ_MODEL` | `openai/gpt-oss-20b`; overrides must support these strict JSON/reasoning parameters |
| `GROQ_TIMEOUT_MS` | `90000`; maximum 180000 per provider request |
| `GROQ_WORKER_POLL_MS` | `5000`; allowed 1000–60000 |
| `INTERNAL_API_BASE_URL` | Optional worker destination; defaults to `http://127.0.0.1:PORT/api`; remote URLs require HTTPS |

For ordinary local use set `GROQ_WORKER_ENABLED=true`, then:

```powershell
Set-Location D:\ScriptVision-final
npm ci --prefix backend
npm ci --prefix frontend
npm run dev
```

Open `http://127.0.0.1:5173`, register/sign in to the development database, create a project, enter a short script, choose Cinematic/Anime/3D and an aspect ratio, then choose 2–3 scenes or Auto. Select Generate Story. The page should progress to Scene Review with descriptions, characters, location and mood. Each returned scene also contains its detailed `prompt`. Save/reopen the project to verify persistence. Stop at Scene Review: image generation is Phase 3 and is not yet available.

For a separate worker, set `GROQ_WORKER_ENABLED=false` for the API and run `npm run worker:analysis --prefix backend` in another terminal. Configure the same worker token on API and worker. The worker does not need a MongoDB connection; it uses the internal API. Avoid accidentally starting multiple development workers when only one is intended, though queue claims remain concurrency-safe.

## Automated and optional live verification

```powershell
npm test --prefix backend
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
```

Backend tests use temporary replica sets, fake provider credentials and injected mocked Groq responses. They never use the configured application database or call Groq. Frontend tests and production build retain the Phase 1 behavior.

Verification results:

| Check | Result |
| --- | --- |
| Backend automated tests | 42 passed, 0 failed; includes all 19 Phase 1 tests |
| Frontend automated tests | 9 passed, 0 failed |
| Frontend ESLint | Passed with no warnings/errors |
| Frontend production build | Passed; existing chunk-size advisory remains |
| Backend JavaScript syntax checks | Passed for source, scripts and tests |
| Browser workflow with mocked Groq | Passed: submit two-scene script, reach Scene Review, reload and retain scenes |
| Controlled live smoke test | User approved; attempted but stopped with `GROQ_CONFIGURATION` before making any API request because the server key was absent |

New test coverage includes manual 1/20 boundaries, Auto Scenes, batched continuity/style/framing, missing prompt repair, malformed/truncated JSON, refusals, auth errors, rate limits/Retry-After, timeouts, cancellation, worker deadline/shutdown, authenticated HTTP callbacks, persisted metadata, session-switch fencing, late completion after editing, and lease recovery. Browser checks used a separate temporary database and fake provider transport; they do not establish real Groq output quality. The test servers were stopped after verification.

The optional live smoke command is deliberately inert without `--live`:

```powershell
npm run smoke:groq --prefix backend
```

The user approved the controlled test during implementation. It remains runnable after configuring the server-only key:

```powershell
npm run smoke:groq --prefix backend -- --live
```

This sends only a built-in fictional Maya/observatory script, with two scenes, Cinematic style and 16:9 framing. It enforces a maximum of two provider requests (plan + prompts), disables transport retries/output repairs, has a three-minute total limit, and does not read or write any MongoDB database. It prints success/model/count information or safe diagnostic codes, stage validity, request count and HTTP statuses. It may consume billable Groq tokens. Never paste a real key into chat or commit it.

### Follow-up debugging after the live test

A subsequent approved live test loaded the configured key successfully and received HTTP 200 for both requests. Planning passed local validation; the prompt stage returned `GROQ_INVALID_OUTPUT`. The original provider content was deliberately not retained. The historical failing field or finish reason therefore cannot be recovered from the available evidence. HTTP 200 alone does not prove that the generated content passed application validation.

Code inspection confirmed two gaps: every parser/validator failure shared one undifferentiated error, and the provider schema permitted arbitrary integer scene numbers, prompt counts and string lengths while local validation enforced additional constraints. There is no scene-ID conversion bug: numeric `sceneNumber` joins the two provider stages; backend IDs such as `scene-1` are created only after complete validation.

The debugging changes:

- Distinguish malformed response/content JSON, missing choices/content, truncation, non-stop completion, object shape, counts, scene numbers, duplicate prompts, text lengths and missing character/location names.
- Emit only allowlisted reason/stage/field labels and bounded numeric metadata. No arbitrary model text, scripts, names, keys, response bodies or property names are logged. The frontend's public error code/message remains unchanged.
- Restrict each prompt batch's scene-number schema to its actual numbers and supply explicit count/length requirements. Groq's documented schema subset does not explicitly promise length/cardinality keyword support, so those rules remain strict local checks and instruction/description guidance.
- Preserve exact counts, canonical names, nonempty detailed prompts, strict length limits and bounded retries. Reject extra JSON properties locally as well as in the provider schema. A repair now receives the specific safe failure reason without replaying the rejected output.
- Make smoke results report which stage passed and why a stage failed; retain the two-request limit even if batching or repair logic changes later.

Offline verification for this follow-up:

```powershell
Set-Location D:\ScriptVision-final\backend
node --test test/groq.test.js test/groqDiagnostics.test.js test/analysisWorker.test.js
Set-Location D:\ScriptVision-final\frontend
npm test
npm run lint
npm run build
```

Results: 47 backend tests and 9 frontend tests passed; lint and production build passed, with the existing bundle-size advisory. Database integration suites were deliberately not run because this debugging request prohibited MongoDB access. No live Groq requests were made during debugging. The verified changes repair the observed contract/diagnostic gaps; they do not establish which rule rejected the historical response or that real-provider generation now succeeds. A fresh, separately approved two-request smoke test is recommended before declaring live integration verified.

## Limitations and next step

The first implementation verification lacked a configured Groq key. The later approved test established provider access and successful planning, but prompt validation failed as detailed above. Automated verification uses mocks and cannot establish actual visual or narrative quality. Further live requests require fresh user approval.

Prompt-based continuity improves consistency but cannot guarantee matching identities in future generated images. No reference-image infrastructure is included. A scene edit still marks its prompt dirty under Phase 1 rules; rebuilding edited-scene prompts before image generation belongs in the next integration phase, using the saved bible.

Long scripts and 20-scene requests can exceed account token/rate limits even though they are valid application inputs. Scripts are not silently truncated and scene counts are not silently reduced. A clear request/rate-limit failure is shown. Use a short script for first live verification and configure account capacity before public use.

Validated plan/batch data stays in worker memory until atomic final completion. A worker crash can repeat provider calls after lease recovery; database commits remain fenced, but provider billing cannot be made exactly-once by MongoDB transactions. Multi-worker quota coordination and public load testing remain deployment work.

The existing production build's approximately 574 kB JavaScript chunk warning remains advisory. Phase 3 (Agnes + Cloudinary) has not started and requires separate approval.
