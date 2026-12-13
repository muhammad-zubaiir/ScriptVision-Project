# Continuity-profile HTTP 400 correction

Baseline: `ed6a1cd`. Initial live logs omitted the provider's diagnostic details.
After safe diagnostics were added, the user supplied json_validate_failed / anyOf
errors with local value/type at entityIndex 0, attributeIndex 4, on attempts 1/2,
and another evidence/source_quote error at entityIndex 0. These establish a
non-string attribute value and ungrounded entity evidence in rejected output.
Index 4 is the fifth populated canonical attribute, not necessarily facialHair
or clothing. The exact rejected value and quote are intentionally not logged.

## Confirmed findings

- The request uses json_schema, strict=true, stream=false and defaults to
  openai/gpt-oss-20b. The actual profile schema has required closed objects,
  an entities array, and nineteen required attribute keys. Previously each key
  used anyOf(value/evidence object, null). All nested objects were closed/required.
- These constructs are documented by Groq, including anyOf, null unions and the
  selected strict-mode model: https://console.groq.com/docs/structured-outputs.
  Therefore anyOf in the error is not proof that Groq does not support that
  keyword. The confirmed problem is rejected output at the branch boundary.
  A recursive audit of the replacement outgoing schema passes offline.
- Previous diagnostics discarded the provider error code and all property
  details except sceneNumber. Profile extraction did not register onPartial,
  so complete failed_generation JSON could not preserve valid profiles or guide
  scoped repair after a provider 400.

## Changes

- Allowlisted providerCode, property and keyword diagnostics; no raw provider
  messages, bodies, content, scripts, headers, IDs or credentials are logged.
  Unknown codes/properties are omitted, not guessed.
- Explicit invalid request-schema errors stop after one request with GROQ_REQUEST,
  including when the provider also uses json_validate_failed. Genuine generated
  output errors retain the existing two-attempt bound.
- Complete rejected JSON is validated using the same source-grounded profile
  validator. Valid entities/facts survive; only unresolved slots are requested.
  Known facts in a map with a missing key can be preserved without marking the
  incomplete entity valid. Empty repairs cannot erase unresolved profiles.
- Replaced nullable attribute unions at the request source with a uniform closed
  object of required string value/evidence fields. The complete empty-string pair
  explicitly represents an unspecified attribute, with no invented defaults.
  This eliminates all anyOf/null branches from profile generation. Instructions
  and schema now both distinguish supported nonempty facts from unspecified pairs.
  Null, number, object and array values inside a fact are still invalid. Half-empty
  pairs also fail. Source-backed invalid facts must be repaired, not discarded by
  returning an unspecified pair. Existing valid facts stay locked through repair.
- Exact source-quote validation is preserved, with explicit instructions against
  paraphrasing or joining separate source passages. Profile repairs remain bounded
  to two attempts. This does not guarantee the model will always quote correctly.
- The provider representation is converted to the existing canonical attribute
  arrays; legacy whole-null slots and legacy arrays remain readable. MongoDB,
  UI, saved profiles, frames, image history and provider image parameters do not
  change. No database migration or empty-profile fallback is introduced.
- `backend/scripts/groq-profile-smoke.js` is an opt-in one-request probe using a
  built-in fictional seven-event script, with zero transport/output retries.
  It invokes profile extraction only, outputs safe diagnostics/counts, and never
  connects to MongoDB or generates/uploads images. Running without --live does
  not load environment files or make requests.

## Verification

204 backend tests passed, including fourteen new tests for both 400 attempts,
safe diagnostics, terminal schema rejection, partial retention and a complete
seven-scene workflow through mocked Agnes request payloads, the precise fifth
populated-attribute type failure, source_quote repair, and refusal to erase
source-backed malformed clothing. The 32 isolated
MongoDB tests fail in setup because mongod is unavailable; runtime download was
disabled. Frontend: 14 tests, lint and build pass; existing chunk-size warning.
Changed JavaScript syntax, diff whitespace and credential-pattern checks pass.

No live provider calls, real MongoDB access or .env.local modifications occurred.
The implementation is offline-verified. No corrected live request has been sent,
so live acceptance and exact provider-internal behavior remain unverified.
A successful fictional probe would not rule out a script-specific failure.
Restart backend and all separately launched workers together before retesting;
an already-running worker retains the old schema until restarted.

After explicit approval, from backend:

```powershell
node scripts/groq-profile-smoke.js --live
```

The existing two-request groq-smoke.js does not exercise continuity profiles and
must not be substituted for this diagnostic probe.
