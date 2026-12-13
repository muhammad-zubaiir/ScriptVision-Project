# ScriptVision

ScriptVision is organized as a small full-stack project:

```text
scriptvision/
├── backend/       Express API and MongoDB models
├── frontend/      React and Vite application
├── .vscode/       VS Code tasks
└── package.json   Root development commands
```

## Run the full application

Use Node.js 24 LTS (verification used 24.22.0). Install the locked dependencies:

```powershell
Set-Location D:\ScriptVision-final
npm ci --prefix backend
npm ci --prefix frontend
```

Configure the backend environment using `backend/.env.example` as a template. Keep any existing `.env` or `.env.local` values; `.env.local` takes precedence. Set `MONGODB_URI`, `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, and `INTERNAL_JOB_TOKEN`. Use separate random secrets of at least 32 characters and keep the encryption key stable. MongoDB must be Atlas or a replica set because Phase 1 uses transactions. Never put these secrets in the frontend.

The frontend defaults to `http://localhost:5000/api`. Its optional `.env.local` can use the public settings in `frontend/.env.example`.

From this folder, run:

```powershell
npm run dev
```

This starts the backend API on port 5000 and the frontend at `http://127.0.0.1:5173`. Open the frontend URL in your browser.

Press `Ctrl+C` in the terminal to stop both development servers.

## Phase 1 verification

```powershell
npm test --prefix backend
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
```

Backend tests create temporary MongoDB replica sets; they never use your configured database. Groq responses are mocked in automated tests. The first run may download a MongoDB test binary. See [the Phase 1 report](docs/PHASE1.md) for the reliability foundation and [the Phase 2 guide](docs/PHASE2.md) for Groq analysis.

## Groq script analysis (Phase 2)

In the backend environment only, set `GROQ_API_KEY`, `GROQ_WORKER_ENABLED=true`, and the existing `INTERNAL_JOB_TOKEN`. The model defaults to `openai/gpt-oss-20b`. With those configured, `npm run dev` starts the API, its analysis worker, and the existing React frontend. Create a project, enter a script, choose Auto or 1–20 scenes, then select Generate Story. The worker analyzes the script and creates consistent image prompts; the page advances to Scene Review when the job is complete.

Agnes image generation and Cloudinary remain unimplemented. Stop at Scene Review during Phase 2 verification. No Groq key belongs in frontend environment files or `VITE_` variables. The [Phase 2 guide](docs/PHASE2.md) explains retries, worker operation, and the opt-in live smoke test.

## Google sign-in (optional)

Google sign-in uses Google Identity Services in the browser and verifies the signed ID token in the backend. Configure a **Web application OAuth client ID** in Google Cloud Console and add these authorized JavaScript origins:

- `http://localhost:5173`
- `http://127.0.0.1:5173` (if you open the app with that host)

Put the same client ID (it is not a client secret) in `backend/.env.local` as `GOOGLE_CLIENT_ID=...` and create `frontend/.env.local` containing `VITE_GOOGLE_CLIENT_ID=...`. Restart the development servers after changing environment variables. No Google client secret is used by this ID-token flow.

The frontend also supports running by itself with `npm run dev` inside `frontend/`. Run the backend by itself with `npm run dev` inside `backend/`.

