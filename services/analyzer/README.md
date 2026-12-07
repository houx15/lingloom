# Analyzer service

The analyzer exposes a local FastAPI service for Japanese, Spanish, and French token annotations and grammar-point detection.

## Run locally

From the repository root:

```sh
python3.12 -m venv services/analyzer/.venv
source services/analyzer/.venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r services/analyzer/requirements.txt
uvicorn app.main:app --app-dir services/analyzer --reload
```

`ANALYZER_TOKEN` is optional. When set, send it as a bearer token to `POST /analyze`; `GET /health` remains public.

```sh
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8000/analyze \
  -H 'content-type: application/json' \
  -d '{"lang":"ja","sentences":["今日はコーヒーを飲みます。"]}'
```

The first startup loads SudachiPy and both spaCy language models into memory. Grammar point data is in `content/<lang>/grammar_points.json`; tests and sample sentences are under `services/analyzer/tests/` and `lib/content/`.

## Test

```sh
python -m pytest services/analyzer
```

All grammar fixture sentences are prototypes and require native-speaker review before they are used as learning content.
