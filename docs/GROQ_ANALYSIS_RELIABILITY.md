# Groq analysis reliability checkpoint

This change follows the committed Scene Model Refactor (`eccc213e757ba6ccb5ae90200a393e84137b9a3e`). Scene Review remains description-only, and Scene Editor remains prompt-only. No character-consistency redesign, image-provider change, database migration or environment-file edit is included.

## Findings

- The planning schema required `sceneNumber`, but initially did not constrain its values to the requested range. Array cardinality was enforced locally, not by the provider schema. A syntactically valid response could therefore contain fewer scenes. Planning now also sends the exact requested number list and an enum in the schema.
- `actual: 0` meant zero **accepted** scenes, not necessarily an empty provider array. Missing/string/duplicate numbers, extra obsolete fields, invalid descriptions or a missing profile could discard output. Diagnostics now include a closed validation reason and numeric received/accepted/missing/invalid counts, without scripts, prompts, IDs or provider messages.
- All HTTP 400 responses previously became `GROQ_REQUEST`, bypassing structured-output recovery. Output-schema failures are now recognized privately from the provider error code or a narrow generated-output message pattern and enter bounded output recovery. Other bad requests still fail without semantic retries. Strict mode remains enabled: Groq's [structured-output documentation](https://console.groq.com/docs/structured-outputs) lists the configured `openai/gpt-oss-20b` model as supported.
- Length-marked completions and provider-side schema failures previously discarded even complete, parseable JSON containing individually valid entries. Such entries can now be retained. Incomplete JSON fragments are never reconstructed or guessed. Auto does not adopt the shorter length of a truncated response as its selected count.
- The prior refactor already removed active `SCENE_LOCATION` / `PROMPT_LOCATION_MISSING` validators. They cannot be emitted by current validators. An older running worker or a saved historical failure can still show them; those are plausible sources, not proven attribution of the historical logs. A read/callback compatibility map translates those retired codes to a current output error without changing historical database records.
- Only HTTP 429 was mapped to the quota message in the checked-in transport. The old text was too broad, but there is no evidence that this source directly mapped HTTP 400 to 429. A real 429 during repair remains possible. New messages distinguish 429, provider outages, schema/JSON failures, count exhaustion and backend worker-contract errors. Read-time messages use recognized error codes instead of stale saved text; frontend polling preserves the code.
- Worker callback retries previously covered only three attempts with 1.5 seconds of total backoff. A brief backend outage could interrupt work and leave it for lease recovery. A concurrent heartbeat could also see a completed job as inactive and abort completion acknowledgement. Analysis callbacks now use six attempts with bounded backoff, honor short Retry-After values and stop the heartbeat before completion.

## Planning and prompt recovery

The initial plan remains compact (target description length 80–300 characters, unchanged hard limit 2000 and unchanged token ceiling). Up to two initial output attempts can establish a valid plan/profile structure. Individually valid, unambiguous numbered scenes are retained. Auto retains a valid chosen count in 1–50 and can repair malformed slots without imposing a fixed count.

Recovery uses the original script, fixed shared profiles, all accepted ordered scenes, requested missing slots and sanitized failure reasons. Unnumbered descriptions are narrative context only; the provider must assign their correct slots. The server never assigns numbers by array position. The first recovery round requests at most five missing scenes per call. The second round requests unresolved scenes individually. Already accepted scenes are never replaced. `possible=false` fails with an actionable suggestion to choose Auto, lower the count or add visual events. Persistent schema/text failures remain output errors; unresolved coverage is a count-recovery error. Final validation requires exact manual cardinality, consecutive numbering and usable descriptions/prompts.

For a 50-scene plan with valid profiles but zero scenes, the planning budget is one initial call, at most ten batch-repair calls and fifty singleton calls; malformed bootstrap output can use a second initial call. Prompt generation retains its existing five-scene batches and at most two singleton repairs per unresolved prompt (at most 110 prompt calls for 50 scenes). These are logical request bounds; transport transient retries are separately capped at three. Cancellation and the existing 25-minute analysis deadline can end work earlier. Normal valid requests use one planning call plus one prompt call per five scenes. No successful scenes/prompts are regenerated merely because a neighbor failed.

Worker callback retries replay the same result and claim token; they do not rerun the analyzer or create jobs. Claims are never blindly retried after a lost response. Stale/cancelled claims stop work. Permanent backend rejection of a result gets `ANALYSIS_WORKER_REQUEST`. Existing database revision/session/lease fencing and image worker behavior remain in place.

## Files

- Backend: `services/groqService.js`, `services/storyboardAnalysis.js`, `services/analysisErrors.js`, `services/generationState.js`, `workers/analysisWorker.js`, `controllers/jobController.js`.
- Frontend: `services/api.js`, `services/polling.js`. No UI components or scene fields changed.
- Tests: new `backend/test/analysisReliability.test.js`; updated `backend/test/analysisWorker.test.js`, `backend/test/planRecovery.test.js`, `backend/test/promptRecovery.test.js`, `frontend/test/polling.test.js`.

## Verification and operational limits

Offline regression coverage includes the observed 20/18, 40/36, 50/28, 50/0 and 5/0 cases; manual 1, 2, 3, 5, 8, 20, 40 and 50; short/medium/long Auto selection; schema HTTP 400; missing numbers; obsolete shapes; partial/truncated output; exact prompt length/count failures; cancellation; callback outages; lost completion responses; and preserved error categories. Mocked narratives test orchestration and validation, not live model story quality.

Restart the backend and any standalone analysis workers together before testing so pre-refactor validators cannot remain loaded. No new environment variables or dependencies are required. Live model reliability still needs an explicitly approved smoke test. Process crashes or outages beyond the callback retry window still rely on existing lease recovery and may repeat unfinished analysis; this change does not claim provider-level exactly-once execution.

No live provider requests or real database access were used. The MongoDB integration suites require an isolated local `mongod` binary; runtime downloading was disabled for verification. Do not substitute the application database URI.

Final verification: **142 backend offline tests passed**, **14 frontend tests passed**, frontend lint passed and the production build passed. The full backend test attempt also encountered **31 MongoDB setup failures** because the local test binary is missing; their integration assertions did not execute. The final two additional offline regressions passed in the subsequent complete offline run. The production build retains its existing bundle-size advisory. Git whitespace and staged credential checks are performed before the checkpoint commit.
