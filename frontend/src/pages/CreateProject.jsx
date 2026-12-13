import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PageHeader from "../components/layout/PageHeader";
import Input from "../components/common/Input";
import Textarea from "../components/common/Textarea";
import Button from "../components/common/Button";
import Alert from "../components/common/Alert";
import OptionCards from "../components/common/OptionCards";
import Stepper from "../components/common/Stepper";
import { useToast } from "../components/common/Toast";
import {
  RATIO_OPTIONS,
  STYLE_OPTIONS,
  clearDraft,
  getDraft,
  saveDraft,
  startGeneration,
} from "../services/generationService";
import { getSettings } from "../services/settingsService";
import { MAX_SCENES, validSceneCount } from "../services/generationLimits";

const MIN_SCRIPT_CHARS = 50;
const SCENE_COUNT_ERROR = `Choose Auto Scenes or a count from 1 to ${MAX_SCENES}.`;

const DEFAULT_FORM = {
  name: "",
  script: "",
  style: "cinematic",
  aspectRatio: "16:9",
  sceneCount: "auto",
};

const SAMPLE_SCRIPT = `Maya had one rule: never answer the radio after midnight.

But tonight, at 12:04, the old receiver crackled to life on its own. A voice, thin as paper, spelled out her name.

She drove to the hilltop observatory through fog, headlights carving a slow tunnel. The door was unlocked. The telescope was already aimed at a star that appeared in no chart she knew.

"You came," the voice said — from everywhere at once.

Behind her, the town's lights went out street by street, like candles being pinched. Maya gripped the microphone.

"Who is this?"

A pause, long enough to hold a whole sky.

"You," the voice said. "From a night you haven't lived yet.`;

function CreateProject() {
  const navigate = useNavigate();
  const toast = useToast();
  const requestId = useRef(crypto.randomUUID());
  const starting = useRef(false);

  // Style + ratio start from the user's Generation Defaults
  // (Settings), so every new project opens with their preferences.
  const [form, setForm] = useState(() => {
    const settings = getSettings();
    const draft = getDraft();
    return {
      ...DEFAULT_FORM,
      style: settings.defaultStyle,
      aspectRatio: settings.defaultAspectRatio,
      ...(draft || {}),
    };
  });
  const [errors, setErrors] = useState({});
  const manualCount = useRef(form.sceneCount === "auto" ? 1 : form.sceneCount);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftRestored, setDraftRestored] = useState(() => Boolean(getDraft()));

  // Auto Save (Settings → Preferences): silently persists the form
  // ~0.9s after typing stops. Clearing everything clears the draft.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!getSettings().autoSave || submitting || starting.current) return;
      if (!validSceneCount(form.sceneCount)) return;
      if (form.name.trim() || form.script.trim()) {
        saveDraft(form).catch(() => setErrors((current) => ({ ...current, form: 'Auto-save failed. Use Save Draft to retry before leaving.' })));
      } else {
        clearDraft().catch(() => setErrors((current) => ({ ...current, form: 'Could not clear the saved draft. Please retry.' })));
        setDraftRestored(false);
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [form, submitting]);

  /* ---------- field helpers ---------- */

  const setField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      form: undefined,
    }));
  };

  const setChoice = (field) => (value) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const setSceneCount = (count) => {
    if (count !== "auto") manualCount.current = count;
    setForm((current) => ({ ...current, sceneCount: count }));
    setErrors((current) => ({ ...current, form: undefined }));
  };

  const loadSample = () => {
    setForm((current) => ({ ...current, script: SAMPLE_SCRIPT }));
    setErrors((current) => ({ ...current, script: undefined }));
  };

  const discardDraft = async () => {
    try { await clearDraft(); } catch { toast.error('Could not discard the draft. Please retry.'); return; }
    setForm((current) => ({
      ...current,
      name: DEFAULT_FORM.name,
      script: DEFAULT_FORM.script,
      projectId: undefined,
    }));
    setDraftRestored(false);
    toast.info("Draft discarded.");
  };

  /* ---------- validation ---------- */

  const validate = () => {
    const next = {};
    if (!form.name.trim()) next.name = "Project name is required.";
    if (!validSceneCount(form.sceneCount)) next.form = SCENE_COUNT_ERROR;
    if (!form.script.trim())
      next.script = "Your script is required before generating.";
    else if (form.script.trim().length < MIN_SCRIPT_CHARS) {
      next.script = `Add at least ${MIN_SCRIPT_CHARS} characters so the AI has enough story to work with.`;
    }
    return next;
  };

  /* ---------- actions ---------- */

  const handleGenerate = async (event) => {
    event.preventDefault();
    if (starting.current) return;
    const next = validate();
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }

    starting.current = true;
    setSubmitting(true);
    try {
      await startGeneration({ ...form, sceneCount: form.sceneCount === "auto" ? "auto" : Number(form.sceneCount), requestId: requestId.current });
      navigate("/scene-analysis");
    } catch (error) {
      setErrors({
        form: error.message || "We couldn\u2019t start the analysis. Please try again.",
      });
    } finally {
      starting.current = false;
      setSubmitting(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!validSceneCount(form.sceneCount)) {
      setErrors((current) => ({ ...current, form: SCENE_COUNT_ERROR }));
      return;
    }
    setSavingDraft(true);
    try {
      await saveDraft(form);
      toast.success("Draft saved.");
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setSavingDraft(false);
    }
  };

  /* ---------- render ---------- */

  return (
    <div>
      <PageHeader
        title="Create a New"
        accent="Story"
        subtitle="Paste your script, choose a look, and let AI build the storyboard."
        actions={
          <Link to="/dashboard" className="btn sv-btn-ghost">
            <i className="bi bi-arrow-left me-2" aria-hidden="true"></i>
            Back to Projects
          </Link>
        }
      />

      {draftRestored && (
        <Alert
          variant="info"
          title="Draft restored."
          actionLabel="Discard draft"
          onAction={discardDraft}
          className="mb-4"
        >
          We loaded your last unsaved changes.
        </Alert>
      )}

      {errors.form && (
        <Alert variant="error" title="Something went wrong." className="mb-4">
          {errors.form}
        </Alert>
      )}

      <form onSubmit={handleGenerate} noValidate>
        <div className="row g-4">
          {/* ---------- Script column (the hero of the page) ---------- */}
          <div className="col-lg-7">
            <section className="card h-100 p-4">
              <h2 className="sv-section-title mb-4">The Script</h2>

              <Input
                label="Project Name"
                id="project-name"
                placeholder="The Last Journey"
                autoFocus
                value={form.name}
                onChange={setField("name")}
                error={errors.name}
                className="mb-4"
              />

              <div className="d-flex align-items-center justify-content-between mb-1">
                <label
                  htmlFor="project-script"
                  className="form-label sv-small fw-semibold mb-0"
                >
                  Script
                </label>
                <button
                  type="button"
                  className="sv-auth-link"
                  onClick={loadSample}
                >
                  Use a sample story
                </button>
              </div>

              <Textarea
                id="project-script"
                rows={14}
                className="sv-script-editor"
                placeholder="Paste or write your story here…"
                value={form.script}
                onChange={setField("script")}
                error={errors.script}
                showCount
              />
            </section>
          </div>

          {/* ---------- Configuration column ---------- */}
          <div className="col-lg-5">
            <section className="card h-100 p-4 d-flex flex-column">
              <h2 className="sv-section-title mb-4">Scene Settings</h2>

              <OptionCards
                name="visual-style"
                legend="Visual Style"
                options={STYLE_OPTIONS}
                value={form.style}
                onChange={setChoice("style")}
                className="mb-4"
              />

              <OptionCards
                name="aspect-ratio"
                legend="Aspect Ratio"
                options={RATIO_OPTIONS}
                value={form.aspectRatio}
                onChange={setChoice("aspectRatio")}
                columns={3}
                layout="col"
                className="mb-4"
              />

              <div className="d-flex align-items-center justify-content-between mb-2">
                <label
                  htmlFor="auto-scenes"
                  className="sv-small fw-semibold mb-0"
                >
                  Auto Scene Detection
                </label>
                <div className="form-check form-switch mb-0">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="auto-scenes"
                    checked={form.sceneCount === "auto"}
                    onChange={(event) =>
                      setSceneCount(event.target.checked ? "auto" : manualCount.current)
                    }
                    aria-label="Let the AI decide the number of scenes"
                  />
                </div>
              </div>

              <Stepper
                label="Number of Scenes"
                id="scene-count"
                value={form.sceneCount === "auto" ? "" : form.sceneCount}
                onChange={setSceneCount}
                min={1}
                max={MAX_SCENES}
                hint={
                  form.sceneCount === "auto"
                    ? "Auto is on — the AI picks 1–50 scenes from your script."
                    : "Choose 1–50 meaningful scenes for your story."
                }
                disabled={form.sceneCount === "auto"}
                className="mb-4"
              />

              <div className="sv-create-actions mt-auto">
                <Button
                  type="submit"
                  block
                  icon="bi-magic"
                  loading={submitting}
                  loadingText="Analyzing…"
                >
                  Generate Story
                </Button>
                <Button
                  variant="secondary"
                  block
                  icon="bi-save"
                  loading={savingDraft}
                  disabled={submitting}
                  loadingText="Saving…"
                  onClick={handleSaveDraft}
                >
                  Save Draft
                </Button>
              </div>
            </section>
          </div>
        </div>
      </form>
    </div>
  );
}

export default CreateProject;
