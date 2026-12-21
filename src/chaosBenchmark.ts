import { createInitialSession, NETWORK_PROFILES } from "./sampleData";
import { MemoryPersistence } from "./storage";
import {
  applyOperation,
  computeSessionChecksum,
  createInitialCloudState,
  createOutboxOp,
  createSeededRng,
  deliverToCloudReceiver,
} from "./syncEngine";
import type {
  BenchmarkScenarioResult,
  BenchmarkSummary,
  NetworkProfile,
  OutboxOp,
  SessionState,
  TrialOutcome,
} from "./types";

interface ScenarioSpec {
  id: string;
  name: string;
  category: string;
  description: string;
  seed: number;
  trialCount: number;
  includeUndo?: boolean;
  includeBehavior?: boolean;
  includeSignature?: boolean;
  simulateReloadMidway?: boolean;
  attemptOutOfOrderSign?: boolean;
  profileDuringSession: NetworkProfile;
  profileAfterReconnect: NetworkProfile;
}

const SCENARIOS: ScenarioSpec[] = [
  {
    id: "s01_healthy_wifi",
    name: "Healthy clinic Wi-Fi (15 rapid trials)",
    category: "Baseline",
    description: "15 discrete trials tapped consecutively on normal 60ms clinic Wi-Fi.",
    seed: 101,
    trialCount: 15,
    profileDuringSession: NETWORK_PROFILES.healthy_wifi,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s02_spotty_home_lte",
    name: "Basement home-visit LTE (35% drop + 15% lost ACKs)",
    category: "Flaky Cellular",
    description: "20 trials recorded on unstable home LTE with 1.4-2.6s jitter, uplink drops, and lost HTTP 200 ACKs.",
    seed: 202,
    trialCount: 20,
    includeBehavior: true,
    profileDuringSession: NETWORK_PROFILES.spotty_home_lte,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s03_offline_session_reload",
    name: "Total offline session + browser tab reload",
    category: "Offline Recovery",
    description: "12 trials + ABC behavior logged completely offline; tablet browser reloads before signal returns.",
    seed: 303,
    trialCount: 12,
    includeBehavior: true,
    simulateReloadMidway: true,
    profileDuringSession: NETWORK_PROFILES.offline_basement,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s04_ack_drop_storm",
    name: "Lost-ACK retry storm (65% ACKs dropped after commit)",
    category: "Idempotency",
    description: "Server commits every trial, but 65% of HTTP 200 responses time out before reaching the client.",
    seed: 404,
    trialCount: 18,
    profileDuringSession: NETWORK_PROFILES.ack_drop_storm,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s05_offline_parent_signature",
    name: "End-of-session caregiver signature while offline",
    category: "Signature Handoff",
    description: "RBT hands tablet to caregiver in home driveway with zero signal to capture session signature.",
    seed: 505,
    trialCount: 8,
    includeSignature: true,
    profileDuringSession: NETWORK_PROFILES.offline_basement,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s06_cloud_run_503",
    name: "Cloud Run 503 outage during session close",
    category: "Backend Fault",
    description: "Backend returns 503 during autoscaling deploy while RBT finishes trials and collects parent signature.",
    seed: 606,
    trialCount: 10,
    includeSignature: true,
    profileDuringSession: NETWORK_PROFILES.cloud_run_503,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s07_firebase_401_expiry",
    name: "Firebase ID token expires mid-2hr session (401)",
    category: "Auth Lifecycle",
    description: "Token expires at 60m; queued operations pause on 401 and drain intact after silent token refresh.",
    seed: 707,
    trialCount: 12,
    includeSignature: true,
    profileDuringSession: NETWORK_PROFILES.auth_token_expired,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s08_causal_sign_ordering",
    name: "Causal barrier: signature arrives before earlier trials",
    category: "Causal Ordering",
    description: "Verifies SESSION_SIGNED cannot close the server session until every preceding trial seq is committed.",
    seed: 808,
    trialCount: 6,
    includeSignature: true,
    attemptOutOfOrderSign: true,
    profileDuringSession: NETWORK_PROFILES.healthy_wifi,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s09_rapid_undo_flaky",
    name: "Mis-tap + rapid Undo under spotty LTE",
    category: "UX Consistency",
    description: "RBT logs trials and immediately undoes accidental taps while LTE drops packets and ACKs.",
    seed: 909,
    trialCount: 10,
    includeUndo: true,
    profileDuringSession: NETWORK_PROFILES.spotty_home_lte,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s10_50_op_burst",
    name: "High-tempo 45-op multi-program burst",
    category: "Throughput",
    description: "Fast DTT session (45 operations across skill acquisition + behavior reduction) on degraded LTE.",
    seed: 1010,
    trialCount: 45,
    includeBehavior: true,
    profileDuringSession: NETWORK_PROFILES.spotty_home_lte,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s11_offline_sign_and_reload",
    name: "Offline caregiver signature + tablet refresh before Wi-Fi",
    category: "Durability",
    description: "Caregiver signs offline, RBT locks iPad / browser refreshes, then syncs hours later at home.",
    seed: 1111,
    trialCount: 9,
    includeSignature: true,
    simulateReloadMidway: true,
    profileDuringSession: NETWORK_PROFILES.offline_basement,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
  {
    id: "s12_mixed_ack_signature",
    name: "Lost-ACK storm on trials + caregiver signature",
    category: "End-to-End Parity",
    description: "Full session with trials, ABC event, undo, and signature under 65% lost ACKs.",
    seed: 1212,
    trialCount: 14,
    includeUndo: true,
    includeBehavior: true,
    includeSignature: true,
    profileDuringSession: NETWORK_PROFILES.ack_drop_storm,
    profileAfterReconnect: NETWORK_PROFILES.healthy_wifi,
  },
];

function buildOpsForScenario(spec: ScenarioSpec): OutboxOp[] {
  const sessionId = `bench_${spec.id}`;
  const ops: OutboxOp[] = [];
  let seq = 1;
  const outcomes: TrialOutcome[] = ["independent", "prompted", "independent", "incorrect"];
  let lastTrialId = "";

  for (let i = 0; i < spec.trialCount; i++) {
    const trialId = `${sessionId}_tr_${i + 1}`;
    lastTrialId = trialId;
    ops.push(
      createOutboxOp(sessionId, seq++, "TRIAL_RECORDED", {
        programId: "prog_attending",
        targetId: i % 2 === 0 ? "tgt_book_4m" : "tgt_circle_5m",
        trialId,
        outcome: outcomes[i % outcomes.length],
        timestamp: `2026-12-20T15:${String(Math.floor(i / 2)).padStart(2, "0")}:00.000Z`,
      })
    );
  }

  if (spec.includeUndo && lastTrialId) {
    ops.push(
      createOutboxOp(sessionId, seq++, "TRIAL_UNDONE", {
        programId: "prog_attending",
        targetId: (spec.trialCount - 1) % 2 === 0 ? "tgt_book_4m" : "tgt_circle_5m",
        trialId: lastTrialId,
      })
    );
  }

  if (spec.includeBehavior) {
    ops.push(
      createOutboxOp(sessionId, seq++, "BEHAVIOR_LOGGED", {
        event: {
          id: `${sessionId}_abc_1`,
          programId: "prog_elopement",
          timestamp: "2026-12-20T15:18:00.000Z",
          antecedent: "Transition from sensory break",
          behavior: "Bolted 8ft toward hallway",
          consequence: "Calm block, prompted 'all done'",
          durationSec: 18,
          clientOpId: `op_${sessionId}_${seq}_behavior`,
        },
      })
    );
  }

  if (spec.includeSignature) {
    const requiresMaxSeq = seq - 1;
    ops.push(
      createOutboxOp(sessionId, seq++, "SESSION_SIGNED", {
        requiresMaxSeq,
        clinicalNote: "Session completed and reviewed with caregiver.",
        signature: {
          caregiverName: "M. Ginsberg",
          relationship: "Parent / Guardian",
          signedAt: "2026-12-20T15:45:00.000Z",
          strokeCount: 4,
          dataUrlDigest: "a1b2c3d4e5f60718",
          payloadSha256: "f4a8e9c1d2b304567890abcdef1234567890abcdef1234567890abcdef123456",
          signedOffline: !spec.profileDuringSession.online,
        },
      })
    );
  }

  return ops;
}

function runNaiveSimulation(spec: ScenarioSpec, ops: OutboxOp[]) {
  const rng = createSeededRng(spec.seed);
  const initial = createInitialSession("RutGin");
  initial.sessionId = `bench_${spec.id}`;
  let clientSession: SessionState = JSON.parse(JSON.stringify(initial)) as SessionState;
  let cloud = createInitialCloudState(initial);

  let uiBlockedMs = 0;
  let opsLost = 0;
  let signatureFailed = false;
  let causalOrderViolated = false;

  // Out-of-order naive test: sends SESSION_SIGNED directly without waiting for earlier ops
  const orderedOps = spec.attemptOutOfOrderSign
    ? [ops[ops.length - 1], ...ops.slice(0, -1)]
    : ops;

  for (const op of orderedOps) {
    let succeeded = false;
    // Naive client tries once + 1 blind retry without idempotency key
    for (let attempt = 0; attempt < 2; attempt++) {
      const { nextCloud, result } = deliverToCloudReceiver(
        cloud,
        op,
        spec.profileDuringSession,
        { enforceIdempotency: false, rng }
      );
      cloud = nextCloud;
      uiBlockedMs += result.latencyMs || 450;

      if (result.ok) {
        clientSession = applyOperation(clientSession, op, "client");
        succeeded = true;
        break;
      }
      if (result.code === "CAUSAL_BARRIER_PENDING") {
        causalOrderViolated = true;
        break;
      }
    }

    if (!succeeded) {
      opsLost += 1;
      if (op.type === "SESSION_SIGNED") {
        signatureFailed = true;
      }
    }
  }

  // If browser reloads midway in naive mode, any uncommitted state is already lost
  const expectedState = ops.reduce(
    (acc, op) => applyOperation(acc, op, "server"),
    JSON.parse(JSON.stringify(initial)) as SessionState
  );
  const stateParity =
    computeSessionChecksum(cloud.session) === computeSessionChecksum(expectedState) &&
    cloud.naiveDuplicatesCreated === 0;

  return {
    uiBlockedMs,
    opsLost,
    duplicateTrialsCreated: cloud.naiveDuplicatesCreated,
    signatureFailed,
    causalOrderViolated,
    stateParity,
  };
}

async function runLocalFirstSimulation(spec: ScenarioSpec, ops: OutboxOp[]) {
  const rng = createSeededRng(spec.seed);
  const persistence = new MemoryPersistence();
  const storageKey = `bench_${spec.id}`;

  const initial = createInitialSession("RutGin");
  initial.sessionId = storageKey;
  let clientSession: SessionState = JSON.parse(JSON.stringify(initial)) as SessionState;
  let outbox: OutboxOp[] = [];
  let cloud = createInitialCloudState(initial);

  // Local-first writes commit to IndexedDB in ~1.5ms per op with zero network wait
  const uiBlockedMs = Math.round(ops.length * 1.5);
  let retriesNeeded = 0;
  let causalOrderViolated = false;

  // 1. Optimistically commit every op locally and enqueue to persistent outbox
  for (const op of ops) {
    clientSession = applyOperation(clientSession, op, "client");
    outbox.push({ ...op, status: "queued" });
  }

  await persistence.save(storageKey, {
    version: 1,
    savedAt: "2026-12-20T15:30:00.000Z",
    learnerKey: "RutGin",
    syncMode: "local_first",
    networkProfileId: spec.profileDuringSession.id,
    session: clientSession,
    outbox,
    nextSeq: ops.length + 1,
    cloud,
  });

  // 2. First sync pass under degraded/offline profile (FIFO causal order)
  for (let i = 0; i < outbox.length; i++) {
    const op = outbox[i];
    op.attempts += 1;
    const { nextCloud, result } = deliverToCloudReceiver(
      cloud,
      op,
      spec.profileDuringSession,
      { enforceIdempotency: true, rng }
    );
    cloud = nextCloud;
    if (result.ok) {
      op.status = "acked";
      op.deduplicatedOnServer = result.code === "ALREADY_APPLIED";
    } else {
      retriesNeeded += 1;
      op.status = result.code === "AUTH_EXPIRED" ? "auth_paused" : "retry_scheduled";
      op.lastError = result.detail;
      // Strict per-session FIFO causal ordering: pause drain at head-of-line failure
      // so later ops (like TRIAL_UNDONE or SESSION_SIGNED) never overtake an un-acked op.
      break;
    }
  }

  // Persist mid-flight outbox state
  await persistence.save(storageKey, {
    version: 1,
    savedAt: "2026-12-20T15:35:00.000Z",
    learnerKey: "RutGin",
    syncMode: "local_first",
    networkProfileId: spec.profileDuringSession.id,
    session: clientSession,
    outbox,
    nextSeq: ops.length + 1,
    cloud,
  });

  // 3. Optional full browser tab reload from IndexedDB persistence
  if (spec.simulateReloadMidway) {
    clientSession = createInitialSession("RutGin"); // wipe in-memory
    outbox = [];
    const hydrated = await persistence.load(storageKey);
    if (!hydrated) {
      throw new Error("Persistence hydration failed during reload test");
    }
    clientSession = hydrated.session;
    outbox = hydrated.outbox;
    cloud = hydrated.cloud;
  }

  // 4. Reconnect / auth refresh drain pass (strictly FIFO by seq)
  outbox.sort((a, b) => a.seq - b.seq);
  for (const op of outbox) {
    if (op.status === "acked") continue;
    let safety = 0;
    while (op.status !== "acked" && safety < 10) {
      safety += 1;
      op.attempts += 1;
      const { nextCloud, result } = deliverToCloudReceiver(
        cloud,
        op,
        spec.profileAfterReconnect,
        { enforceIdempotency: true, rng }
      );
      cloud = nextCloud;
      if (result.ok) {
        op.status = "acked";
        op.deduplicatedOnServer = result.code === "ALREADY_APPLIED";
      } else {
        retriesNeeded += 1;
        if (result.code === "CAUSAL_BARRIER_PENDING") {
          causalOrderViolated = true;
        }
      }
    }
  }

  const opsLost = outbox.filter((o) => o.status !== "acked").length;
  const signatureOp = outbox.find((o) => o.type === "SESSION_SIGNED");
  const signatureFailed = signatureOp ? signatureOp.status !== "acked" : false;

  const expectedState = ops.reduce(
    (acc, op) => applyOperation(acc, op, "server"),
    JSON.parse(JSON.stringify(initial)) as SessionState
  );
  const stateParity =
    computeSessionChecksum(cloud.session) === computeSessionChecksum(expectedState) &&
    computeSessionChecksum(clientSession) === computeSessionChecksum(cloud.session);

  return {
    uiBlockedMs,
    opsLost,
    duplicateTrialsCreated: cloud.naiveDuplicatesCreated,
    duplicatesBlockedByIdempotency: cloud.duplicateReplaysBlocked,
    signatureFailed,
    causalOrderViolated,
    stateParity,
    retriesNeeded,
  };
}

export async function runChaosBenchmarkSuite(): Promise<BenchmarkSummary> {
  const results: BenchmarkScenarioResult[] = [];

  for (const spec of SCENARIOS) {
    const ops = buildOpsForScenario(spec);
    const naive = runNaiveSimulation(spec, ops);
    const localFirst = await runLocalFirstSimulation(spec, ops);

    results.push({
      id: spec.id,
      name: spec.name,
      category: spec.category,
      description: spec.description,
      opsSubmitted: ops.length,
      naive,
      localFirst,
    });
  }

  const count = results.length;
  return {
    scenarios: results,
    totals: {
      naiveAvgBlockedMs: Math.round(
        results.reduce((s, r) => s + r.naive.uiBlockedMs, 0) / count
      ),
      localFirstAvgBlockedMs: Math.round(
        results.reduce((s, r) => s + r.localFirst.uiBlockedMs, 0) / count
      ),
      naiveTotalLost: results.reduce((s, r) => s + r.naive.opsLost, 0),
      localFirstTotalLost: results.reduce((s, r) => s + r.localFirst.opsLost, 0),
      naiveTotalDuplicates: results.reduce(
        (s, r) => s + r.naive.duplicateTrialsCreated,
        0
      ),
      localFirstTotalDuplicates: results.reduce(
        (s, r) => s + r.localFirst.duplicateTrialsCreated,
        0
      ),
      localFirstDuplicatesBlocked: results.reduce(
        (s, r) => s + r.localFirst.duplicatesBlockedByIdempotency,
        0
      ),
      naiveSignatureFailures: results.filter((r) => r.naive.signatureFailed).length,
      localFirstSignatureFailures: results.filter((r) => r.localFirst.signatureFailed)
        .length,
      naiveParityCount: results.filter((r) => r.naive.stateParity).length,
      localFirstParityCount: results.filter((r) => r.localFirst.stateParity).length,
    },
  };
}
