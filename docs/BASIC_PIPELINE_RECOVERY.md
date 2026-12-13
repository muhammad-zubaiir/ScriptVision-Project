# Basic pipeline recovery

## Evidence from history

The safety branch `codex/backup-before-basic-recovery-35bbf6d` preserves the
committed state before this recovery (`35bbf6d`). No reset, database migration,
or history rewrite is required.

| Commit | Relevant behavior |
| --- | --- |
| `ccb13dc` | Agnes generation, original-byte Cloudinary storage, durable image jobs and regeneration. |
| `eccc213` | Simplified scene fields and UI; retained shared character/location/style profiles. |
| `06d7a58` | Pre-advanced reference flow with simplified scenes, bounded Groq recovery and worker callback retries. |
| `5958d3f` | Made profile extraction/frame grounding part of successful analysis; added automatic profile upgrades before images and frame resolution after prompt edits. |
| `ed6a1cd` | Defaulted analysis to the advanced compiler instead of ordinary prompt batches. |
| `7e4caef`, `68f00da`, `35bbf6d` | Repaired advanced schema/grounding behavior, but retained those mandatory stages. |

The scene refactor reduced explicit scene-to-character/location associations,
making name-based matching less dependable for pronouns. However, it did not
introduce the reported `continuity_profiles` / `continuity_frames` failure
stages. Those came from the advanced system: otherwise usable scenes or edited
prompts could not proceed unless additional provider outputs satisfied strict
attribute, evidence and frame validators. Later quote/source-span repairs did
not remove that dependency. The reported type, quote and evidence failures
therefore blocked the basic workflow before review or image generation.

This is a code-history diagnosis, not a new live verification of an older
commit or a claim that every provider response will succeed.

## Small production change

Only three production files change:

- `backend/src/services/storyboardAnalysis.js`: default to planning plus normal
  prompt batches, retaining bounded count/prompt repair, validation, cancellation,
  Auto Scenes and Manual 1–50. Do not call advanced enrichment by default.
- `backend/src/services/imagePrompt.js`: use the saved prompt directly for
  generation/regeneration; rebuild dirty descriptions with the simple shared
  profiles. Do not resolve advanced frames or append stale appearance defaults
  to an intentionally edited prompt. Preserve selected style and aspect ratio.
- `backend/src/workers/imageWorker.js`: stop automatically upgrading profiles
  before image generation. Keep existing reservation, spool, upload, checkpoint,
  progress, cancellation and recovery behavior.

The basic planning request still creates shared `characters`, `locations` and
`masterStyle`; prompt batches incorporate applicable appearances/settings.
Successful seven-scene analysis uses one plan and two prompt requests. Normal
20/50-scene workflows use five/eleven requests before any bounded repairs.
Generating images from valid saved prompts, including prompt-only regeneration,
needs no further Groq calls. Description edits rebuild the affected prompt.

The advanced implementation remains available to explicit internal dependency
injection for legacy compatibility tests, not enabled by production callers,
configuration or the UI. Legacy tests opt in through
`backend/test/fixtures/legacyContinuity.js`; they do not define production
behavior. New default-path tests import production factories directly.

## Data and UI compatibility

No frontend, Mongoose schema, API route, account, collection or existing record
is changed. Scene Review stays Description-only; Edit Scene stays Image
Prompt-only. Saved advanced metadata is retained without triggering fresh
profile/frame generation. Valid prompts from older projects remain usable.
Original image bytes, Cloudinary assets, old image history and the successful
upload-before-replacement rule remain intact. No environment values change.

## Verification

- Backend offline suite excluding `phase1/2/3.test.js`: **225 passed**.
- Full backend `npm test` with `MONGOMS_RUNTIME_DOWNLOAD=false`: **225 passed,
  32 setup failures**. All 32 are blocked by the unavailable isolated MongoDB
  server binary, before integration assertions can run. They are not reported
  as passing. No real MongoDB connection was used for verification.
- Frontend `npm test`: **14 passed**.
- Frontend `npm run lint` and `npm run build`: **passed**. Build retains the
  existing warning about the approximately 573 kB JavaScript chunk.
- No live Groq, Agnes or Cloudinary calls. Provider requests are mocked.

`backend/test/basicPipeline.test.js` covers seven-scene default analysis,
actual Agnes adapter request bodies, original-byte Cloudinary adapter uploads,
Mongoose serialization/hydration without a database, latest-prompt single-scene
regeneration, image-history preservation, failed upload recovery, cancellation,
old metadata bypass, description edits, Auto and 20/50-scene batches.

## Operational limits

Restart the backend and any standalone analysis/image workers so they use the
same recovery code. Existing failed analysis jobs require an explicit retry;
this change does not replay jobs or incur provider charges automatically.

Basic text prompts retain appearance/location details where generated, but
cannot guarantee identical visual identity across stochastic images. Editing a
prompt intentionally makes that text authoritative. Provider rate limits,
malformed responses and exhausted bounded recovery can still fail accurately.
Live verification requires approval; MongoDB integration remains unverified
until an isolated test binary is available. No additional continuity framework
or unrelated development is part of this recovery.
