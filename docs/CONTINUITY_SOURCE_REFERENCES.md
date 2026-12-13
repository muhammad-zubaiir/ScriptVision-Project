# Continuity source-reference correction

Baseline: `68f00da`. The newly supplied logs show a name/value_quote error in
profile 2 and an evidence/source_quote error for frame 1 on both attempts. These
are local grounding failures, not Groq quota or JSON type errors.

## Cause and correction

The earlier nullable-attribute fix addressed invalid attribute types. It retained
a fragile dependency: the model had to copy exact quotes while also reasoning
about paraphrased scene descriptions. A generated description is not necessarily
a substring of the original script. The old repair repeated the exact-copy task.
An entity display label also had to occur literally inside its evidence quote.
The logs confirm those constraints failed; they do not reveal the rejected text.

The provider now selects source token spans instead of generating names, values
and quotes. `sourceReferences.js` builds numbered lexical tokens with offsets into
the original text. Punctuation is separate and Unicode marks stay with letters.
Groq returns inclusive startWord/endWord references. The server copies the original
substring, retaining original whitespace and punctuation. Bounds, string limits,
name/value containment within evidence, entity IDs, and chronology remain checked.
Invalid references are rejected; no approximate/fuzzy quote matching is used.

Profile output uses nameRef/evidenceRef and per-attribute valueRef/evidenceRef.
Both {-1,-1} references represent an unspecified attribute. Frame output uses
evidenceRef and reference-based overrides. A removed attribute may have an absent
value reference only with a valid explicit-change evidence reference. New facts
cannot be silently dropped during repair when source-backed evidence exists.

Frame instructions explicitly distinguish generated scene descriptions from
original source events. References resolve repeated identical event text to an
exact occurrence, so a clothing or time change cannot be applied to earlier
events merely because the same sentence appears twice. Current user edits receive
a fresh source catalog; successful inherited overrides retain existing behavior.

Both profile and frame extraction preserve individually validated output from a
complete rejected provider response and request only unresolved slots. Existing
two-attempt limits, cancellations and worker lifecycle safeguards remain intact.

## Compatibility and files

- `backend/src/services/sourceReferences.js`: source catalog, span resolution.
- `backend/src/services/visualContinuity.js`: provider schemas, instructions,
  adapters, scoped repair and chronology using exact source positions.
- `backend/src/services/analysisErrors.js` and `backend/src/workers/analysisWorker.js`:
  specific user-facing continuity-grounding failure instead of a generic scene
  schema or quota label.
- `backend/src/middleware/errors.js`: replaces opaque `Request failed: Error`
  with safe categories and server-defined route templates. No raw message,
  URL/query, stack, scripts, credentials or database strings are logged.
- Regression tests and this report. No UI implementation or database model edits.

Reference objects are wire-only. They become the same canonical names, attribute
arrays, evidence strings, frames and hashes before saving. Existing stored data,
image history, regeneration and Cloudinary assets need no migration. Legacy text
provider responses remain subject to the original strict grounding validation.
Scene Review stays Description-only; Edit Scene stays Image Prompt-only.

## Verification and limitations

Offline tests exercise 2/7/50-scene workflows with paraphrased descriptions, actual
mocked Agnes request bodies, character-free buildings/vehicles, the third-profile
name failure, first-frame bounded recovery, Unicode, repeated-event chronology,
intentional clothing changes, latest-prompt regeneration, persisted restoration,
safe server diagnostics and worker error mapping. Existing tests remain in place.

Final checks: 216 backend tests and 14 frontend tests pass, as do frontend lint
and production build. The existing 32 isolated MongoDB tests fail at setup because
the local mongod binary is unavailable (runtime download disabled). The existing
frontend chunk-size warning remains. No real database was used as a fallback.

No live provider request, real MongoDB access or .env.local change was performed.
Source references eliminate the free-form exact-copy step; they do not guarantee
the model always selects the correct spans or entities. Invalid choices still
fail safely after bounded recovery. Indexed source context increases input-token
usage; successful request counts remain unchanged. Live behavior is unverified.

The old generic `Request failed: Error` lines do not identify a server failure.
The new categories distinguish known database connectivity/transaction/readiness
and authentication-configuration problems from unexpected errors. None of those
causes is claimed as confirmed without a new diagnostic.

Restart the backend and all separately launched workers together before testing.
