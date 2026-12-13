const { setTimeout: delay } = require('node:timers/promises');
const { AnalysisError, invalidOutput, safeDiagnostic } = require('./analysisErrors');

const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-oss-20b';

function boundedInteger(value, fallback, min, max) {
    const number = value == null || value === '' ? fallback : Number(value);
    if (!Number.isInteger(number) || number < min || number > max) throw new AnalysisError('GROQ_CONFIGURATION');
    return number;
}

function retryAfter(value) {
    if (!value) return 0;
    const seconds = Number(value);
    return Math.max(0, Number.isFinite(seconds) ? seconds * 1000 : (Date.parse(value) || 0) - Date.now());
}

async function errorBody(response) {
    // Provider errors may include the entire generated output. Bound memory and
    // inspect it privately; never attach the body to an Error or diagnostic.
    if (!response.body) return null;
    const reader = response.body.getReader();
    const chunks = []; let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 300000) { await reader.cancel(); return null; }
            chunks.push(Buffer.from(value));
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch { return null; }
}

function durationMs(value) {
    if (typeof value !== 'string' || !/^(?:\d+(?:\.\d+)?[hms])+$/.test(value)) return 0;
    return [...value.matchAll(/(\d+(?:\.\d+)?)([hms])/g)].reduce((n, m) => n + Number(m[1]) * { h: 3600000, m: 60000, s: 1000 }[m[2]], 0);
}

function rateLimit(body, headers) {
    const message = String(body?.error?.message || '').slice(0, 4000);
    const code = body?.error?.code;
    let category = 'GROQ_RATE_LIMIT';
    if (['insufficient_quota', 'quota_exceeded', 'usage_limit_reached'].includes(code)) category = 'GROQ_USAGE_LIMIT';
    else if (/\b(?:RPD|TPD)\b|(?:requests|tokens) per day/i.test(message)) category = 'GROQ_RATE_DAILY';
    else if (/\b(?:TPM|ITPM|OTPM)\b|(?:input |output )?tokens per minute/i.test(message)) category = 'GROQ_RATE_TPM';
    else if (/\bRPM\b|requests per minute/i.test(message)) category = 'GROQ_RATE_RPM';
    // Groq documents request headers as DAILY, token headers as PER MINUTE.
    else if (headers.get('x-ratelimit-remaining-requests') === '0') category = 'GROQ_RATE_DAILY';
    else if (headers.get('x-ratelimit-remaining-tokens') === '0') category = 'GROQ_RATE_TPM';
    const wait = retryAfter(headers.get('retry-after')) || (category === 'GROQ_RATE_TPM'
        ? durationMs(headers.get('x-ratelimit-reset-tokens')) : category === 'GROQ_RATE_DAILY'
            ? durationMs(headers.get('x-ratelimit-reset-requests')) : 0);
    return new AnalysisError(category, { retryable: wait > 0 && !['GROQ_RATE_DAILY', 'GROQ_USAGE_LIMIT'].includes(category), retryAfterMs: wait });
}

function retainPartial(content, onPartial) {
    if (!onPartial || typeof content !== 'string' || content.length > 250000) return;
    let value;
    try { value = JSON.parse(content); } catch { return; }
    // Only complete JSON is eligible. The transport still reports its failure;
    // only the caller's final validation can accept a fully recovered result.
    try { onPartial(value); } catch (error) {
        if (error.code !== 'GROQ_INVALID_OUTPUT') throw error;
        return safeDiagnostic(error.diagnostic);
    }
}

function providerSchemaFailure(error, status, onPartial) {
    const detail = String(error?.message || '').slice(0, 4000);
    // Explicit schema-definition errors cannot be fixed by regenerating output.
    // Check these before the provider's sometimes overlapping validation codes.
    const requestInvalid = ['invalid_json_schema', 'invalid_schema'].includes(error?.code)
        || /invalid (?:json )?schema\s*(?::|for (?:response_format|json_schema)|in (?:response_format|json_schema))|(?:response_format|json_schema).{0,80}(?:unsupported|not supported)|(?:unsupported|not supported).{0,80}(?:schema|keyword)/i.test(detail);
    const outputInvalid = ['json_validate_failed', 'json_schema_validation_failed'].includes(error?.code)
        || /generated (?:json|output).{0,100}(?:match|schema)/i.test(detail);
    if (!requestInvalid && !outputInvalid) return new AnalysisError('GROQ_REQUEST');
    const partial = requestInvalid ? undefined : retainPartial(error?.failed_generation, onPartial);
    const missing = detail.match(/missing\s+(?:required\s+)?(?:property|field)\s*:?\s*["']?([a-zA-Z][a-zA-Z0-9]*)|["']([a-zA-Z][a-zA-Z0-9]*)["']\s+is a required property/i);
    const path = detail.match(/\/(?:entities|frames)\/\d+(?:\/[a-zA-Z][a-zA-Z0-9]*|\/\d+)*/)?.[0];
    const keyword = /additionalProperties/.test(detail) ? 'additionalProperties'
        : missing || /\brequired\b/i.test(detail) ? 'required'
            : /\banyOf\b/.test(detail) ? 'anyOf' : /\$ref/.test(detail) ? '$ref'
                : /\benum\b/.test(detail) ? 'enum' : /\btype\b/.test(detail) ? 'type' : undefined;
    const diagnostic = safeDiagnostic({ ...partial,
        reason: requestInvalid ? 'PROVIDER_REQUEST_SCHEMA' : 'PROVIDER_SCHEMA', httpStatus: status,
        providerCode: error?.code, keyword,
        property: partial?.property || missing?.[1] || missing?.[2] || path?.split('/').at(-1),
        rule: partial?.rule || (missing ? 'shape' : undefined) });
    const failure = requestInvalid ? new AnalysisError('GROQ_REQUEST') : invalidOutput('PROVIDER_SCHEMA');
    failure.diagnostic = diagnostic;
    return failure;
}

// Native Node fetch keeps transport retries explicit; no hidden SDK retries.
// The provider URL is fixed so credentials cannot be redirected by user input.
function createGroqService({
    apiKey = process.env.GROQ_API_KEY,
    model = process.env.GROQ_MODEL || DEFAULT_MODEL,
    timeoutMs = process.env.GROQ_TIMEOUT_MS,
    fetchImpl = globalThis.fetch,
    sleep = (ms, signal) => delay(ms, undefined, { signal }),
    requestAttempts = 3,
    repairAttempts = 2,
    onDiagnostic = (diagnostic) => console.warn('Groq output validation failed:', JSON.stringify(diagnostic)),
} = {}) {
    const timeout = boundedInteger(timeoutMs, 90000, 1, 180000);
    boundedInteger(requestAttempts, 3, 1, 3);
    boundedInteger(repairAttempts, 2, 1, 2);
    if (!apiKey?.trim() || typeof model !== 'string' || !model.trim() || model.length > 100) throw new AnalysisError('GROQ_CONFIGURATION');
    const usage = { requests: 0, promptTokens: 0, completionTokens: 0, inputCharacters: 0, completionTokenBudget: 0, outputRepairs: 0 };

    async function send(body, signal, onPartial) {
        let rateRetries = 0;
        for (let attempt = 0; attempt < requestAttempts; attempt++) {
            signal?.throwIfAborted();
            const deadline = AbortSignal.timeout(timeout);
            try {
                usage.requests++; usage.inputCharacters += body.messages.reduce((n, m) => n + m.content.length, 0);
                usage.completionTokenBudget += body.max_completion_tokens;
                const response = await fetchImpl(ENDPOINT, {
                    method: 'POST', redirect: 'error',
                    headers: { Authorization: `Bearer ${apiKey.trim()}`, 'Content-Type': 'application/json' },
                    body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
                });
                if (!response.ok) {
                    // Never expose provider bodies, headers, prompts, or credentials in errors.
                    const status = response.status;
                    const wait = retryAfter(response.headers.get('retry-after'));
                    if (status === 400 || status === 422) {
                        const body = await errorBody(response);
                        signal?.throwIfAborted();
                        throw providerSchemaFailure(body?.error, status, onPartial);
                    }
                    if (status === 429) {
                        const limit = rateLimit(await errorBody(response), response.headers);
                        // At most one provider-directed rate retry in this request;
                        // unknown windows and daily limits stop instead of guessing.
                        if (rateRetries++ > 0) limit.retryable = false;
                        throw limit;
                    }
                    await response.body?.cancel();
                    if (status === 401 || status === 403) throw new AnalysisError('GROQ_AUTH');
                    if (status === 408 || status >= 500) throw new AnalysisError('GROQ_UNAVAILABLE', { retryable: true, retryAfterMs: wait });
                    throw new AnalysisError('GROQ_REQUEST');
                }
                let result;
                try { result = await response.json(); } catch { throw invalidOutput('RESPONSE_JSON'); }
                for (const [source, target] of [['prompt_tokens', 'promptTokens'], ['completion_tokens', 'completionTokens']]) {
                    if (Number.isSafeInteger(result.usage?.[source]) && result.usage[source] >= 0) usage[target] += result.usage[source];
                }
                signal?.throwIfAborted();
                if (!Array.isArray(result?.choices) || result.choices.length !== 1) throw invalidOutput('CHOICES_SHAPE');
                const choice = result?.choices?.[0];
                if (choice?.message?.refusal || choice?.finish_reason === 'content_filter') throw new AnalysisError('GROQ_REFUSAL');
                if (choice?.finish_reason === 'length') {
                    retainPartial(choice?.message?.content, onPartial);
                    throw invalidOutput('COMPLETION_TRUNCATED');
                }
                if (choice?.finish_reason !== 'stop') throw invalidOutput('COMPLETION_NOT_STOPPED');
                if (typeof choice?.message?.content !== 'string') throw invalidOutput('CONTENT_TYPE');
                if (!choice.message.content.length || choice.message.content.length > 250000) throw invalidOutput('CONTENT_LENGTH', { actual: choice.message.content.length, min: 1, max: 250000 });
                try { return JSON.parse(choice.message.content); } catch { throw invalidOutput('CONTENT_JSON'); }
            } catch (failure) {
                signal?.throwIfAborted();
                const error = deadline.aborted ? new AnalysisError('GROQ_TIMEOUT', { retryable: true })
                    : failure instanceof AnalysisError ? failure : new AnalysisError('GROQ_UNAVAILABLE', { retryable: true });
                // Respect long Retry-After values by ending this run, not retrying early.
                if (!error.retryable || attempt === requestAttempts - 1 || error.retryAfterMs > 60000) throw error;
                await sleep(Math.max(error.retryAfterMs, 1000 * 2 ** attempt), signal);
            }
        }
    }

    async function structured({ system, data, schema, name, maxTokens = 4000, validate, onPartial, prepareRepair }, { signal, repairAttempts: outputAttempts = repairAttempts } = {}) {
        outputAttempts = boundedInteger(outputAttempts, repairAttempts, 1, 2);
        const messages = [{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(data) }];
        // A single bounded repair retries malformed JSON, missing prompts or count errors.
        // It reuses original data rather than feeding untrusted provider text back in.
        for (let repair = 0; repair < outputAttempts; repair++) {
            try {
                const value = await send({ model, messages, temperature: 0.25, reasoning_effort: 'low',
                    max_completion_tokens: maxTokens, stream: false,
                    response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
                }, signal, onPartial);
                return validate(value);
            } catch (error) {
                if (error.code !== 'GROQ_INVALID_OUTPUT' && !error.diagnostic) throw error;
                error.diagnostic = safeDiagnostic({ ...error.diagnostic, attempt: repair + 1,
                    stage: ['storyboard_plan_v2', 'storyboard_plan_recovery_v2'].includes(name) ? 'plan' : name === 'storyboard_prompts_v2' ? 'prompts'
                        : name === 'storyboard_continuity_profiles_v1' ? 'continuity_profiles'
                            : name === 'storyboard_continuity_frames_v1' ? 'continuity_frames' : 'structured' });
                // Logging failure must not change request/repair limits or job behavior.
                try { onDiagnostic({ ...error.diagnostic }); } catch { /* diagnostics are best effort */ }
                if (error.code !== 'GROQ_INVALID_OUTPUT') throw error;
                if (repair === outputAttempts - 1) throw error;
                usage.outputRepairs++;
                // A collection validator may retain individually valid records and
                // request only unresolved slots. It supplies data, never instructions
                // from rejected provider text. The same two-attempt budget applies.
                if (prepareRepair) {
                    const next = prepareRepair(error.diagnostic);
                    if (next) { messages[1] = { role: 'user', content: JSON.stringify(next.data) }; schema = next.schema || schema; }
                }
                const instruction = prepareRepair
                    ? 'Return JSON matching the current schema and current input repair scope. Return only requested slots/scene numbers; accepted records are preserved by the server. Correct every listed issue using the original source and the schema field descriptions. Do not add scene prompts to a profile or frame response.'
                    : "Return the COMPLETE requested JSON again, correcting this failure. Use the original input's exact scene numbers and shared continuity profiles; include every required field and prompt.";
                messages.push({ role: 'user', content: `The previous result failed local validation: ${JSON.stringify(error.diagnostic)}. ${instruction} Respect all counts and text lengths. Do not include markdown or reasoning in the JSON.` });
            }
        }
    }
    return { structured, model, usage: () => ({ ...usage }) };
}

module.exports = { createGroqService, DEFAULT_MODEL, boundedInteger, retryAfter, rateLimit };
