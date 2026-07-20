# AutoVideo MVP (TypeScript)

This repository contains a local product prototype for generating and editing creator-ready short-form videos. It includes:

- A TypeScript orchestration pipeline with quality checks.
- An engagement optimization engine that produces platform-tuned title/caption/hashtags plus scored variants.
- An API + static UI server so everything runs from one local process.

## Implemented MVP scope

- Contract parsing/validation for core payloads in `src/contracts`.
- Linear orchestration pipeline in `src/orchestrator`:
  script -> voice -> scenes -> captions -> music -> render -> quality gate.
- Mock adapters/services in `src/services` to simulate provider behavior locally.
- Quality gate rules in `src/quality` for duration, caption timing, and unsafe terms.
- Runtime config + startup health checks in `src/config` and `src/health`.
- Durable append-backed storage primitives in `src/storage`.
- Unit tests for orchestrator flow, contract validators, and quality gate behaviors.

## Run locally (product flow)

```powershell
npm install
set APP_MODE=mock
set DATA_DIR=.data\videos
npm run build
npm run start:server
```

Then open `http://localhost:4000` in a browser.

From the UI:

1. Fill **Create & Generate** fields and submit.
2. Select a generated video from the library.
3. Edit script/title/caption/hashtags/caption track and save.
4. Filter/search videos through the library controls.

API routes used by the UI are served under `/api` (for example `/api/videos/generate`).
Publish endpoints are also available:

- `POST /api/videos/:id/publish`
- `GET /api/videos/:id/publish`
- `GET /api/videos/:id/publish/:publishId`

## Build and test

```powershell
npm run build
npm test
```

## Provider runtime modes

- `PROVIDER_MODE=mock` (default): uses local deterministic mock services.
- `PROVIDER_MODE=production`: uses HTTP providers for script/voice/render stages.
- `PROVIDER_MODE=local-ffmpeg`: uses mock script/voice plus a local FFmpeg renderer that writes MP4 files to disk.
- `PROVIDER_MODE=creator-stack`: uses Gemini for script generation with local FFmpeg + Piper narration rendering.
- Optional controlled fallback: `PROVIDER_ALLOW_MOCK_FALLBACK=true` to fall back to mocks only for retriable provider failures.

Local FFmpeg mode supports:

- `RENDER_FFMPEG_PATH` (default: `ffmpeg`)
- `RENDER_OUTPUT_DIR` (default: `<repo>/renders`)
- `RENDER_NARRATION_ENGINE` (default: `piper`, set `flite` for legacy fallback)
- `RENDER_PIPER_PATH` (default: `piper`)
- `RENDER_PIPER_MODEL_PATH` (default: `<repo>\models\piper\en_US-lessac-medium.onnx`)

### Create actual MP4 videos locally

Install FFmpeg and ensure the executable is on your `PATH` (or set `RENDER_FFMPEG_PATH`).

```powershell
$env:APP_MODE="mock"
$env:DATA_DIR=".data\videos"
$env:PROVIDER_MODE="local-ffmpeg"
$env:RENDER_FFMPEG_PATH="ffmpeg"
$env:RENDER_OUTPUT_DIR=".data\renders"
$env:RENDER_NARRATION_ENGINE="piper"
$env:RENDER_PIPER_PATH="piper"
$env:RENDER_PIPER_MODEL_PATH=".\models\piper\en_US-lessac-medium.onnx"
npm run build
npm run start:server
```

Then generate a video from the UI at `http://localhost:4000`.  
Each generated MP4 includes narrated audio plus improved styled visuals (color/contrast tuning and scene cue overlays).  
Files are written to `RENDER_OUTPUT_DIR` (default `<repo>\renders`, example `.data\renders`) and exposed in Video Details as **Rendered Output** (`file:///...` URI). Use that link to open the local file.

### Run recommended free stack (Gemini + Piper + local FFmpeg)

```powershell
$env:APP_MODE="mock"
$env:DATA_DIR=".data\videos"
$env:PROVIDER_MODE="creator-stack"
$env:GEMINI_SCRIPT_PROVIDER_API_KEY="<your-gemini-key>"
$env:GEMINI_SCRIPT_PROVIDER_MODEL="gemini-flash-lite-latest"
$env:GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES="gemini-flash-lite-latest,gemini-2.0-flash-lite,gemini-2.0-flash"
$env:RENDER_FFMPEG_PATH="ffmpeg"
$env:RENDER_OUTPUT_DIR=".data\renders"
$env:RENDER_NARRATION_ENGINE="piper"
$env:RENDER_PIPER_PATH=".\tools\piper.cmd"
$env:RENDER_PIPER_MODEL_PATH=".\models\piper\en_US-lessac-medium.onnx"
npm run build
npm run start:server
```

Windows note: if `piper` is already on your `PATH`, keep `RENDER_PIPER_PATH="piper"`; otherwise set `RENDER_PIPER_PATH=".\tools\piper.cmd"` and keep `RENDER_PIPER_MODEL_PATH=".\models\piper\en_US-lessac-medium.onnx"` (or an absolute Windows path).

Production mode requires stage-specific provider settings:

- `SCRIPT_PROVIDER_BASE_URL`, `SCRIPT_PROVIDER_API_KEY`, `SCRIPT_PROVIDER_TIMEOUT_MS`, `SCRIPT_PROVIDER_RETRY_COUNT`
- `VOICE_PROVIDER_BASE_URL`, `VOICE_PROVIDER_API_KEY`, `VOICE_PROVIDER_TIMEOUT_MS`, `VOICE_PROVIDER_RETRY_COUNT`
- `RENDER_PROVIDER_BASE_URL`, `RENDER_PROVIDER_API_KEY`, `RENDER_PROVIDER_TIMEOUT_MS`, `RENDER_PROVIDER_RETRY_COUNT`

Creator-stack mode requires Gemini script settings:

- `GEMINI_SCRIPT_PROVIDER_API_KEY`, `GEMINI_SCRIPT_PROVIDER_MODEL`
- optional: `GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES` (comma-separated fallback order), `GEMINI_SCRIPT_PROVIDER_BASE_URL`, `GEMINI_SCRIPT_PROVIDER_TIMEOUT_MS`, `GEMINI_SCRIPT_PROVIDER_RETRY_COUNT`

Free-tier tip: use `GEMINI_SCRIPT_PROVIDER_MODEL="gemini-flash-lite-latest"` and `GEMINI_SCRIPT_PROVIDER_MODEL_CANDIDATES="gemini-flash-lite-latest,gemini-2.0-flash-lite,gemini-2.0-flash"`. The provider automatically retries with the next candidate when Gemini rejects a model as unavailable (for example HTTP 404 model-not-found responses).

Duration tip: choose request durations that land in the quality-gate window (about 30-45 seconds) for consistent short-form platform output.

Creator-stack local render settings:

- `RENDER_FFMPEG_PATH`, `RENDER_OUTPUT_DIR`
- `RENDER_NARRATION_ENGINE` (`piper` recommended, `flite` legacy fallback)
- `RENDER_PIPER_PATH`, `RENDER_PIPER_MODEL_PATH`

## Production integration setup

Set these required environment variables before starting the server:

- `APP_MODE=production`
- `DATA_DIR` (durable storage directory for videos/jobs/events/publish records)
- `PROVIDER_API_BASE_URL`, `PROVIDER_API_KEY`
- `PUBLISH_API_BASE_URL`, `PUBLISH_API_KEY`, `PUBLISH_CHANNEL_ID`
- `SCRIPT_PROVIDER_BASE_URL`, `SCRIPT_PROVIDER_API_KEY`
- `VOICE_PROVIDER_BASE_URL`, `VOICE_PROVIDER_API_KEY`
- `RENDER_PROVIDER_BASE_URL`, `RENDER_PROVIDER_API_KEY`

Production behavior:

- Generation records persist to append-only journals and snapshots under `DATA_DIR`.
- Jobs/events are written during generation and survive restart/reload.
- Publish attempts (success and failure) are persisted and queryable via publish history endpoints.

## Key module layout

- `src/contracts`: schema versions, contract types, and runtime validators.
- `src/services`: service contracts and mock implementations for each stage.
- `src/orchestrator`: retry/idempotency-aware pipeline coordination.
- `src/quality`: post-render quality and safety checks.
- `src/engagement`: deterministic engagement optimization with variant scoring.
- `src/server`: API + UI static host (`/api/*` + `/`).
- `ui`: desktop browser UI.
- `test`: targeted Vitest suites for MVP behavior.

## Known limitations

- Scene/caption/music stages remain local mocks in this MVP.
- Safety policy is simple term matching (not model-based moderation).
- Rendering in `mock` mode is simulated metadata; use `local-ffmpeg` mode for real encoded MP4 output.
