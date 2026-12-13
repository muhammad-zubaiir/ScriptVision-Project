# Simplified scene model

The editable scene content is now `number`, `description`, and `prompt`. `number` is the established API/MongoDB equivalent of Groq's `sceneNumber`; `prompt` is the equivalent of Groq's `imagePrompt`. IDs, order, revisions, image status, image asset metadata, image history and existing title/content compatibility fields remain available for the current application. No route names changed.

## UI and API

- Scene Review shows the scene number and description. Its existing Edit dialog edits only the description, with a 2000-character bound. Image prompts are not shown there.
- Scene Editor exposes only the AI Image Prompt editor. Save updates only `prompt`. Both Regenerate buttons await saving the current prompt before submitting the single-scene image job. The previous image and history remain available if generation or upload fails.
- Scene create/update accepts `description` and `prompt`, with existing title/content aliases retained for older clients. `sceneNumber` and `imagePrompt` request aliases map to `number` and `prompt`; conflicting aliases fail validation. Old `characters`, `location` and `mood` request properties are ignored, not stored.
- Scene APIs, generation-session responses, worker claims and frontend caches omit those three retired properties. Description edits invalidate the old prompt; saving an unchanged prompt does not change the revision or invalidate reusable image checkpoints.

## Groq and continuity

The `storyboard_plan_v2` schema retains the internal shared `masterStyle`, character appearance profiles and location identity profiles. Each planned scene now contains only `sceneNumber` and `description`. The `storyboard_prompts_v2` schema returns `sceneNumber` and `imagePrompt`. The planning-recovery schema is also version 2.

Instructions put appearances, setting, actions, atmosphere and emotions naturally inside descriptions and prompts. Every prompt batch receives the same shared profiles. Missing/dirty image prompts are rebuilt from the edited description plus those profiles. Agnes receives the latest prompt and relevant continuity profiles identified from narrative text; explicit prompt edits take priority. No separate per-scene character/location metadata is required. Exact-name substring validation errors were removed; object shape, type, text length, numbering, uniqueness, ordering and scene-count checks remain. Existing bounded planning/prompt recovery and 1–50 selection behavior are preserved. This refactor does not address other Groq analysis issues.

## MongoDB transition

`Scene` no longer defines or defaults `characters`, `location` or `mood`. New documents use Mongoose's strict schema and the API's allowlisted patches. Analysis completion filters input before writing new scenes to generation snapshots, and storyboard completion converts those snapshots to Scene documents. Regeneration still uses revision checks and writes image history only after successful upload/completion.

`Workspace.generation` and `Project.generation` are intentionally still Mixed snapshots. Changing them to a strict embedded schema would risk stripping historical data. New snapshots come from the simplified analysis normalizer. Existing snapshots retain their stored historical fields; the read adapter returns the simplified view without mutating the snapshot. `Project` relationships, ownership, script encryption and resumable-project state remain unchanged. `Job` continues to reference a session/scene ID and revision, and its image checkpoints already store prompts and asset metadata rather than retired scene attributes. Worker claims serialize legacy scene records into the same simplified view.

Legacy Scene documents retain their original database fields. Read adapters fall back from `description` to historical `content` and preserve existing prompts, images and history. Ordinary prompt updates generate no `$unset` for retired fields. There is no startup migration, collection drop, bulk cleanup or real-data access. Historical cleanup is optional and would require a separately approved migration and backup.

## Files

Frontend: `SceneReviewCard.jsx`, `SceneEditModal.jsx`, `SceneEditor.jsx`, `SceneViewer.jsx`, `SceneAnalysis.jsx`, `Landing.jsx`, `InfoModals.jsx`; `sceneService.js`, `generationService.js`, and new `sceneData.js`. Existing theme/layout styles were not changed.

Backend: `Scene.js`; `sceneController.js`, `workspaceController.js`, `jobController.js`; `generationState.js`, new `sceneData.js`, `storyboardAnalysis.js`, `imagePrompt.js`, `groqService.js`, `analysisErrors.js`. Existing tests/fixtures were updated and new model/frontend regression tests added. MongoDB HTTP tests also cover raw historical records, new records and stored snapshot shape.

## Verification

Offline tests cover simplified schemas, new Mongoose records, legacy hydration and update deltas, API serialization, frontend cache mapping, prompt-only saves, failed regeneration preserving images, description-only prompt rebuilding, internal continuity, existing Groq recovery, cancellation and image jobs. Full MongoDB HTTP integration tests use only an ephemeral replica set; they require a locally available MongoDB binary or completion of the mongodb-memory-server binary download. Never substitute an application database URI for that test setup. No live AI/storage requests or `.env.local` modifications are part of this refactor.

Verification on 2026-10-21: 110 backend offline tests passed. The full backend run reported 31 additional failures at MongoDB setup because no local `mongod` binary was available and runtime downloading was explicitly disabled; those integration assertions remain unverified. All 13 frontend tests passed, frontend lint passed, and the production build passed with the existing bundle-size advisory. No real database or live provider was used.

Restart the backend and any separately running analysis/image workers together to load the new schemas. Existing completed storyboards need no migration.
