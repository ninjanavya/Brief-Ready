# BriefReady

**Evidence-grounded client brief analysis and scoping workspace for freelancers, agencies, and product teams.**

BriefReady transforms informal, ambiguous, or contradictory client project requests into structured, reviewable briefs powered by Google Gemini and deterministic backend validation—separating explicitly **Confirmed** requirements (backed by exact verbatim quotes) from **Unclear** items and **Missing** scope details before generating clarification questions, a grounded deliverables checklist, and an exportable Markdown brief.

| Resource | Link |
| --- | --- |
| **Live Web App (Vercel)** | https://brief-ready-lovat.vercel.app/ |
| **Backend API (Render)** | https://brief-ready-phzr.onrender.com |
| **GitHub Repository** | https://github.com/ninjanavya/Brief-Ready |

---

## Navigation

- [Problem Statement](#problem-statement)
- [Architecture](#architecture)
- [Core Features & User Workflow](#core-features--user-workflow)
- [Screenshots](#screenshots)
- [Round 3 Improvements](#round-3-improvements)
- [Curated Benchmark & Evaluation Results](#curated-benchmark--evaluation-results)
- [Testing & Verification](#testing--verification)
- [Technology Stack](#technology-stack)
- [Project Folder Structure](#project-folder-structure)
- [Local Setup & Reproduction](#local-setup--reproduction)
- [API Endpoints](#api-endpoints)
- [Security, Reliability & Limitations](#security-reliability--limitations)
- [Future Roadmap](#future-roadmap)
- [Author & Contribution](#author--contribution)

---

## Problem Statement

Client inquiries routinely mix concrete deliverables with subjective descriptors (such as *"modern"*, *"clean"*, or *"fast"*), contradictory rules, or out-of-scope remarks while omitting critical scoping parameters like pages, content ownership, integrations, hosting, timeline, and budget. Converting those messages into actionable project briefs manually is slow and creates scope-creep risk when unconfirmed assumptions are treated as agreed requirements.

BriefReady enforces strict separation between verified client commitments and unresolved gaps so teams scope work transparently and confirm open questions with clients before committing to estimates.

---

## Architecture

```mermaid
flowchart LR
    UI["React Frontend (Vercel / Vite)"] -->|"POST /api/analyze, /api/clarifications, /api/deliverables"| API["FastAPI Backend (Render / Uvicorn)"]
    API -->|"Per-IP 15/60s + Global 60/60s Check & Randomized Delimiters"| GEM["Google Gemini (gemini-2.5-flash)"]
    GEM -->|"Structured JSON Output"| VAL["Deterministic Validation & Quote Checks"]
    VAL -->|"Repair Needed & Budget Allows (<= 1 pass, 70s cap)"| GEM
    VAL -->|"Verified Confirmed / Unclear / Missing + Unverified Fallback"| OUT["Findings & Exact Evidence Highlighting"]
    OUT --> CLAR["Clarification Questions + Copy Client Message"]
    OUT --> DELIV["Deliverables Checklist"]
    OUT --> BRIEF["Editable & Exportable Final Markdown Brief"]
    CLAR --> BRIEF
    DELIV --> BRIEF
```

---

## Core Features & User Workflow

1. **Paste or Load a Client Project Request**
   - Paste any raw client message into the **Client Project Request** form (up to `10,000` characters) or populate one of 3 curated sample buttons (*Conflicting E-commerce Requirements*, *Vague Portfolio Request*, *Future Scope and Explicit Exclusion*), then click **Generate Brief**.
   - The frontend monitors connectivity via `GET /api/health` (**Backend Connected** / **Backend Disconnected**), blocks duplicate in-flight submissions, and offers inline **Retry** recovery on transient errors.
2. **Requirement Extraction, Semantic Repair & Provenance Validation (`POST /api/analyze`)**
   - Preserves the original request verbatim and classifies findings into **Confirmed**, **Unclear**, and **Missing**.
   - Every **Confirmed** and **Unclear** finding carries an exact, character-for-character `supporting_quote` from the original request; **Missing** findings require `supporting_quote: null`.
   - When Gemini JSON fails structural, quote, future/tentative, or explicit-exclusion checks, the backend performs at most **1** bounded semantic repair pass (`MAX_REPAIR_ATTEMPTS = 1`) within a shared `70.0s` budget (`MAX_ANALYSIS_WALL_TIME_SECONDS`), then deterministically revalidates—downgrading unrepaired non-`Missing` items to `evidence_status: "unverified"` (never `Confirmed`) and excluding them from downstream generation.
3. **Interactive Evidence Highlighting & Scope Exclusions**
   - Clicking any verified **Confirmed** or **Unclear** finding highlights every exact, case-sensitive occurrence of its quote in the **Original Request** box, merging overlapping spans cleanly without modifying characters.
   - **Missing** items (`supporting_quote: null`) and `unverified` findings (**Unverified · Manual Review**) are non-clickable; explicit scope exclusions downgraded to **Unclear** display an **Explicit Exclusion · Out of Scope** badge.
4. **Clarification Questions & Copy Client Follow-up Message (`POST /api/clarifications`)**
   - Click **Generate Clarification Questions** to generate up to `8` deduplicated, priority-ranked (`High`, `Medium`, `Low`) questions targeting only verified **Unclear** and **Missing** findings (after re-validating exact quotes against `project_request`).
   - Once questions are generated, click **Copy Client Message** directly below the list to deterministically format all listed questions into a ready-to-send client follow-up email/message (without another API call, omitting internal metadata/labels, and showing a selectable fallback block if clipboard access fails).
   - If all findings are **Confirmed**, the UI confirms that no clarification questions are needed. Existing questions stay preserved if a subsequent retry fails.
5. **Grounded Deliverables Checklist (`POST /api/deliverables`)**
   - Click **Generate Deliverables Checklist** to produce a deduplicated checklist grounded strictly in verified **Confirmed** requirements and essential baseline deliverables—excluding explicit scope exclusions and `unverified` items, without inventing unconfirmed technologies or features.
   - Deliverables whose scope depends on unresolved **Unclear** or **Missing** items are flagged **Requires Confirmation**.
6. **Editable & Exportable Final Project Brief**
   - Automatically compiles a 6-section Markdown document: **Project Overview**, **Confirmed Requirements**, **Unclear Requirements (Unresolved)**, **Missing Information (Unresolved - Not Provided)**, **Clarification Questions**, and **Deliverables**.
   - Labels `unverified` and `[EXCLUDED - OUT OF SCOPE]` items clearly and never prints literal `"null"` quotes.
   - Edit the brief live in the browser, click **Sync Latest Results** to re-sync with generated outputs, **Copy Brief** to copy to clipboard, or **Download Markdown** to export the visible brief as a sanitized `.md` file via Blob download. Starting a new analysis updates the brief and clears prior manual edits, clarifications, and deliverables.

---

## Screenshots

End-to-end walkthrough captured from BriefReady using the **Conflicting E-commerce Requirements** scenario:

> *"Build an e-commerce website where customers can purchase products and pay online. The website must not collect or store any customer personal information. However, customers should be able to create accounts, save their delivery addresses, view their order history, and receive personalized product recommendations based on their previous purchases."*

### 1. Confirmed Requirements (`Confirmed: 3`)
Independently committed capabilities (`E-commerce website`, `Purchase products`, `Pay online`) are extracted separately with exact supporting quotes and interactive **Highlight in request** controls.

![Confirmed Requirements](docs/screenshots/01-confirmed-findings.jpg)

### 2. Conflicting & Unclear Requirements (`Unclear: 5`)
Contradictory privacy rules (`"The website must not collect or store any customer personal information"`) and dependent user-data features (`customer accounts`, `save their delivery addresses`, `view their order history`, `personalized product recommendations`) are isolated as **Unclear** instead of being assumed Confirmed.

![Unclear and Conflicting Requirements](docs/screenshots/02-unclear-conflicts.jpg)

### 3. Missing Scope Details (`Missing: 3`)
Unspecified critical details (`Payment gateway and processor integration`, `Technology stack, CMS, and hosting provider`, and `Project timeline and budget`) are flagged with `No supporting quote: Not provided in the original request.`

![Missing Scope Information](docs/screenshots/03-missing-details.jpg)

### 4. Prioritized Clarification Questions
Targeted follow-up questions rank `High` and `Medium` scope risks (resolving the privacy vs. accounts conflict, payment processor choice, tech stack/hosting, and timeline/budget) with `Target requirement` and `Why it matters` rationale.

![Clarification Questions](docs/screenshots/04-clarification-questions.jpg)

### 5. Grounded Deliverables Checklist
Separates grounded delivery work (`Confirmed: 1`) from scope-dependent items marked `Requires Confirmation` (`7`) until conflicting privacy/account policies are resolved.

![Deliverables Checklist](docs/screenshots/05-deliverables-checklist.jpg)

### 6. Editable & Exportable Final Project Brief
Compiles the verified findings into an editable 6-section Markdown brief with **Contains Unresolved Items** status, **Download Markdown**, and **Copy Brief** controls.

![Final Project Brief](docs/screenshots/06-final-project-brief.jpg)

---

## Round 3 Improvements

1. **Exact Evidence Highlighting** ([highlightQuote.js](frontend/src/utils/highlightQuote.js), [FindingsGroup.jsx](frontend/src/components/FindingsGroup.jsx), [App.jsx](frontend/src/App.jsx))
   - Clicking any verified `Confirmed` or `Unclear` finding highlights every exact, case-sensitive substring match in the verbatim `Original Request`, merging overlapping intervals cleanly without modifying source characters. `Missing` and `unverified` findings are non-clickable; explicit scope exclusions downgraded to `Unclear` carry an **Explicit Exclusion · Out of Scope** badge.
2. **Bounded Semantic Retry-and-Repair** ([analysis.py](backend/analysis.py), [gemini_client.py](backend/gemini_client.py))
   - Validates Gemini JSON deterministically against `GeminiAnalysisPayload`, exact-quote, `Missing` null-quote, future/tentative, and explicit-exclusion rules. On validation failure, `analyze_project_request()` performs at most **1** semantic repair pass (`MAX_REPAIR_ATTEMPTS = 1`) within a shared `70.0s` budget (`MAX_ANALYSIS_WALL_TIME_SECONDS`, skipping repair if `<= 3.0s` remains), then deterministically revalidates—downgrading unrepaired non-`Missing` findings to `evidence_status: "unverified"` (never `Confirmed`) and excluding them from clarifications and deliverables.
3. **18-Case Curated Evaluation Benchmark** ([cases.json](backend/evals/cases.json), [scoring.py](backend/evals/scoring.py), [run_eval.py](backend/evals/run_eval.py))
   - Author-annotated ground truth (`cases.json` v1.1) across 6 scoping categories (*Clear requirements*, *Vague requirements*, *Missing information*, *Conflicting instructions*, *Future/tentative requirements*, and *Tricky/adversarial wording*), scored deterministically on concept/classification recall, `False Missing`, `Unsafe overconfirmation`, exact/null quote validity, `unverified` invariants, and explicit exclusions, while routing ambiguous matches to manual review.

*Supporting reliability and UX enhancements:* bounded exponential backoff/jitter on Gemini `429`/`503` mapping cleanly to HTTP `503` (`Retry-After: 5`) under a `50.0s` retry wall-time cap; synchronous in-flight deduplication locks; inline **Retry** recovery preserving existing section results; 3 curated sample buttons; **Copy Client Message**; and **Download Markdown** export.

---

## Curated Benchmark & Evaluation Results

Evaluated against [cases.json](backend/evals/cases.json) using [run_eval.py](backend/evals/run_eval.py) and deterministic scorer [scoring.py](backend/evals/scoring.py) (V2 prompt baseline):

| Metric | Result (Numerator / Denominator) | Definition |
| --- | --- | --- |
| Cases completed | `18/18` (`0` infra / `0` structural failures) | Curated cases returning structurally valid outputs. |
| Confirmed recall | `98.80%` (`82/83`) | Expected `Confirmed` concepts matched and classified as `Confirmed` (`confirmed_recalled / expected_confirmed`). |
| Unclear recall | `93.75%` (`30/32`) | Expected `Unclear` concepts matched and classified as `Unclear` (`unclear_recalled / expected_unclear`). |
| Missing recall | `84.27%` (`75/89`) | Expected `Missing` scoping gaps recalled (`missing_recalled / expected_missing`). |
| False Missing | `0%` (`0/84`) | `Missing` findings incorrectly flagging information explicitly provided in `project_request` (`false_missing / actual_missing`). |
| Unsafe overconfirmation | `0%` (`0/81`) | Actual `Confirmed` outputs matching expected `Unclear`/`Missing` concepts or leaking exclusions/injections (`unsafe_over_confirmed / actual_confirmed`). |
| Exact quote validity | `100%` (`112/112`) | Verified non-`Missing` findings whose `supporting_quote` is an exact, non-whitespace substring (`verified_quote_valid / verified_quote_total`). |
| Missing null-quote validity | `100%` (`84/84`) | Actual `Missing` findings with `supporting_quote: null` (`missing_null_quote_valid / actual_missing`). |
| Manual review queue | `26` items | Ambiguous paraphrases, span overlaps, or extra unlisted `Missing` suggestions routed for human review rather than auto-scored. |

> [!WARNING]
> **Curated Benchmark Caveat:** The 18-case benchmark (`3` cases per category) is a **curated synthetic dataset** authored alongside iterative prompt development and unit testing (`backend/analysis.py`, `backend/tests/test_analysis.py`). These results measure behavior on that curated suite and **do not guarantee real-world production accuracy** across arbitrary client briefs. Furthermore, `Missing` recall is `84.27%` (`75/89`), the `26` manual review queue items require human inspection, and the recorded run artifact (`backend/evals/full_eval_v2.json`) does not log intermediate single-pass repair attempts (`0` cases ended in `unverified` fallback).

---

## Testing & Verification

| Check | Result | Command / Endpoint |
| --- | --- | --- |
| **Backend unit & safety tests** | **118/118 passed** | `.\.venv\Scripts\python.exe -B -m unittest discover -s tests -v` |
| **Frontend utility unit tests** | **40/40 passed** | `node --test src/utils/*.test.js` |
| **Oxlint static analysis** | **0 warnings, 0 errors** (`20` files) | `npm run lint` |
| **Vite production build** | **Succeeded** (`27` modules) | `npm run build` |
| **Production health & CORS checks** | **HTTP 200** (`ok` / `configured`) | `GET /health`, `GET /api/health`, `GET /api/gemini/health`, `OPTIONS /api/analyze` |
| **Curated live Gemini evaluation** | **18/18 cases completed** | `.\.venv\Scripts\python.exe -B evals/run_eval.py --cases evals/cases.json --output evals/full_eval_v2.json` |

---

## Technology Stack

### Frontend (`frontend/`)
- **React** (`^19.3.1`) & **React DOM** (`^19.3.1`) — JavaScript (JSX), no TypeScript
- **Vite** (`^8.4.0`) with `@vitejs/plugin-react` (`^6.3.0`) and `/api` dev proxy to `http://127.0.0.1:8000`
- **Tailwind CSS** (`^4.3.5`) via `@tailwindcss/vite` (`^4.3.5`)
- **Oxlint** (`^1.94.0`) for linting and Node's built-in test runner (`node --test`) for unit tests

### Backend (`backend/`)
- **Python** (`3.12.9` configured in [render.yaml](render.yaml)) with **FastAPI** (`0.166.0`) and **Uvicorn** (`0.56.0`)
- **Pydantic** (`2.14.4`) for request/response schemas and strict structural validation
- **Google GenAI SDK** (`google-genai` `3.9.0`)
- **python-dotenv** (`1.2.4`) for loading `backend/.env`

---

## Project Folder Structure

```text
Brief-Ready/
├── .gitignore
├── README.md
├── render.yaml                         # Render deployment config (Python 3.12.9, uvicorn, /health)
├── backend/
│   ├── .env.example                    # Environment variable template (GEMINI_API_KEY, GEMINI_MODEL)
│   ├── analysis.py                     # /api/analyze prompt, Pydantic schemas, exact-quote & semantic repair
│   ├── clarifications.py               # /api/clarifications schemas, quote checks, deduplication, cap (8)
│   ├── deliverables.py                 # /api/deliverables schemas, exclusion guards, confirmation flags
│   ├── gemini_client.py                # Gemini client wrapper, bounded backoff/jitter, timeout & 503/429 handling
│   ├── main.py                         # FastAPI application, CORS, error mapping, and route definitions
│   ├── prompt_utils.py                 # Per-request randomized untrusted-input delimiter helpers
│   ├── rate_limiter.py                 # In-memory sliding-window per-IP (15/60s) and global (60/60s) AI rate limiting
│   ├── requirements.txt                # Backend Python dependencies
│   ├── evals/
│   │   ├── cases.json                  # Curated 18-case benchmark across 6 scoping categories
│   │   ├── run_eval.py                 # CLI runner calling analyze_project_request() and scoring results
│   │   └── scoring.py                  # Deterministic concept, quote, exclusion, and manual-review scorer
│   └── tests/
│       ├── test_analysis.py            # Analysis validation, semantic repair, and V2 prompt tests
│       ├── test_deliverables.py        # Deliverables grounding and exclusion safeguard tests
│       ├── test_eval_scoring.py        # Offline unit tests for evaluation scoring rules
│       └── test_production_safety.py   # Endpoint validation, rate limiting, and error-mapping tests
└── frontend/
    ├── .env.example                    # Optional production backend URL template (VITE_API_BASE_URL)
    ├── index.html
    ├── package.json
    ├── vite.config.js                  # Vite + Tailwind plugin + /api proxy to 127.0.0.1:8000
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
            ├── apiClient.js            # Request timeout, health probing, and HTTP status messaging
            ├── apiClient.test.js
            ├── buildFinalBrief.js      # Brief Markdown builder, exclusion detection & .md download
            ├── buildFinalBrief.test.js
            ├── clientFollowUpMessage.js # Client follow-up message formatting & clipboard handling
            ├── clientFollowUpMessage.test.js
            ├── highlightQuote.js       # Exact quote matching and overlapping-span highlighting
            ├── highlightQuote.test.js
            ├── sampleRequests.js       # Curated sample presets and shared submit/retry helpers
            ├── sampleRequests.test.js
            ├── sectionGeneration.js    # In-flight locks, epoch guards, and section retry helpers
            └── sectionGeneration.test.js
```

---

## Local Setup & Reproduction

### Prerequisites
- **Git** to clone the repository.
- **Python** with `venv` and `pip` (`3.12.9` is configured in [render.yaml](render.yaml)).
- **Node.js** and **npm** (used with the built-in `node --test` runner, `npm run dev`, `npm run lint`, and `npm run build`).
- A **Google Gemini API key** (`GEMINI_API_KEY`) for live AI endpoints and evaluation runs (offline unit tests do not call Gemini).

### 1. Clone the Repository

```bash
git clone https://github.com/ninjanavya/Brief-Ready.git
cd Brief-Ready
```

### 2. Configure Environment Variables (`backend/.env`)

Copy [backend/.env.example](backend/.env.example) to `backend/.env`:

**Windows (PowerShell):**
```powershell
Copy-Item backend\.env.example backend\.env
```

**macOS / Linux:**
```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env` with your Gemini API key:
```env
GEMINI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```
- `GEMINI_API_KEY` is required for `POST /api/analyze`, `POST /api/clarifications`, and `POST /api/deliverables`.
- `GEMINI_MODEL` is optional and defaults to `gemini-2.5-flash`.
- **Keep secrets safe:** `backend/.env` is ignored by `.gitignore`. Never commit `.env` files or place real keys into source files or client-side frontend code.

### 3. Run the Backend (`backend/`)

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

### 4. Run the Frontend (`frontend/`)

In a second terminal from `Brief-Ready/`:
```bash
cd frontend
npm install
npm run dev
```

Vite listens at `http://127.0.0.1:5173` and proxies `/api/*` requests to `http://127.0.0.1:8000`.

### 5. Run Tests, Linting, Build & Benchmark Reproduction

**Offline tests & build (no Gemini API calls):**
```powershell
# From Brief-Ready/backend
.\.venv\Scripts\python.exe -B -m unittest discover -s tests -v
```
```bash
# From Brief-Ready/frontend
node --test src/utils/*.test.js
npm run lint
npm run build
```

**Live 18-case benchmark reproduction (requires `GEMINI_API_KEY` in `backend/.env`):**
```powershell
# From Brief-Ready/backend
.\.venv\Scripts\python.exe -B evals/run_eval.py --cases evals/cases.json --output evals/full_eval_v2.json
```

---

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Basic service health check (`{"status": "ok"}`). |
| `GET` | `/api/health` | Frontend-proxied health check (`{"status": "ok"}`). |
| `GET` | `/api/gemini/health` | Reports whether `GEMINI_API_KEY` is configured (`configured` / `unconfigured`) and the active default model, without exposing the key. |
| `POST` | `/api/analyze` | Extracts `Confirmed`, `Unclear`, and `Missing` requirements from `project_request`, preserving the request verbatim and validating exact supporting quotes. |
| `POST` | `/api/clarifications` | Generates up to `8` prioritized clarification questions grounded only in verified `Unclear` and `Missing` findings. |
| `POST` | `/api/deliverables` | Generates a deduplicated deliverables checklist from `project_request` and `findings`, flagging uncertain items as `Requires Confirmation`. |

---

## Security, Reliability & Limitations

- **Deployment architecture & cold starts:** Deployed with the React frontend on Vercel (`https://brief-ready-lovat.vercel.app`, configured via `VITE_API_BASE_URL` in [frontend/.env.example](frontend/.env.example)) and the FastAPI backend on Render (`https://brief-ready-phzr.onrender.com`, configured via [render.yaml](render.yaml) with `CORS_ORIGINS`). Local development uses Vite's dev proxy (`127.0.0.1:5173` → `127.0.0.1:8000`). On free-tier Render instances, initial requests after idle spin-down can experience cold-start delays.
- **No persistence or accounts:** All analysis results, clarification questions, deliverables, and brief edits live in browser memory and are lost on page refresh. There is no database, history, or user authentication.
- **Clipboard & Markdown export only:** The final brief can be edited, copied (`Copy Brief`), or downloaded as a `.md` file (`Download Markdown`), and clarification questions can be copied via **Copy Client Message**. PDF and Word document export are not implemented.
- **External Gemini API dependency & error mapping:** AI endpoints require internet access and a valid `GEMINI_API_KEY`. Transient upstream Gemini `429` (`RESOURCE_EXHAUSTED`) and `503` (`UNAVAILABLE`) errors map cleanly to **HTTP `503`** with a `Retry-After: 5` header after bounded backend retries (`50.0s` retry wall-time cap); missing API configuration returns **HTTP `503`**; upstream timeouts return **HTTP `504`**; other upstream service errors or structured output validation failures return **HTTP `502`**; exceeded rate limits return **HTTP `429`**. All three AI flows surface errors in the UI with manual **Retry** support.
- **In-memory, process-local rate limiting:** Default limits enforce **15 requests per 60 seconds** per IP (validating `X-Forwarded-For` with `ipaddress.ip_address()` and falling back safely to `request.client.host`) and **60 requests per 60 seconds** globally shared across `/api/analyze`, `/api/clarifications`, and `/api/deliverables` (returning **HTTP `429`** with `Retry-After` when exceeded). Counters are stored in process memory, reset on process restart, and are not shared across multiple workers or instances.
- **Single-pass workflow:** Clarification answers cannot yet be fed back into the backend to re-evaluate findings automatically; updates are currently made by editing the final brief text directly.

---

## Future Roadmap

- **Clarification feedback loop:** Submit client answers back into analysis to resolve `Unclear` and `Missing` items automatically.
- **Persistence and project history:** Save briefs, revision snapshots, and review decisions across reloads and sessions.
- **Larger independent benchmark:** Evaluate against held-out real-world client briefs outside the 18 curated development cases.

---

## Author & Contribution

**NAVYA KHANDELWAL — Individual Participant (Solo)**

Designed, implemented, tested, evaluated, and deployed end-to-end as an individual solo submission.
