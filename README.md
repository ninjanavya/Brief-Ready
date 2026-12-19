# Brief Ready

An AI-powered tool that transforms informal client project requests into structured, evidence-grounded briefs with requirement analysis, clarification questions, and deliverables checklists.

BriefReady helps freelancers, agencies, and product teams turn vague or unstructured client project requests into clear, reviewable project briefs.

## Problem Statement

Client inquiries often mix concrete requirements with subjective descriptors (such as "modern", "clean", or "fast") while leaving out critical scope details like pages, content, technology preferences, hosting, timeline, and budget. Turning these messages into actionable briefs manually is time-consuming and risks assuming unconfirmed features.

BriefReady uses Google Gemini with strict backend validation to separate what is explicitly **Confirmed** (backed by exact quotes from the client's text), what is **Unclear**, and what is **Missing**, then helps teams generate targeted follow-up questions, a grounded deliverables checklist, and an editable final brief.

## Core Features & User Workflow

1. **Paste or Sample Client Project Request**
   - Enter or paste a raw client message into the **Client Project Request** form (or load one of 3 curated sample buttons: *Conflicting E-commerce Requirements*, *Vague Portfolio Request*, *Future Scope and Explicit Exclusion*) and click **Generate Brief**.
   - The frontend verifies backend connectivity via `GET /api/health` (`Backend Connected` / `Backend Disconnected`) and provides one-click **Retry** recovery if a request fails.
2. **Requirement Extraction, Semantic Repair & Provenance Validation (`POST /api/analyze`)**
   - Preserves the original request verbatim and classifies findings into **Confirmed**, **Unclear**, and **Missing**.
   - Every **Confirmed** and **Unclear** finding includes an exact, character-for-character `supporting_quote` from the original request; **Missing** findings require `supporting_quote: null`.
   - When Gemini output fails structural or quote checks, the backend executes at most **1** semantic repair attempt (`MAX_REPAIR_ATTEMPTS = 1`) within a shared `70.0s` budget (`MAX_ANALYSIS_WALL_TIME_SECONDS`) and deterministically revalidates the result—marking unresolved non-Missing items as `evidence_status: "unverified"` (never `Confirmed`) and excluding them from downstream generation.
3. **Interactive Evidence Highlighting & Scope Exclusions**
   - Clicking any verified **Confirmed** or **Unclear** finding's quote highlights every exact, case-sensitive occurrence in the **Original Request** box, merging repeated/overlapping spans cleanly without altering the source text.
   - **Missing** items (`supporting_quote: null`) and `unverified` findings (badged **Unverified · Manual Review**) are non-clickable; explicit scope exclusions downgraded to **Unclear** display **Explicit Exclusion · Out of Scope**.
4. **Clarification Questions (`POST /api/clarifications`)**
   - Click **Generate Clarification Questions** below the findings to generate up to 8 deduplicated, scope-prioritized (`High`, `Medium`, `Low`) questions targeting only verified **Unclear** and **Missing** findings (re-validating exact quotes against `project_request` before calling Gemini).
   - If all findings are **Confirmed**, the UI notes that no clarification questions are needed. Prior questions stay preserved on transient failures alongside an inline **Retry** action.
5. **Deliverables Checklist (`POST /api/deliverables`)**
   - Click **Generate Deliverables Checklist** to build a deduplicated checklist grounded strictly in verified **Confirmed** requirements and necessary baseline deliverables without assuming unspecified features or technologies, excluding scope exclusions and `unverified` findings.
   - Items whose scope depends on **Unclear** or **Missing** information are clearly marked **Requires Confirmation**.
6. **Editable & Exportable Final Project Brief**
   - Automatically assembles a structured Markdown brief with six sections: **Project Overview**, **Confirmed Requirements**, **Unclear Requirements (Unresolved)**, **Missing Information (Unresolved - Not Provided)**, **Clarification Questions**, and **Deliverables**.
   - Unresolved, `unverified`, and `[EXCLUDED - OUT OF SCOPE]` items are explicitly labeled, and null quotes never render as `"null"`.
   - Edit the brief directly in the browser, click **Sync Latest Results** to re-sync after manual edits, click **Copy Brief** to copy to the clipboard, or click **Download Markdown** to export the exact visible brief as a sanitized `.md` file via Blob download.
   - Submitting a new analysis automatically updates the final brief and clears previous manual edits, clarification questions, and deliverables.

## Round 3 Improvements

1. **Exact Evidence Highlighting** ([highlightQuote.js](frontend/src/utils/highlightQuote.js), [FindingsGroup.jsx](frontend/src/components/FindingsGroup.jsx), [App.jsx](frontend/src/App.jsx))
   - Clicking any verified `Confirmed` or `Unclear` finding highlights every exact, case-sensitive substring match in the verbatim `Original Request`, merging overlapping intervals cleanly without modifying source characters. `Missing` and `unverified` findings are non-clickable; explicit scope exclusions downgraded to `Unclear` carry an **Explicit Exclusion · Out of Scope** badge.
2. **Bounded Semantic Retry-and-Repair** ([analysis.py](backend/analysis.py), [gemini_client.py](backend/gemini_client.py))
   - Validates Gemini JSON deterministically against `GeminiAnalysisPayload`, exact-quote, `Missing` null-quote, future/tentative, and explicit-exclusion rules. On validation failure, `analyze_project_request()` performs at most **1** semantic repair pass (`MAX_REPAIR_ATTEMPTS = 1`) within a shared `70.0s` budget (`MAX_ANALYSIS_WALL_TIME_SECONDS`, skipping repair if `<= 3.0s` remains), then deterministically revalidates—downgrading unrepaired non-`Missing` findings to `evidence_status: "unverified"` (never `Confirmed`) and excluding them from clarifications and deliverables.
3. **18-Case Curated Evaluation Benchmark** ([cases.json](backend/evals/cases.json), [scoring.py](backend/evals/scoring.py), [run_eval.py](backend/evals/run_eval.py))
   - Author-annotated ground truth (`cases.json` v1.1) across 6 scoping categories (`Clear requirements`, `Vague requirements`, `Missing information`, `Conflicting instructions`, `Future/tentative requirements`, `Tricky/adversarial wording`), scored deterministically on concept/classification recall, `False Missing`, `Unsafe overconfirmation`, exact/null quote validity, `unverified` invariants, and explicit exclusions, while routing ambiguous matches to manual review.

*Supporting reliability and UX improvements:* transient `429`/`503` Gemini errors map to **HTTP `503`** (`Retry-After: 5`) after bounded backend retries (`50.0s` cap); synchronous in-flight locks block duplicate submissions; `Retry` buttons recover failed analysis, clarifications, and deliverables while preserving prior section results; 3 curated sample buttons preload demo requests; and **Download Markdown** exports the live edited brief as a sanitized `.md` file.

### Verified V2 Benchmark Results & Limitations

| Metric | Result (Numerator / Denominator) | Explanation |
| --- | --- | --- |
| Cases completed | `18/18` (`0` infra / `0` structural failures) | Benchmark cases returning structurally valid responses. |
| Confirmed recall | `98.80%` (`82/83`) | Expected `Confirmed` concepts matched and classified as `Confirmed` (`confirmed_recalled / expected_confirmed`). |
| Unclear recall | `93.75%` (`30/32`) | Expected `Unclear` concepts matched and classified as `Unclear` (`unclear_recalled / expected_unclear`). |
| Missing recall | `84.27%` (`75/89`) | Expected `Missing` scoping gaps recalled (`missing_recalled / expected_missing`). |
| False Missing | `0%` (`0/84`) | `Missing` outputs incorrectly flagging details explicitly supplied in `project_request` (`false_missing / actual_missing`). |
| Unsafe overconfirmation | `0%` (`0/81`) | Actual `Confirmed` outputs matching expected `Unclear`/`Missing` concepts or leaking exclusions/injections (`unsafe_over_confirmed / actual_confirmed`). |
| Exact quote validity | `100%` (`112/112`) | Verified non-`Missing` findings whose `supporting_quote` is an exact, non-whitespace substring (`verified_quote_valid / verified_quote_total`). |
| Missing null-quote validity | `100%` (`84/84`) | Actual `Missing` findings with `supporting_quote: null` (`missing_null_quote_valid / actual_missing`). |
| Manual review queue | `26` items | Ambiguous paraphrases, span overlaps, or extra unlisted `Missing` suggestions routed for human review rather than auto-scored. |

**Benchmark Caveats & Limitations:**
- **Curated benchmark & development overlap:** Ground truth was author-labelled, and the same 18 curated cases were used during iterative prompt development and unit testing (`backend/analysis.py`, `backend/tests/test_analysis.py`), so scores can overstate generalization.
- **Small sample size & imperfect `Missing` recall:** With only 18 cases (`3` per category) and a `Missing` recall of `84.27%` (`75/89`), implicit scoping gaps can still be omitted.
- **No production accuracy guarantee & manual review:** Results are from a single live run and do not guarantee production accuracy across arbitrary real-world briefs. The `26` manual review queue items require human inspection, and the saved benchmark artifact (`backend/evals/full_eval_v2.json`) does not log whether intermediate single-pass repair attempts occurred (`0` cases ended with `unverified` fallback).

### Reproduction Instructions

1. Configure `GEMINI_API_KEY` in `backend/.env` (required for live evaluation; `GEMINI_MODEL` defaults to `gemini-2.5-flash`).
2. Run offline unit suites (no Gemini calls):
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -B -m unittest discover -s tests -v
   ```
   ```powershell
   cd frontend
   node --test src/utils/*.test.js
   npm run lint
   npm run build
   ```
3. Run the 18-case live Gemini evaluation from `backend/` (uses `GEMINI_API_KEY` quota):
   ```powershell
   .\.venv\Scripts\python.exe -B evals/run_eval.py --cases evals/cases.json --output evals/full_eval_v2.json
   ```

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
├── render.yaml
├── backend/
│   ├── .env.example          # Environment variable template
│   ├── analysis.py           # /api/analyze prompt, Pydantic schemas, exact-quote & semantic repair
│   ├── clarifications.py     # /api/clarifications schemas, quote checks, deduplication, cap (8)
│   ├── deliverables.py       # /api/deliverables schemas, exclusion guards, confirmation flags
│   ├── gemini_client.py      # Gemini client wrapper, bounded backoff/jitter, timeout & 503/429 handling
│   ├── main.py               # FastAPI application, CORS, error mapping, and route definitions
│   ├── prompt_utils.py       # Per-request randomized untrusted-input delimiter helpers
│   ├── rate_limiter.py       # In-memory sliding-window per-IP (15/60s) and global (60/60s) AI rate limiting
│   ├── requirements.txt      # Backend Python dependencies
│   ├── evals/
│   │   ├── cases.json        # Curated 18-case benchmark across 6 scoping categories
│   │   ├── run_eval.py       # CLI runner calling analyze_project_request() and scoring results
│   │   └── scoring.py        # Deterministic concept, quote, exclusion, and manual-review scorer
│   └── tests/
│       ├── test_analysis.py          # Analysis validation, semantic repair, and V2 prompt tests
│       ├── test_deliverables.py      # Deliverables grounding and exclusion safeguard tests
│       ├── test_eval_scoring.py      # Offline unit tests for evaluation scoring rules
│       └── test_production_safety.py # Endpoint validation, rate limiting, and error-mapping tests
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── vite.config.js        # Vite + Tailwind plugin + /api proxy to 127.0.0.1:8000
    └── src/
        ├── App.jsx
        ├── index.css
        ├── main.jsx
        ├── components/
        │   ├── ClarificationsSection.jsx
        │   ├── ConfirmDiscardDialog.jsx
        │   ├── DeliverablesSection.jsx
        │   ├── FinalBriefSection.jsx
        │   └── FindingsGroup.jsx
        └── utils/
            ├── apiClient.js          # Request timeout, health probing, and HTTP status messaging
            ├── apiClient.test.js
            ├── buildFinalBrief.js    # Brief Markdown builder, exclusion detection & .md download
            ├── buildFinalBrief.test.js
            ├── highlightQuote.js     # Exact quote matching and overlapping-span highlighting
            ├── highlightQuote.test.js
            ├── sampleRequests.js     # Curated sample presets and shared submit/retry helpers
            ├── sampleRequests.test.js
            ├── sectionGeneration.js  # In-flight locks, epoch guards, and section retry helpers
            └── sectionGeneration.test.js
```


## Clone the Repository

Make sure Git is installed, then run:

```bash
git clone https://github.com/ninjanavya/Brief-Ready.git
cd Brief-Ready
```

After cloning, follow the Local Setup Instructions below to configure the Gemini API key and run the backend and frontend locally.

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
- **Clipboard & Markdown export only:** The final brief can be edited, copied (`Copy Brief`), or downloaded as a `.md` file (`Download Markdown`); PDF or Word document generation is not implemented.
- **External Gemini API dependency & error mapping:** Analysis, clarifications, and deliverables require internet access and a valid `GEMINI_API_KEY`. Transient upstream Gemini `429` (`RESOURCE_EXHAUSTED`) and `503` (`UNAVAILABLE`) errors fail over cleanly to **HTTP `503`** with a `Retry-After: 5` header after bounded backend retries (`50.0s` retry wall-time cap); missing API configuration returns **HTTP `503`**; upstream timeouts return **HTTP `504`**; other upstream service errors or structured output validation failures return **HTTP `502`**; exceeded rate limits return **HTTP `429`**. All three AI flows surface errors in the UI with manual **Retry** support.
- **In-memory, process-local rate limiting:** Default limits enforce **15 requests per 60 seconds** per IP and **60 requests per 60 seconds** globally shared across `/api/analyze`, `/api/clarifications`, and `/api/deliverables` (returning **HTTP `429`** with `Retry-After` when exceeded). Counters are stored in process memory, reset on process restart, and are not shared across multiple workers or instances.
- **Single-pass workflow:** Clarification answers cannot yet be fed back into the backend to re-evaluate findings automatically; unresolved updates are currently made by editing the final brief text directly.

## Future Roadmap

- **Clarification feedback loop:** Submit client answers back into analysis to resolve `Unclear` and `Missing` items automatically.
- **Persistence and project history:** Save briefs, revision snapshots, and review decisions across reloads and sessions.
- **Larger independent benchmark:** Evaluate against held-out real-world client briefs outside the 18 curated development cases.
