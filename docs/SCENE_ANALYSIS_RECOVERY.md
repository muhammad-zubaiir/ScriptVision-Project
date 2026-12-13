# Scene-level analysis recovery (Task 3)

## Existing architecture retained

Analysis still uses the existing `script-analysis` jobs, internal worker API,
claim tokens, lease recovery and owner-scoped MongoDB transactions. No provider,
output schema, collection or required Mongoose field is added. Project and
Workspace already store generation snapshots as Mixed values.

Previously, analysis saved its scenes only on successful completion, and a new
analysis job cleared saved scenes. Valid planning/prompt results could therefore
be lost on a later validation failure or worker interruption.

## Checkpoint and resume

After each provider response is locally validated, the analyzer sends a bounded
checkpoint through the existing progress callback. Planning checkpoints contain
the selected count, valid numbered descriptions and basic shared profiles;
ready-scene checkpoints also contain validated prompts. The backend persists
these in the same transaction to Workspace and Project. It adds slots only:
existing scenes, user edits, revisions, images and history are never replaced
by replayed analysis output.

`generation.analysisRecovery` stores `count`, `plannedScenes`,
`missingSceneNumbers` and an optional rate-limit `retryAt`. Ready scenes remain
in the established `generation.scenes` array with their original numbers and
order, including gaps during recovery. Missing numbers are not placeholders.

A reclaimed worker or explicit retry receives this snapshot. It reuses valid
plans/prompts and requests only unresolved slots. Prompt failures do not prevent
later batches from saving valid scenes. If planning repair is exhausted, usable
planned slots can still receive prompts; the job then fails with its original
planning error rather than claiming the requested count was satisfied.

The existing per-run bounds remain: up to two scoped planning/prompt recovery
rounds, bounded transport retries and at most three automatic job claims before
lease exhaustion. An explicit user retry starts a fresh bounded job. No automatic
loop creates new jobs after terminal failure. The standalone controlled Groq
smoke helper retains its original request budget and fail-fast behavior because
it has no durable checkpoint callback.

## Failure reporting and UI

Incomplete jobs remain `failed`, never `completed`; the generation becomes
`analysis-partial` when a recoverable checkpoint exists. Scene Review displays saved scenes,
missing scene numbers and **Retry Failed Scenes**, using the existing enqueue
endpoint. A retry does not clear saved results. Active-job checks inside the
existing transaction deduplicate concurrent requests. Claim/session checks fence
late callbacks, and incomplete analysis blocks image generation on both frontend
and backend. Description-only review and prompt-only image editing are retained.
If no prompts have succeeded yet, review shows zero ready scenes and the exact
missing numbers, without placeholder scene cards.

Groq 429 handling remains in the existing transport. When it stops with a known
Retry-After/reset delay, the worker persists that delay as a cooldown; the retry
endpoint returns HTTP 429 and Retry-After without enqueueing another job too
early. RPM/TPM/daily/account error codes retain their existing distinctions.

## Verification and limits

Offline tests exercise 1/2/5/20/50-scene partial success, planning recovery, exact
number/order preservation, saved prompt/description edits, images/history,
Auto resume, lost checkpoint replies, bounded retries and 429s. Controller tests
exercise real handler/persistence code with isolated in-memory model doubles,
including duplicate enqueue requests, stale claims/sessions, cooldowns and
incomplete completion. Frontend tests cover partial cache/polling behavior and
attaching to existing jobs without enqueueing another one.

A MongoDB-backed HTTP test is also included in `phase2.test.js`. It must run
against the isolated mongodb-memory-server replica set; it is blocked here by
the missing local binary with runtime downloads disabled. Offline doubles do
not establish that actual MongoDB transaction assertions passed. No real user
database or live Groq/Agnes/Cloudinary API is used for verification.

Checkpoints are atomic per received response/batch, not streamed partial JSON.
A crash before the response is durably checkpointed may require repeating that
unfinished request. Replays cannot create duplicate scene records or replace
saved results. Existing projects are unchanged until their own normal save/job
actions; no migration or bulk cleanup is required. Restart backend and standalone
analysis workers together before testing the new checkpoint callback.
