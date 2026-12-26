# Outing agent

A Python service that recommends outings from a user's saved Favorite Places
using tool calling. FastAPI for the API, LangGraph for the agent, LangSmith for
tracing and evals. Anthropic and OpenAI sit behind one provider interface.

Status: deployed to Cloud Run as `favorite-places-agent`, behind a CI eval gate.
It exposes `GET /health` and `POST /recommend`. See `BUILD_LOG.md` for how it
was built and measured.

## Setup

Requires Python 3.11 or newer. Run everything from this `agent/` folder.

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -e ".[dev]"
cp .env.example .env    # then fill in the keys
```

### Firebase credentials

The service reads saved places from Firestore. It checks three options in
order, and the first non-empty one wins:

1. `FIREBASE_SERVICE_ACCOUNT_JSON`: the whole service account key as one string.
2. `FIREBASE_SERVICE_ACCOUNT_PATH`: a path to a key file. A relative path
   resolves against `agent/`, not the working directory. If it is set and the
   file is missing, the first Firestore call fails with an error naming the
   path. It does not fall back to option 3.
3. Neither set: Application Default Credentials. On Cloud Run this is the
   service's attached service account, so no key is needed. Locally, run
   `gcloud auth application-default login`. `GOOGLE_CLOUD_PROJECT` is passed
   as the project ID.

A fresh `.env` copied from `.env.example` uses option 3. `serviceAccountKey.json`
is gitignored. Firebase initializes on first use, so `/health` and the tests
need no credentials at all.

## Run

```bash
uvicorn outing_agent.api.app:app --reload --reload-dir src --port 8001
curl http://localhost:8001/health
```

Port 8001 keeps it clear of the Express backend on 8080. `--reload-dir src`
limits the file watcher to our code. Without it, the reloader also watches
`.venv/` and restarts over and over while Dropbox syncs the installed packages.

## Test

```bash
pytest
```

## Smoke run

One real request against the fixture store as `demo-user`. It needs `ANTHROPIC_API_KEY`, and it traces to LangSmith if `LANGSMITH_TRACING=true`:

```bash
python scripts/smoke.py
python scripts/smoke.py "somewhere quiet to spend a rainy afternoon"
python scripts/smoke.py --provider openai
```

The OpenAI run needs `OPENAI_API_KEY`. `LLM_PROVIDER` in `.env` picks the provider the service uses; it defaults to `anthropic`.

## Evals

The eval cases live in `evals/cases.json` (32 main cases) and
`evals/cases_holdout.json` (6 holdout cases). They run against the fixture
store, so they need model and LangSmith keys but no Firebase credentials.

```bash
python -m evals.sync_dataset --dry-run      # show what would change in LangSmith
python -m evals.sync_dataset                # upload the cases
python -m evals.run_evals                   # dry run: prints the plan only
python -m evals.run_evals --yes             # full run, both providers, paid
python -m evals.run_evals --provider anthropic --case five-stars-only --repetitions 5 --yes
python -m evals.show_runs --experiment EXPERIMENT_NAME --case five-stars-only
```

- A full or holdout run fails on any gate (`grounded`, `no_forbidden`) or any
  per-provider threshold in `evals/thresholds.json`. A targeted `--case` run
  shows thresholds but only fails on gates.
- Thresholds come from `python -m evals.thresholds --confidence 0.99
  --experiment anthropic=... --experiment openai=... --write`. They assume a
  full-size run (every main case x 3 repetitions).
- The holdout runs on request only:
  `python -m evals.sync_dataset --cases holdout` then
  `python -m evals.run_evals --cases holdout --yes`.
- The web search cases (`evals/cases_web_search.json`, 6 cases) also run on
  request only, on Claude only, with web search on whatever
  `WEB_SEARCH_ENABLED` says: `python -m evals.sync_dataset --cases web_search`
  then `python -m evals.run_evals --cases web_search --yes`. They score
  `web_search_when_live` (searched when the user asked about hours, opening or
  what's on, and not otherwise) and `cites_live_sources`. Each search is billed
  on top of tokens.

## CI and deploy

`.github/workflows/agent-ci.yml` runs on every PR, on pushes to `main` that
change `agent/` code (not Markdown) or the workflow, and on manual dispatch:

1. `pytest`.
2. `container`: builds the image and checks `/health`, a 401 without a token,
   the non-root user, and the image contents.
3. `evals` (push to `main` and manual runs): syncs the dataset and runs the
   full suite on both providers. Any gate or threshold failure stops the
   pipeline. The gate runs the main cases with web search off: the job sets
   `WEB_SEARCH_ENABLED=false`, and the runner only ever sends the web search
   tool for the `web_search` cases, so CI never pays for searches.
4. `deploy` (push to `main` only): signs in to Google Cloud through Workload
   Identity Federation (no key file; only `main` can get credentials), pushes
   the image to Artifact Registry and deploys to Cloud Run, then smoke-checks
   the live URL.

The Cloud Run service runs at most one instance, reads places from Firestore
through its own service account (Firestore read-only), and gets its Anthropic
key from Secret Manager (`anthropic-api-key`). LangSmith tracing is off in
production, because runs there read real users' notes. Production is the only
place web search is on (`WEB_SEARCH_ENABLED=true` in the deploy).

### Environment

| Variable | Default | Notes |
|---|---|---|
| `LLM_PROVIDER` | `anthropic` | or `openai` |
| `PLACES_STORE` | `fixture` | `firestore` in production |
| `RECOMMEND_LIMIT_PER_USER_PER_HOUR` | `20` | product choice, not a measured figure |
| `RECOMMEND_LIMIT_GLOBAL_PER_HOUR` | `200` | product choice, not a measured figure |
| `CHECK_REVOKED` | `false` | also reject revoked sessions |
| `CORS_ORIGINS` | the two Firebase Hosting origins | comma-separated origins the web app may call from |
| `CORS_ORIGIN_REGEX` | `http://localhost` or `127.0.0.1`, any port | for `flutter run -d chrome` |
| `WEB_SEARCH_ENABLED` | `false` | let Claude check live hours and events with Anthropic's web search tool |
| `WEB_SEARCH_MAX_USES` | `3` | searches allowed per request; product choice, not a measured figure |

### Live hours and events

With `WEB_SEARCH_ENABLED=true` and the Anthropic provider, the agent gets
Anthropic's server-side `web_search_20260318` tool (direct calls only, capped
by `WEB_SEARCH_MAX_USES`). It searches only to check saved places' hours,
whether they're open, or what's on. A recommendation keeps a live detail only
when it names a URL that a search actually returned; that detail is added to
`reason` as `... (Source: example.com)`, so the app shows it with no change,
and the sources are listed per recommendation and in a top-level `sources`.
Each search appears in `tool_calls` as `web_search` with its query. OpenAI runs
never get the tool.

### Escalation

Every answer carries `confidence` (0 to 1: how clearly the request says which
saved places would fit) and, when the service asks instead of answering, a
`clarifying_question`. The service asks when confidence is below the
provider's threshold in `src/outing_agent/confidence_thresholds.json`. A
provider missing from that file never escalates.

`POST /recommend` takes either `{"message": ...}` or
`{"clarification": {"original_message": ..., "question": ..., "answer": ...}}`,
each field up to 500 characters. A clarified request never asks again, so
there is at most one question per request.

Thresholds are picked from a full eval run with
`python -m evals.confidence_sweep --experiment anthropic=... --experiment openai=... --write`.
The rule takes the threshold that asks on the most vague requests while
asking needlessly on at most 5% of clear ones, and requires asking on at least
half of the vague ones. The 5% and the half are product choices, not measured
figures.

### Walking legs

An `itinerary` answer comes with `legs`: one per pair of consecutive stops, each with `from_place_id`, `to_place_id` and `walk_minutes`. `walk_minutes` is `null` when the walk would be longer than `MAX_WALK_MIN`, so the app can suggest transit or a ride instead. An `options` answer lists alternatives, not stops, so it has no legs.

The time is an estimate: the straight-line distance times `DETOUR_FACTOR` (1.3), at `WALK_KMH` (4.8), capped at `MAX_WALK_MIN` (30). All three live in `run.py` and are product choices, not measurements.

### Guest access and spend caps

Guests (Firebase anonymous sign-in) have full access, including
`/recommend`, so anyone can try the app without signing up. Because a new
guest uid costs nothing, the per-user limit alone doesn't cap spend. The caps
are the global hourly limit, the spend limit on the Anthropic workspace that
owns the production key, and a GCP billing budget alert.

### Rotating the Anthropic key

The production key (secret `anthropic-api-key` version 3, added 2026-12-24)
is set to never expire. To rotate it, create a new key in the same Anthropic
workspace with no expiry, then add it as a new secret version without a
trailing newline. Read it silently, one command at a time:

```bash
read -s "KEY?New Anthropic key: "; echo
printf '%s' "$KEY" | gcloud secrets versions add anthropic-api-key --data-file=-
unset KEY
gcloud run services update favorite-places-agent --region us-central1 --update-secrets ANTHROPIC_API_KEY=anthropic-api-key:latest
```

Then disable the old secret version and delete the old key in the Anthropic
console.

## Layout

```
agent/
├── src/outing_agent/
│   ├── api/          FastAPI app and routes
│   ├── graph/        LangGraph graph and state
│   ├── tools/        tools the agent can call
│   ├── providers/    Anthropic and OpenAI behind one interface
│   └── config.py     provider, models, limits, confidence thresholds file
├── tests/
├── evals/
└── docs/
```
