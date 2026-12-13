# Groq 20–50 scene reliability checkpoint

This change follows `7e4caef`. No UI controls, database schemas, image history,
Cloudinary upload behavior or Agnes image parameters change. Scene Review remains
Description-only; Edit Scene remains Image Prompt-only.

## Findings and fixes

### Prompt schema and HTTP 400

The previous provider schema used an array with an enum of scene numbers. That
constrained individual IDs, but could not guarantee one unique entry per requested
scene. Count/uniqueness rules existed only in prose and local validation. A missing
required sceneNumber also caused provider output-schema rejection before local
validation. Existing singleton request data already contained only one scene;
there was no hardcoded five-scene recovery payload. The permissive array shape
still allowed repeats, and a model could ignore the instruction or reject output.

Provider prompt schemas now require a closed object with exact keys such as
`prompts.scene_36`, each containing only `imagePrompt`. All requested keys are
required, extra keys are forbidden, and no redundant sceneNumber must be emitted.
Singleton and batch instructions explicitly describe this representation. The
internal adapter maps keys back to numbered scenes; public API contracts and saved
scene records are unchanged. Legacy array responses are still locally validated.

The old collector rejected an overfull response before retaining any entries.
It now retains only unique, requested, individually validated entries, then reports
the count violation. Unrequested entries cannot overwrite accepted prompts. Repair
targets unresolved scenes only and remains bounded to two attempts per slot.
Malformed, duplicate or oversized requested entries are never silently accepted.

`PROVIDER_SCHEMA` indicates generated output rejected by the provider; it does not
prove that the request used an unsupported JSON Schema keyword. Actual request
schema/parameter rejection remains `GROQ_REQUEST` and is terminal. Tests cover both
400 categories. Known missing-sceneNumber details are diagnosed using fixed labels
only. The exact raw live stress-test response was not supplied or reproduced live,
so provider-side causes beyond the recorded categories remain unconfirmed.

The implementation keeps strict structured output and the supported model. It uses
required closed objects and nullable unions from the official
[Groq structured-output documentation](https://console.groq.com/docs/structured-outputs),
without introducing unverified minItems/maxLength keywords or JSON-mode fallback.

### Removing redundant requests without removing consistency

Normal analysis previously generated draft prompts, then replaced all of them with
the continuity compiler's prompts. Normal analysis now goes directly from the
validated scene plan to original-script profile extraction, then five-scene
continuity/action batches and deterministic final prompt composition. It still
generates real Groq-directed prompts with explicit canonical attributes.

Compiled prompts are marked synchronized, preventing another Groq request when
unedited scenes reach the image worker. Prior-frame context omits redundant camera
directions and hashes; timeline evidence, membership and overrides remain present.
Progress remains monotonic. The budgeted legacy smoke test and stage-specific
draft tests explicitly enable the retained internal `draftPrompts` path. That
option is not a new frontend setting or API field.

For successful manual analysis without repair or transport retries:

| Scenes | Previous requests | Current requests | Previous summed completion caps | Current summed completion caps |
|---|---:|---:|---:|---:|
| 20 | 10 | 6 | 59,000 | 43,000 |
| 50 | 22 | 12 | 129,200 | 89,200 |

These are configured maximum completion-token budgets summed across calls, not
actual consumed tokens or billing estimates. `groq.usage()` exposes numeric totals
per service instance: requests, input characters, reported prompt/completion tokens,
requested completion caps and output repairs. No source or credentials are included.
Actual live usage was not measured. Original-script and profile context still have
input-token costs, and account limits may still constrain a 50-scene run.

### Duplicate attributes and prompt length

Provider profile extraction now uses a fixed-key attribute object. Each key contains
one evidence-backed value or null if unspecified; objects are converted to the
existing canonical attribute array before persistence. Clothing instructions cover
the full initial outfit in one source phrase. New objects cannot declare two
clothing keys in the schema.

For legacy array output, exact duplicate facts are collapsed without data loss.
Different same-key values are never resolved by choosing an arbitrary winner:
source-validated candidates are retained for bounded scoped repair. Other valid
attributes/profiles stay locked. A repaired conflicting key cannot simply disappear
or become null. Explicit later changes continue to use scene-local overrides.

Draft prompts still have the 80–1500 character validation range; 1,672-character
output is rejected and only that scene is repaired. Final compiled editable prompts
retain the existing 2,000-character bound. Essential attributes are never truncated
to fit. An overfull compiled scene still fails actionably before image charges.

### HTTP 429 and recovery

The service distinguishes RPM, TPM (including input/output TPM), daily limits and
explicit account quota errors when provider evidence supports the classification.
Unknown 429 responses remain unknown; they are not labeled daily exhaustion.

Short provider-directed waits permit at most one rate-limit retry per request,
within the existing transport attempt cap. Retry-After is honored, and recognized
reset headers are used when applicable. Missing wait guidance, waits over 60 seconds,
daily/account limits, or a repeated 429 stop the run. Semantic repair never handles
a 429. The normal worker reports the corresponding safe error and does not submit
partial completion. If Groq limits image-prompt preparation, the image worker also
stops before processing further scenes, preserving previous images.

The [official rate-limit documentation](https://console.groq.com/docs/rate-limits)
distinguishes request headers (daily) from token headers (per minute). This code
does not infer RPM from a zero remaining-requests header. Limits are account-wide;
this checkpoint does not add a distributed scheduler or automatic job re-enqueue.

## Verification and remaining limits

- 18 new offline stress tests reproduce repeated provider-schema 400s, request-schema
  rejection, 5→1 and 1→5 counts, 1,672-character text, duplicate key at entity 0 /
  attribute 6, and rate-limit categories/retry rules. Both 20- and 50-scene normal
  pipelines verify all fixed attributes in actual mocked Agnes JSON request bodies.
- Backend: 190 offline tests pass. Full MongoDB-dependent verification remains
  blocked: 32 tests fail in isolated memory-server setup because the local mongod
  binary is unavailable and runtime download is disabled. No real database is used.
- Frontend: 14 tests, lint and production build pass. Polling tests cover all new
  safe rate-limit messages. Existing bundle-size warning remains.
- No live Groq, Agnes or Cloudinary requests; no `.env.local` edits or migration.
  No new packages or environment variables are required.

Restart backend and workers together for the new provider schemas. A controlled
live test needs separate approval. Provider adherence, actual token usage and
visual identity remain unverified live; text-only images cannot guarantee pixel-
identical faces, outfits or geometry. Existing database records and image assets
remain readable without cleanup or conversion.
