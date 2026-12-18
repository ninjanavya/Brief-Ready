# Brief Ready

An AI-powered tool that transforms informal client project requests into structured, evidence-grounded briefs with requirement analysis, clarification questions, and deliverables checklists.

BriefReady helps freelancers, agencies, and product teams turn vague or unstructured client project requests into clear, reviewable project briefs.

## Problem Statement

Client inquiries often mix concrete requirements with subjective descriptors (such as "modern", "clean", or "fast") while leaving out critical scope details like pages, content, technology preferences, hosting, timeline, and budget. Turning these messages into actionable briefs manually is time-consuming and risks assuming unconfirmed features.

BriefReady uses Google Gemini with strict backend validation to separate what is explicitly **Confirmed** (backed by exact quotes from the client's text), what is **Unclear**, and what is **Missing**, then helps teams generate targeted follow-up questions, a grounded deliverables checklist, and an editable final brief.

## Core Features & User Workflow

1. **Paste Client Project Request**
   - Enter or paste a raw client message into the **Client Project Request** form and click **Generate Brief**.
   - The frontend verifies backend connectivity via `GET /api/health` (`Backend Connected` / `Backend Disconnected`).
2. **Requirement Extraction & Provenance Validation (`POST /api/analyze`)**
   - Preserves the original request verbatim and classifies findings into **Confirmed**, **Unclear**, and **Missing**.
   - Every **Confirmed** and **Unclear** finding includes an exact, character-for-character `supporting_quote` from the original request (rejected by the backend if not an exact substring).
   - **Missing** findings represent unprovided information and explicitly have `supporting_quote: null`.
3. **Clarification Questions (`POST /api/clarifications`)**
   - Click **Generate Clarification Questions** below the findings to generate up to 8 deduplicated, scope-prioritized (`High`, `Medium`, `Low`) questions targeting only **Unclear** and **Missing** findings.
   - If all findings are **Confirmed**, the UI notes that no clarification questions are needed.
4. **Deliverables Checklist (`POST /api/deliverables`)**
   - Click **Generate Deliverables Checklist** to build a deduplicated checklist grounded strictly in **Confirmed** requirements and necessary baseline deliverables without assuming unspecified features or technologies.
   - Items whose scope depends on **Unclear** or **Missing** information are clearly marked **Requires Confirmation**.
5. **Editable Final Project Brief**
   - Automatically assembles a structured brief with six sections: **Project Overview**, **Confirmed Requirements**, **Unclear Requirements (Unresolved)**, **Missing Information (Unresolved - Not Provided)**, **Clarification Questions**, and **Deliverables**.
   - Unresolved items are explicitly labeled, and no answers are invented for missing information.
   - Edit the brief directly in the browser, click **Sync Latest Results** if you want to re-sync after manual edits, or click **Copy Brief** to copy the current brief text to your clipboard with success/error feedback.
   - Submitting a new analysis automatically updates the final brief and clears previous manual edits, clarification questions, and deliverables.

## Technology Stack

### Frontend (`frontend/`)
- **React** (`^19.3.1`) & **React DOM** (`^19.3.1`) — JavaScript (JSX), no TypeScript
- **Vite** (`^8.4.0`) with `@vitejs/plugin-react` (`^6.3.0`) and `/api` dev proxy to `http://127.0.0.1:8000`
- **Tailwind CSS** (`^4.3.5`) via `@tailwindcss/vite` (`^4.3.5`)
- **Oxlint** (`^1.94.0`) for linting

### Backend (`backend/`)
- **Python** with **FastAPI** and **Uvicorn**
- **Pydantic** (request/response models and strict structural validation)
- **Google GenAI SDK** (`google-genai`)
- **python-dotenv** for loading environment variables from `backend/.env`

## Project Folder Structure

```text
Brief Ready/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example          # Environment variable template
│   ├── analysis.py           # /api/analyze prompt, Pydantic schemas, exact-quote validation
│   ├── clarifications.py     # /api/clarifications schemas, grounding, deduplication, cap (8)
│   ├── deliverables.py       # /api/deliverables schemas, confirmation flags, deduplication
│   ├── gemini_client.py      # Loads backend/.env and wraps google.genai.Client
│   ├── main.py               # FastAPI application and route definitions
│   └── requirements.txt      # Backend Python dependencies
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js        # Vite + Tailwind plugin + /api proxy to 127.0.0.1:8000
    └── src/
        ├── App.jsx
        ├── index.css
        ├── main.jsx
        ├── components/
        │   ├── ClarificationsSection.jsx
        │   ├── DeliverablesSection.jsx
        │   ├── FinalBriefSection.jsx
        │   └── FindingsGroup.jsx
        └── utils/
            └── buildFinalBrief.js
```

## Local Setup Instructions

Run the backend and frontend in two separate terminals from the repository root (`Brief Ready/`).

### 1. Environment Variables & Gemini API Key

1. Copy the template file `backend/.env.example` to `backend/.env`:

   **Windows (PowerShell):**
   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

   **macOS / Linux:**
   ```bash
   cp backend/.env.example backend/.env
   ```

2. Open `backend/.env` and replace the placeholder value with your own Gemini API key:
   ```env
   GEMINI_API_KEY=your_actual_gemini_api_key
   GEMINI_MODEL=gemini-2.5-flash
   ```
   - `GEMINI_API_KEY` is required for Gemini endpoints (`POST /api/analyze`, `POST /api/clarifications`, `POST /api/deliverables`).
   - `GEMINI_MODEL` is optional and defaults to `gemini-2.5-flash` if omitted.
   - **Keep secrets safe:** `backend/.env` is ignored by the root `.gitignore` (`.env`). Never commit `backend/.env` or paste real keys into source files, `README.md`, or client-side frontend code.

### 2. Backend Setup (`backend/`)

**Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

**macOS / Linux:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

The FastAPI server listens at `http://127.0.0.1:8000`.

### 3. Frontend Setup (`frontend/`)

In a second terminal:
```bash
cd frontend
npm install
npm run dev
```

The Vite development server listens at `http://127.0.0.1:5173` and proxies `/api/*` requests to `http://127.0.0.1:8000`.

Optional frontend checks:
```bash
npm run lint
npm run build
```

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Basic service health check (`{"status": "ok"}`). |
| `GET` | `/api/health` | Frontend-proxied health check (`{"status": "ok"}`). |
| `GET` | `/api/gemini/health` | Reports whether `GEMINI_API_KEY` is configured (`configured` / `unconfigured`) and the active default model, without exposing the key. |
| `POST` | `/api/analyze` | Extracts `Confirmed`, `Unclear`, and `Missing` requirements from `project_request`, preserving the request verbatim and validating exact supporting quotes. |
| `POST` | `/api/clarifications` | Generates up to 8 prioritized clarification questions grounded only in `Unclear` and `Missing` findings. |
| `POST` | `/api/deliverables` | Generates a deduplicated deliverables checklist from `project_request` and `findings`, flagging uncertain items as `Requires Confirmation`. |

## Current Limitations

- **Deployment architecture & cold starts:** Configured for deployment with the React frontend hosted on Vercel (`https://brief-ready-lovat.vercel.app`, configured via `VITE_API_BASE_URL`) and the FastAPI backend hosted on Render (`https://brief-ready-phzr.onrender.com`, configured via `render.yaml` with `CORS_ORIGINS`). Local development uses Vite's dev proxy (`127.0.0.1:5173` → `127.0.0.1:8000`). On free-tier Render instances, initial requests after idle spin-down can experience cold-start delays.
- **No persistence or accounts:** All analysis results, clarification questions, deliverables, and brief edits live in browser memory and are lost on page refresh. There is no database, history, or user authentication.
- **Clipboard-only export:** The final brief can be edited and copied to the clipboard (`Copy Brief`); PDF, Markdown, or document file downloads are not implemented.
- **External Gemini API dependency:** Analysis, clarifications, and deliverables require internet access and a valid `GEMINI_API_KEY`. Transient upstream Gemini capacity errors (such as `503 UNAVAILABLE`) or validation errors surface as `502` responses in the UI and require retrying.
- **Single-pass workflow:** Clarification answers cannot yet be fed back into the backend to re-evaluate findings automatically; unresolved updates are currently made by editing the final brief text directly.
