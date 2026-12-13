# Phase 2 multi-scene prompt recovery

## Observed causes

The reported failures are local validation failures after successful provider responses:

- `PROMPT_LOCATION_MISSING`: the generated text omitted the exact canonical location name. A paraphrase such as "the building" does not meet the existing continuity rule.
- `TEXT_LENGTH`, actual 1641 / maximum 1500: the prompt exceeded the application limit. Requesting detailed character, setting, composition and lighting descriptions can encourage verbosity.
- `ARRAY_COUNT`, expected 5 / actual 1: an array with one entry can satisfy the provider schema even though the application requested five. Scene-number enums restrict allowed values, but do not enforce complete coverage.

Previously, one invalid or missing prompt rejected an entire batch. The generic repair asked Groq to reproduce the whole batch, including entries that were already valid. The next response could introduce new errors in those entries. Larger jobs involve more prompts and batches and therefore more opportunities for this failure.

These errors do not prove token exhaustion. A truncated completion is separately identified by `COMPLETION_TRUNCATED`. No token budgets or validation limits were increased.

## Implemented behavior

1. Plan once and validate the shared character/location/style profiles.
2. Generate initial batches of up to five prompts. Instructions now target 400–900 characters, while keeping the strict 80–1500 allowed range. They explicitly require the canonical location name verbatim, including interior/exterior qualifiers.
3. Validate every entry independently, using the existing strict validator. Keep only valid prompts indexed by their original numeric scene number.
4. Retain valid entries when other entries are missing, oversized or invalid. Duplicate numbers invalidate both candidates; unexpected/string IDs cannot overwrite a valid prompt. Invalid root shapes and overfull arrays are rejected. Unparseable or truncated JSON is never salvaged by guessing.
5. Retry only unresolved scenes, one scene per request, at most twice each. Each retry gets the original scene and the same continuity profiles plus an allowlisted failure diagnostic. Previously generated invalid text is not replayed.
6. Disable generic whole-batch output repairs for these prompt requests to prevent nested recovery. Transport retries remain bounded independently. Auth failures, refusals, exhausted network/rate-limit retries and cancellation do not trigger content recovery.
7. Assemble final scenes in the original plan order. Progress reflects the count of validated prompts and remains monotonic. Do not complete the job unless every scene has a valid prompt. Missing prompts are never replaced with placeholders, and oversized prompts are not cut off.

For N scenes, prompt generation uses at most `ceil(N/5) + 2*N` structured requests. Normally it uses only `ceil(N/5)`. With 20 scenes, the worst case is 44 prompt requests, plus planning. Each request still permits at most three transport attempts; planning permits up to two output attempts. The theoretical transport maximum is therefore 138 calls for 20 scenes, but the existing ten-minute worker deadline, cancellation and terminal errors can stop work earlier. All repair requests are sequential. Failures can cost additional provider tokens, so these are ceilings, not a promise that every pathological script will finish.

The controlled smoke test explicitly disables prompt recovery and retains its hard two-request cap. No live requests were made while implementing this change.

Valid partial results remain in worker memory during recovery. They are not incrementally written to MongoDB. A crash or exhausted recovery can require reanalysis; successful completion still uses the existing atomic persistence and stale-job safeguards. This change does not alter API responses, database models, the React UI, or the 1–20 scene limit.

## Automatic consistency

The planner automatically derives:

- `consistency.characters`: names and appearance descriptions (face, hair, build, clothing, distinctive traits).
- `consistency.locations`: names and visual identities/landmarks.
- `consistency.masterStyle`: the shared visual direction.

All initial batches and single-scene repairs receive this same object without requiring manual profiles. Prompts must mention their scene's character and location names; the backend prepends the same selected style, master style and aspect ratio to each prompt. Groq is instructed to repeat recognizable traits and landmarks and respect intentional changes in the story.

On successful application job completion, the existing persistence code stores `generation.consistency`, `generation.analysis`, and `generation.scenes[].prompt` in both Workspace and Project snapshots. The standalone smoke test never writes these records.

This is automatic prompt-based consistency across the scenes in one analysis run. The validator verifies names and structure, not every semantic appearance detail. It cannot guarantee visually identical future images. Independent reanalysis may choose new defaults for unspecified traits, and manually edited scenes still require prompt rebuilding. No reference-image infrastructure, Agnes integration or Cloudinary integration is included.

## Verification

Run the offline backend tests without starting MongoDB:

```powershell
Set-Location D:\ScriptVision-final\backend
node --test test/groq.test.js test/groqDiagnostics.test.js test/promptRecovery.test.js test/analysisWorker.test.js
Set-Location D:\ScriptVision-final\frontend
npm test
npm run lint
npm run build
```

Results: 67 backend tests passed; 9 frontend tests passed; frontend lint and production build passed. The existing 574 kB bundle advisory remains. MongoDB integration suites were not rerun, preserving the previous no-MongoDB restriction.

Regression coverage includes counts 2, 5, 8, 10 and 20; missing exact locations; 1641-character prompts; five requested/one returned; retained valid text; scene ordering; stable continuity profiles; duplicate/unknown IDs; malformed/truncated batches; strict retry exhaustion; worst-case request bounds; cancellation; terminal provider failures; and mocked worker completion/failure callbacks with no partial completion.

Real multi-scene reliability after this change requires a separately approved live test. Earlier successful two-scene smoke results do not verify this new multi-scene recovery path. Phase 3 has not started.
