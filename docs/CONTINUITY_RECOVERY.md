# Continuity validation recovery

This checkpoint follows `5958d3f`. It changes continuity validation, diagnostics
and scoped repair only. The scene UI, MongoDB scene contracts, Agnes/Cloudinary
adapters and image history are unchanged.

## Confirmed findings and evidence limits

The supplied live log reports `CONTINUITY_INVALID`, `field: consistency`,
`stage: structured` twice. The old validator used this exact error for every
failure, and both profile extraction and frame resolution used the same stage.
No rejected live JSON was retained in the workspace. Consequently the exact live
property cannot be reconstructed or honestly claimed as confirmed from that log.

The following implementation defects are confirmed and reproduced offline:

- Entity `name` had to occur verbatim in its own `evidence` quote, but extraction
  instructions only required a quote establishing the entity. A valid story quote
  beginning “She” could therefore fail for a named character. Invented display
  labels for unnamed houses/objects failed the same undocumented constraint.
- JSON schema strings provided no explanation of the evidence, name, direction,
  identifier and length constraints enforced by the local compiler. New schema
  descriptions, explicit prompt rules and request limits now match those checks.
- Retrying received only the generic error and a prompt-generation repair message,
  even for profile/frame schemas that do not contain image prompts. It could repeat
  the same mistake and regenerated records that were already valid.
- Chronology used the first occurrence of a quoted event. Repeated events could
  misclassify a later intentional clothing change as a future change. An ambiguous
  repeated event now requests a longer contextual quote instead of guessing which
  occurrence was intended; truly future changes remain invalid.

The new diagnostics identify `continuity_profiles` or `continuity_frames`, plus
allowlisted property/rule labels and numeric entity/attribute/frame/override
indices. Missing `isHuman`, unsupported attribute values, unknown entity IDs,
duplicate keys, source-quote mismatches, length limits and chronology now produce
distinct diagnostics. No scripts, prompts, entity names, IDs or credentials are
logged. The diagnostic labels stay within the existing `GROQ_INVALID_OUTPUT`
classification; they are not reported as quota failures.

## Bounded repair

The existing shared Groq service still allows at most two output attempts per
query, with its unchanged bounded transient-transport retries and cancellation.
There is no additional unbounded recovery loop.

- Profile extraction retains validated entities, art direction, and individually
  valid attributes inside a profile needing repair. Repair requests contain only
  unresolved profile slots, their required IDs where available, and safe issue
  diagnostics. Accepted identities/clothing are locked. The combined collection
  is validated again for evidence, bounds and unique IDs before it is returned.
- Frame resolution retains valid frames and requests only missing/invalid scene
  numbers. The repair schema restricts those numbers; outputs are restored to the
  original order. Every selected profile remains subject to strict membership,
  source evidence, override and prompt-length validation.
- Empty repairs cannot erase required unresolved entries. If the only invalid
  property is art direction, an empty *repair* entities array is combined with the
  already validated profiles; the final result does not discard them.
- No missing clothing, locations or characters are replaced with placeholders.
  Unicode NFC normalization accepts equivalent character encodings, alongside
  existing case/whitespace normalization. It does not accept paraphrased evidence
  or invented facts.

## Verification

11 new offline regression tests cover profile-name and frame-evidence failures
through both attempts, successful five-scene repair through the actual mocked
Agnes adapter, preservation of valid attributes, empty repair rejection, repeated
events and explicit clothing changes, art-direction-only repair, precise safe
diagnostics, Unicode equivalence, old saved metadata and cancellation.

Backend: 172 offline tests pass. The full suite reports 204 tests: 172 pass and
32 fail at isolated MongoDB setup because no local `mongod` binary is available
and runtime download is disabled. These are unexecuted database integration
checks, not verified passing database behavior.

Frontend: 14 tests pass; ESLint and production build pass. The existing bundle
size warning remains. No frontend implementation changes were necessary.

No real database, live Groq/Agnes/Cloudinary requests or `.env.local` edits were
performed. A controlled live retry remains necessary to establish whether the
original production failure is resolved. It requires fresh approval; the original
two-line diagnostic alone is insufficient to prove that. Restart the backend and
workers together before testing the new checkpoint.
