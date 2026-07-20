# AutoVideo “Post-Ready Video” Implementation Design (Handoff)

## 0) Goal and success criteria
- **Goal:** User provides a short prompt + source inputs and receives a platform-ready video that typically needs **0–1 manual edits** before posting.
- **Primary KPI:** `% outputs posted without timeline edits` (target: MVP 35%+, v1 60%+, v1.5 75%+).
- **Secondary KPIs:** generation success rate, median time-to-first-draft, quality score, policy violation rate, user re-edit minutes.

---

## 1) Phased build plan (MVP -> v1 -> v1.5)

## MVP (ship fast, constrained quality)
### Scope
- Prompt-to-video pipeline for one target format (default: vertical 9:16, 30–45s).
- Inputs: script topic, brand preset, optional source assets (images/video clips).
- Automatic generation:
  1. Script outline + final script
  2. Voiceover
  3. Shot/scene plan
  4. B-roll/asset placement
  5. Auto captions
  6. Background music + loudness normalization
  7. Render and downloadable MP4
- “One-click regenerate” for full draft only (no fine-grained controls yet).

### Deliverables
- Pipeline orchestrator (job-based).
- Scene plan schema + renderer contract.
- Minimal preset system (brand colors, fonts, logo, voice).
- Basic quality gate (duration bounds, caption timing, safe content checks).
- Draft review UI (play, approve, regenerate).

### Exit criteria
- End-to-end success rate >= 90% on internal test set.
- 35%+ drafts accepted without timeline edits.
- P50 generation time <= 4 min for <=45s video.

## v1 (reduce manual edits materially)
### Scope additions
- Multi-variant generation (3 hooks/opens per request).
- Smart pacing and beat alignment (voice/music/cuts).
- Per-scene regeneration (replace one weak scene only).
- Brand-safe style locking (template + voice + caption style).
- Platform presets (TikTok/Reels/Shorts) with safe area overlays.
- Quality scoring model predicts “post-ready likelihood” and auto-picks best variant.

### Deliverables
- Variant ranking service + feature logging.
- Scene-level edit graph + partial re-render.
- Policy + copyright checks on assets/music.
- Human-feedback loop (thumbs up/down + reason tags).

### Exit criteria
- 60%+ drafts accepted without timeline edits.
- 95%+ technical pass (no caption drift >300ms, no clipping, no black frames).
- Policy violation rate <1%.

## v1.5 (near-autonomous posting prep)
### Scope additions
- Audience intent modes (educational, promo, storytime, UGC style).
- Auto A/B package: primary + backup cut + title + caption text + hashtags.
- Learned personalization from user history and prior accepted edits.
- Lightweight auto-fix pass (grammar cleanup, hook strengthening, pacing rebalance) before final render.
- “Ready-to-post package” export bundle per platform.

### Deliverables
- Personalization profile service.
- Prompt enhancer + post metadata generator.
- Continuous evaluation harness with regression alerts.

### Exit criteria
- 75%+ drafts accepted with zero timeline edits.
- Median manual edit time <= 60 seconds.
- Quality score regression alarms in place with rollback path.

---

## 2) Work breakdown structure (epics and deliverables)

## Epic A — Product UX and request intake
- A1. Request form (goal, audience, tone, platform, duration)
- A2. Brand preset management
- A3. Draft review and approve/regenerate UX
- **Deliverables:** validated input schema, approval flow, usage telemetry events

## Epic B — Content intelligence
- B1. Script generation (hook/body/CTA pattern)
- B2. Scene planner (timecoded storyboard JSON)
- B3. Caption generator + punctuation-aware timing
- **Deliverables:** script/scene/caption services with versioned contracts

## Epic C — Media generation and rendering
- C1. Voice synthesis
- C2. Asset retrieval/selection and transitions
- C3. Music selection + loudness normalization
- C4. Renderer + encoder profiles
- **Deliverables:** render pipeline, artifact store, render observability

## Epic D — Quality and safety
- D1. Technical validation (sync, clipping, duration, frame checks)
- D2. Policy moderation and copyright checks
- D3. Post-ready quality scorer and ranking
- **Deliverables:** quality gate service, rejection reasons, score dashboard

## Epic E — Orchestration and reliability
- E1. Job orchestration, retries, idempotency
- E2. Failure recovery and partial rerun
- E3. Cost/time budgets per job
- **Deliverables:** orchestrator, retry policy, SLO dashboards

## Epic F — Evaluation and learning loop
- F1. Offline benchmark dataset
- F2. Online feedback capture and labeling
- F3. Experiment framework for prompts/templates/models
- **Deliverables:** eval harness, experiment reports, release checklist inputs

---

## 3) Suggested task order and dependencies

1. **Define contracts first** (input schema, scene JSON, render manifest).  
2. Build **orchestrator skeleton** and storage abstractions.  
3. Implement linear MVP pipeline (script -> voice -> scenes -> captions -> render).  
4. Add technical quality gates before UI approval release.  
5. Add review UI and regenerate-all.  
6. Instrument metrics and feedback events.  
7. Add variant generation + ranking (v1).  
8. Add scene-level regeneration + partial render (v1).  
9. Add personalization + auto-fix + package export (v1.5).

### Dependency map (minimal)
- Contracts -> Orchestrator -> Generation services -> Renderer -> Quality gates -> Review UI -> Feedback loop -> Ranking -> Personalization
- Policy/copyright checks must gate any production rollout.

---

## 4) Test strategy (unit/integration/e2e + quality evals)

## Unit tests
- Script planner: hook structure, duration budget, CTA presence.
- Caption aligner: timestamp monotonicity, max drift, line length limits.
- Quality scorer: deterministic outputs for fixed fixtures.
- Policy filters: blocked-term and unsafe-content handling.

## Integration tests
- Service contract tests for each stage payload.
- Orchestrator retry/idempotency tests.
- Partial re-render tests for scene-level regenerate.

## End-to-end tests
- Golden-path generation from prompt to MP4.
- Failure-path tests (provider timeout, missing asset, moderation block).
- Platform compliance test pack (dimensions, duration, bitrate, safe areas).

## Quality evaluation framework (generated video)
- **Automated metrics**
  - Hook strength proxy (first 3s novelty/keyword score)
  - Audio-caption sync (median and p95 drift)
  - Scene pacing variance vs target tempo
  - Technical quality: black frames, silence gaps, clipping, bitrate/fps
  - Brand compliance: font/color/logo adherence
- **Human rubric (1–5 each)**
  - Clarity, engagement, factuality, platform-fit, post-readiness
- **Release gates**
  - No regression >5% on aggregate quality score
  - No critical policy violations on benchmark set

---

## 5) Rollout strategy (alpha/beta/prod) and risk controls

## Alpha (internal creators only)
- 20–50 users, fixed templates, strict moderation.
- Manual fallback: expose edit mode if quality gate fails.
- Daily quality triage and error taxonomy updates.

## Beta (external opt-in)
- 5–15% traffic with kill switch.
- Shadow evaluation against baseline pipeline.
- Guardrails: cost caps, generation timeout caps, abuse detection.

## Prod (broad release)
- Progressive ramp (25% -> 50% -> 100%).
- Auto rollback triggers on SLO/KPI breaches.
- On-call runbook + incident drills.

### Key risk controls
- Policy-first blocking before render publish.
- Provider redundancy for TTS/render dependencies.
- Canary model/template release strategy.
- Versioned prompts and templates with rollback IDs.

---

## 6) Definition of done per phase

## MVP DoD
- All MVP features implemented and documented.
- KPI instrumentation live.
- End-to-end + critical integration tests passing in CI.
- Alpha rollout complete with monitoring dashboards.

## v1 DoD
- Variant ranking + scene-level regen shipped.
- Acceptance-without-edit KPI >= 60% on beta cohort.
- Copyright/policy checks fully enforced.
- Runbooks updated for new failure modes.

## v1.5 DoD
- Personalization + ready-to-post package shipped.
- Acceptance-without-edit KPI >= 75% in prod sample.
- Continuous eval + regression alerting active.
- Operational handoff accepted by owning team.

---

## 7) Open decisions with recommended defaults

1. **Primary duration target?**  
   - Default: 30–45s.
2. **Default voice policy (single vs per-template)?**  
   - Default: per-brand-template locked voice.
3. **Music licensing source?**  
   - Default: approved internal/licensed catalog only.
4. **Regenerate granularity in MVP?**  
   - Default: full-draft only; scene-level starts in v1.
5. **Quality score threshold for “post-ready”?**  
   - Default: 0.78 calibrated on alpha labels.
6. **User override vs strict brand lock?**  
   - Default: strict lock in MVP; controlled overrides in v1.
7. **Fallback behavior on low confidence?**  
   - Default: auto-generate 2 alternates and pick best.
8. **Personalization data window?**  
   - Default: last 50 accepted/rejected outputs with decay.

---

## 8) Handoff checklist (agent-executable)

## Planning and contracts
- [ ] Finalize input schema (`VideoRequest`) and output schema (`VideoPackage`).
- [ ] Finalize `ScenePlan` and `RenderManifest` versioned JSON contracts.
- [ ] Define KPI event schema and dashboard queries.

## Build execution
- [ ] Implement orchestrator stages with retry + idempotency keys.
- [ ] Implement script, voice, scene, caption, music, render adapters.
- [ ] Implement quality gate service and block reasons.
- [ ] Ship review/approve/regenerate UI.
- [ ] Add variant generation/ranking (v1), then scene-level regen.
- [ ] Add personalization and post metadata package (v1.5).

## Validation
- [ ] Create fixed benchmark set (>=200 prompts across content types).
- [ ] Implement unit/integration/e2e suites and CI gates.
- [ ] Run alpha scorecard and calibrate post-ready threshold.

## Release and operations
- [ ] Configure feature flags, canary ramp, rollback triggers.
- [ ] Publish runbooks (timeouts, provider failure, policy spikes).
- [ ] Complete beta then prod readiness review with sign-off checklist.

---

## Appendix: Suggested initial API contracts

```json
VideoRequest {
  "prompt": "string",
  "platform": "tiktok|reels|shorts",
  "durationSec": 30,
  "brandPresetId": "string",
  "audience": "string",
  "tone": "educational|promo|storytime|ugc",
  "assets": [{"type":"image|video","uri":"string"}]
}
```

```json
VideoPackage {
  "videoUri": "string",
  "captionsUri": "string",
  "title": "string",
  "postCaption": "string",
  "hashtags": ["string"],
  "qualityScore": 0.0,
  "policyStatus": "pass|fail",
  "variantId": "string"
}
```
