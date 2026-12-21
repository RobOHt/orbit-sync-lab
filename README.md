# Orbit Sync Lab

Offline-first ABA session runner, idempotent outbox chaos lab, and interactive Dual-Criteria (DC/CDC) clinical visual analysis tool, built as an independent React and TypeScript prototype inspired by Finni Health's Orbit EHR.

**Live demo: https://roboht.github.io/orbit-sync-lab/**

![Orbit Sync Lab live session runner and offline outbox](docs/uat/01-session-runner.png)

## Why I built this

While inspecting Finni Health's public surfaces (`orbit.finnihealth.com`, `/providers`, `/our-providers`, `parents.finnihealth.com/inquire`, and `/resources/clinicians/`), three concrete engineering observations stood out. Orbit itself requires a Finni Google account, so I could not test inside the live EHR, only from its public PWA shell (Service Worker + `ConnectionStatusProvider` Wi-Fi badge), the Orbit session runner UI shown on `/providers`, public RBT discussions on `r/ABA` describing sync stalls and caregiver-signature loops in client homes, and Finni's clinician Dual-Criteria / Conservative Dual-Criteria calculator page, which currently publishes a static editorial worksheet rather than an interactive graph.

In-home and school ABA sessions routinely drop Wi-Fi or LTE mid-session. If every discrete trial tap or end-of-session caregiver signature waits on a synchronous network write, the interface freezes in front of families and blind retries after dropped HTTP 200 acknowledgments create duplicate clinical trials.

This prototype explores the client-side data collection, offline caregiver signature sealing, deterministic FIFO outbox replay, and interactive DC/CDC visual analysis in the browser. It is an independent engineering prototype using fictional learner data only (no PHI) and is not affiliated with Finni Health.

## What the app does

- **Live Session Runner (Orbit-style local-first UI).** Modeled on the Orbit session ergonomics shown on `/providers` (client switcher, live elapsed timer, skill-acquisition progress bar, `Not run / Run / Custom` filters, search, discrete trial tiles `+ / P / - / Undo` with `Min: N` targets, and behavior-reduction ABC logging). Toggle between **Local-First Outbox** (writes atomically to browser IndexedDB in under 5ms with zero network blocking) and **Naive Direct Sync** (awaits live requests and reproduces the exact stalls, dropped taps, duplicate trials, and blocked caregiver signatures under degraded LTE or offline conditions).
- **Offline Caregiver Signature Sealing.** Real HTML5 Canvas signature capture (mouse and touch) that works completely offline by hashing the canonical session payload and signature stroke digest with Web Crypto SHA-256, persisting locally in IndexedDB, and enqueueing a `SESSION_SIGNED` operation behind a server-side causal barrier (`requiresMaxSeq`) so the backend never closes a session before earlier trials commit.
- **Sync Queue & Network Chaos Inspector.** Switch between six network profiles (Healthy Wi-Fi, Spotty Home-Visit LTE, Offline, Lost-ACK Retry Storm, Cloud Run 503 Outage, Expired Firebase 401 Token), arm a one-shot dropped ACK to watch `clientOpId` deduplication live, simulate a cold browser reload from IndexedDB while offline, and verify exact client-vs-server state parity using a deterministic 64-bit FNV-1a clinical checksum.
- **12-Scenario Deterministic Chaos Suite.** One-click in-browser benchmark running the exact same seeded simulation engine verified in Vitest across 12 realistic ABA home-visit failure modes, comparing Naive Direct Sync against Local-First Idempotent Outbox on UI blocking time, lost operations, duplicate trials, caregiver signature failures, and final client-server parity.
- **Interactive Dual-Criteria (DC) & Conservative Dual-Criteria (CDC) Analyzer.** Turns Finni Health's static clinician DC/CDC worksheet into an interactive single-case SVG chart wired directly to the live session runner, computing baseline mean, sample standard deviation, quarter-intersect split-middle trend, ±0.25 SD conservative shifts (higher or lower preferred), Fisher et al. (2003) critical reference counts, and one-tailed binomial tail probabilities with explicit clinical visual-analysis guardrails.

## Results (12-scenario seeded chaos suite)

Run `npm test` or click **3. 12-Scenario Chaos Suite** in the live app to reproduce every number:

| Metric | Naive Direct Sync | Local-First Idempotent Outbox |
|---|---:|---:|
| Client / Server State Parity | Fails under drops, reloads, and ACK storms | **12 / 12 MATCH** |
| Lost Clinical Operations | Drops trials & signatures on offline/503/401 | **0 lost** |
| Duplicate Trials Created | Duplicates written on lost HTTP 200 ACKs | **0 duplicates** (`clientOpId` deduped) |
| Offline Caregiver Signature Failures | Fails whenever offline, 503, or 401 | **0 failures** (SHA-256 sealed + queued) |
| Causal Order Violations | `SESSION_SIGNED` overtakes earlier trials | **0 violations** (strict FIFO + server barrier) |

## How it was tested

- **Unit & Integration Tests (`npm test`).** 10 Vitest suites in [tests/orbitSync.test.ts](tests/orbitSync.test.ts) covering lost-ACK duplicate prevention, Naive duplicate reproduction, `409 CAUSAL_BARRIER_PENDING` enforcement on out-of-order session close, Web Crypto SHA-256 offline signature sealing and persistence reload parity, bounded exponential backoff, the full 12-scenario chaos benchmark, and DC/CDC single-case math (higher-preferred, lower-preferred, strict inequality on ties, and Fisher et al. critical counts).
- **Static Type Check & Build.** Verified with `npm run typecheck` (`tsc --noEmit`) and `npm run build` (Vite production bundle).
- **Live End-to-End UAT.** Exercised directly on the live GitHub Pages deployment across offline trial logging, offline caregiver signature sealing, browser crash/reload recovery, network reconnect parity check, 12-scenario chaos benchmark execution, and live-session push into the DC/CDC chart. Screenshots are saved in [docs/uat](docs/uat).

## Run locally

```bash
npm install
npm test
npm run typecheck
npm run build
npm run dev
```

## Scope and limits

- Models client-side local-first storage (IndexedDB), idempotent sync replay, and clinical visual analysis against a deterministic in-browser Cloud Run / Firestore receiver simulator.
- Does not include real HIPAA backend storage, Firebase Auth OAuth, multi-therapist concurrent CRDT merges on the same target, or payer billing/claims pipelines.
- All learner names, session notes, and clinical figures are fictional.

## License

MIT
