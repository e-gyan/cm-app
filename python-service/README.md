# CMD Python Compute Sidecar (Phase 3)

Optional FastAPI microservice powering seasonal Holt-Winters attendance forecasting, styled multi-sheet Excel (`.xlsx`) workbook exports, server-side PDF certificate rendering, and fast server-side portrait background removal.

## Quick Local Start

```bash
cd python-service
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Then configure your main Node.js app `.env`:

```env
PYTHON_SERVICE_URL=http://127.0.0.1:8000
PY_SERVICE_SECRET=replace-with-a-strong-shared-secret
```

## Deploying as a Render Sidecar

1. Create a new **Web Service** on Render pointing to this repository with **Root Directory** set to `python-service`.
2. Build Command: `pip install -r requirements.txt` (or `pip install -r requirements-full.txt` for portrait cutout and PDF rendering).
3. Start Command: `uvicorn main:app --host 0.0.0.0 --port $PORT`.
4. Add `PY_SERVICE_SECRET` to both Render services and set `PYTHON_SERVICE_URL` on your main Node.js service to the Python service's internal or HTTPS URL.

## Graceful Fallback

If `PYTHON_SERVICE_URL` is unset or the sidecar is offline, the main application automatically falls back to its built-in seasonal forecaster, CSV/browser print exports, and local Web Worker portrait cutout with zero interruption.
