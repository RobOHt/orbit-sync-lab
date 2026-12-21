import type {
  AbcEvent,
  CaregiverSignature,
  CloudLedgerEvent,
  CloudReceiverState,
  NetworkProfile,
  OutboxOp,
  OutboxOpPayloadMap,
  OutboxOpType,
  SessionState,
  TrialOutcome,
} from "./types";

export function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible chaos tests and benchmarks.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Canonical deterministic FNV-1a 64-bit hex checksum of session clinical state
 * (programs, targets, trial outcomes, ABC events, clinical note, signature digest).
 * Used to prove 100% client-server clinical state parity after chaotic networks.
 */
export function computeSessionChecksum(session: SessionState): string {
  const canonical = {
    sessionId: session.sessionId,
    clientAlias: session.clientAlias,
    status: session.status === "signed_pending_sync" || session.status === "signed_synced" ? "signed" : "active",
    clinicalNote: session.clinicalNote,
    signatureSha: session.signature?.payloadSha256 ?? null,
    programs: session.programs.map((p) => ({
      id: p.id,
      behaviorCount: p.behaviorCount,
      targets: p.targets.map((t) => ({
        id: t.id,
        trials: t.trials.map((tr) => ({ id: tr.id, outcome: tr.outcome })),
      })),
    })),
    abcEvents: session.abcEvents.map((e) => ({
      id: e.id,
      programId: e.programId,
      antecedent: e.antecedent,
      behavior: e.behavior,
      consequence: e.consequence,
      durationSec: e.durationSec,
    })),
  };

  const str = JSON.stringify(canonical);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < str.length; i++) {
    hash ^= BigInt(str.charCodeAt(i));
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

/**
 * Computes a SHA-256 hex digest using Web Crypto when available, with a
 * deterministic pure-JS fallback for environments without subtle crypto.
 */
export async function sha256Hex(input: string): Promise<string> {
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback deterministic 64-hex hash
  let h1 = 0x6a09e667n;
  let h2 = 0xbb67ae85n;
  let h3 = 0x3c6ef372n;
  let h4 = 0xa54ff53an;
  for (let i = 0; i < input.length; i++) {
    const c = BigInt(input.charCodeAt(i));
    h1 = ((h1 ^ c) * 0x100000001b3n) & 0xffffffffffffffffn;
    h2 = ((h2 + c + h1) * 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
    h3 = ((h3 ^ (h2 >> 11n)) + c) & 0xffffffffffffffffn;
    h4 = ((h4 * 31n) ^ h3 ^ c) & 0xffffffffffffffffn;
  }
  return (
    h1.toString(16).padStart(16, "0") +
    h2.toString(16).padStart(16, "0") +
    h3.toString(16).padStart(16, "0") +
    h4.toString(16).padStart(16, "0")
  );
}

/**
 * Pure deterministic reducer applied identically on both client optimistic state
 * and simulated Cloud Run / Firestore server state.
 */
export function applyOperation(
  session: SessionState,
  op: OutboxOp,
  context: "client" | "server",
  allowNaiveDuplicate = false
): SessionState {
  const next = deepClone(session);
  next.lastUpdatedSeq = Math.max(next.lastUpdatedSeq, op.seq);

  switch (op.type) {
    case "TRIAL_RECORDED": {
      const p = op.payload as OutboxOpPayloadMap["TRIAL_RECORDED"];
      const prog = next.programs.find((pr) => pr.id === p.programId);
      const tgt = prog?.targets.find((t) => t.id === p.targetId);
      if (tgt) {
        const exists = tgt.trials.some((tr) => tr.id === p.trialId);
        if (!exists || allowNaiveDuplicate) {
          tgt.trials.push({
            id: exists ? `${p.trialId}_dup_${tgt.trials.length}` : p.trialId,
            outcome: p.outcome,
            timestamp: p.timestamp,
            clientOpId: op.clientOpId,
          });
        }
        if (prog) prog.lastRunLabel = "today";
      }
      break;
    }

    case "TRIAL_UNDONE": {
      const p = op.payload as OutboxOpPayloadMap["TRIAL_UNDONE"];
      const prog = next.programs.find((pr) => pr.id === p.programId);
      const tgt = prog?.targets.find((t) => t.id === p.targetId);
      if (tgt) {
        tgt.trials = tgt.trials.filter((tr) => tr.id !== p.trialId);
      }
      break;
    }

    case "BEHAVIOR_LOGGED": {
      const p = op.payload as OutboxOpPayloadMap["BEHAVIOR_LOGGED"];
      const prog = next.programs.find((pr) => pr.id === p.event.programId);
      const exists = next.abcEvents.some((e) => e.id === p.event.id);
      if (!exists || allowNaiveDuplicate) {
        next.abcEvents.unshift({
          ...p.event,
          id: exists ? `${p.event.id}_dup_${next.abcEvents.length}` : p.event.id,
        });
        if (prog) {
          prog.behaviorCount += 1;
          prog.lastRunLabel = "today";
        }
      }
      break;
    }

    case "NOTE_UPDATED": {
      const p = op.payload as OutboxOpPayloadMap["NOTE_UPDATED"];
      next.clinicalNote = p.clinicalNote;
      break;
    }

    case "SESSION_SIGNED": {
      const p = op.payload as OutboxOpPayloadMap["SESSION_SIGNED"];
      next.clinicalNote = p.clinicalNote;
      next.signature = deepClone(p.signature);
      next.status = context === "server" ? "signed_synced" : "signed_pending_sync";
      break;
    }
  }

  return next;
}

export function createInitialCloudState(initialSession: SessionState): CloudReceiverState {
  return {
    session: deepClone(initialSession),
    acceptedOpIds: [],
    highestSeqApplied: 0,
    duplicateReplaysBlocked: 0,
    naiveDuplicatesCreated: 0,
    causalViolationsBlocked: 0,
    totalWritesCommitted: 0,
    ledger: [],
  };
}

export interface ServerDeliveryResult {
  ok: boolean;
  httpStatus: 200 | 401 | 409 | 503 | 0;
  code:
    | "COMMITTED"
    | "ALREADY_APPLIED"
    | "AUTH_EXPIRED"
    | "CAUSAL_BARRIER_PENDING"
    | "SERVICE_UNAVAILABLE"
    | "NETWORK_DROP"
    | "ACK_TIMEOUT";
  latencyMs: number;
  detail: string;
}

export interface DeliveryOptions {
  enforceIdempotency: boolean;
  forceDropNextAck?: boolean;
  rng?: () => number;
}

/**
 * Simulates transmitting one operation over the chosen network profile to the
 * simulated Firebase / Cloud Run backend receiver.
 */
export function deliverToCloudReceiver(
  cloud: CloudReceiverState,
  op: OutboxOp,
  profile: NetworkProfile,
  options: DeliveryOptions
): { nextCloud: CloudReceiverState; result: ServerDeliveryResult } {
  const rng = options.rng ?? Math.random;
  const nextCloud = deepClone(cloud);
  const now = new Date().toISOString();

  const latencyMs = profile.online
    ? Math.round(
        profile.minLatencyMs + rng() * (profile.maxLatencyMs - profile.minLatencyMs)
      )
    : 0;

  const pushLedger = (
    outcome: CloudLedgerEvent["outcome"],
    detail: string
  ) => {
    nextCloud.ledger.unshift({
      id: `led_${Date.now()}_${Math.floor(rng() * 1e6)}`,
      timestamp: now,
      clientOpId: op.clientOpId,
      seq: op.seq,
      opType: op.type,
      outcome,
      detail,
    });
    if (nextCloud.ledger.length > 80) {
      nextCloud.ledger = nextCloud.ledger.slice(0, 80);
    }
  };

  // 1. Offline or uplink packet drop before reaching server
  if (!profile.online || rng() < profile.requestDropRate) {
    const detail = !profile.online
      ? "Device offline — request never left tablet."
      : "Uplink packet lost in transit before reaching Cloud Run.";
    pushLedger("DROPPED_IN_TRANSIT", detail);
    return {
      nextCloud,
      result: {
        ok: false,
        httpStatus: 0,
        code: "NETWORK_DROP",
        latencyMs: profile.online ? Math.max(latencyMs, 900) : 0,
        detail,
      },
    };
  }

  // 2. Expired Firebase ID token
  if (profile.authExpired) {
    const detail = "401 Unauthorized: Firebase ID token expired (>60m session).";
    pushLedger("REJECTED_401", detail);
    return {
      nextCloud,
      result: {
        ok: false,
        httpStatus: 401,
        code: "AUTH_EXPIRED",
        latencyMs,
        detail,
      },
    };
  }

  // 3. Backend 503 outage
  if (rng() < profile.http503Rate) {
    const detail = "503 Service Unavailable: Cloud Run revision scaling / cold start.";
    pushLedger("REJECTED_503", detail);
    return {
      nextCloud,
      result: {
        ok: false,
        httpStatus: 503,
        code: "SERVICE_UNAVAILABLE",
        latencyMs,
        detail,
      },
    };
  }

  // 4. Causal ordering barrier on SESSION_SIGNED
  if (op.type === "SESSION_SIGNED") {
    const payload = op.payload as OutboxOpPayloadMap["SESSION_SIGNED"];
    if (nextCloud.highestSeqApplied < payload.requiresMaxSeq) {
      nextCloud.causalViolationsBlocked += 1;
      const detail = `409 Causal Barrier: SESSION_SIGNED requires seq ${payload.requiresMaxSeq}, server at seq ${nextCloud.highestSeqApplied}.`;
      pushLedger("REJECTED_CAUSAL_BARRIER", detail);
      return {
        nextCloud,
        result: {
          ok: false,
          httpStatus: 409,
          code: "CAUSAL_BARRIER_PENDING",
          latencyMs,
          detail,
        },
      };
    }
  }

  // 5. Idempotency check (Firestore / Cloud Run acceptedOpIds set)
  const alreadyAccepted = nextCloud.acceptedOpIds.includes(op.clientOpId);
  if (alreadyAccepted && options.enforceIdempotency) {
    nextCloud.duplicateReplaysBlocked += 1;
    const detail = `200 Idempotent ACK: ${op.clientOpId} already committed; skipped duplicate write.`;
    pushLedger("DEDUPLICATED_ACK", detail);
    return {
      nextCloud,
      result: {
        ok: true,
        httpStatus: 200,
        code: "ALREADY_APPLIED",
        latencyMs,
        detail,
      },
    };
  }

  // 6. Commit write to server state
  const isNaiveDup = alreadyAccepted && !options.enforceIdempotency;
  nextCloud.session = applyOperation(nextCloud.session, op, "server", isNaiveDup);
  if (!alreadyAccepted) {
    nextCloud.acceptedOpIds.push(op.clientOpId);
  }
  nextCloud.highestSeqApplied = Math.max(nextCloud.highestSeqApplied, op.seq);
  nextCloud.totalWritesCommitted += 1;

  if (isNaiveDup) {
    nextCloud.naiveDuplicatesCreated += 1;
    pushLedger(
      "DUPLICATE_CREATED_NAIVE",
      `Duplicate write created on retry without idempotency key (${op.type}).`
    );
  } else {
    pushLedger(
      "COMMITTED",
      `Committed seq #${op.seq} (${op.type}) to simulated Firestore ledger.`
    );
  }

  // 7. ACK drop AFTER server commit (tests duplicate replay safety!)
  if (options.forceDropNextAck || rng() < profile.ackDropRate) {
    const detail =
      "Server committed write, but HTTP 200 ACK dropped on spotty LTE before reaching tablet.";
    pushLedger("ACK_LOST_AFTER_COMMIT", detail);
    return {
      nextCloud,
      result: {
        ok: false,
        httpStatus: 0,
        code: "ACK_TIMEOUT",
        latencyMs: latencyMs + 1200,
        detail,
      },
    };
  }

  return {
    nextCloud,
    result: {
      ok: true,
      httpStatus: 200,
      code: "COMMITTED",
      latencyMs,
      detail: `Committed seq #${op.seq} in ${latencyMs}ms.`,
    },
  };
}

/**
 * Exponential backoff with bounded cap (ms): 600, 1200, 2400, 4800, 8000...
 */
export function computeBackoffMs(attempts: number): number {
  const base = 600 * 2 ** Math.max(0, attempts - 1);
  return Math.min(8000, base);
}

/**
 * Helper to create a new deterministic OutboxOp.
 */
export function createOutboxOp<T extends OutboxOpType>(
  sessionId: string,
  seq: number,
  type: T,
  payload: OutboxOpPayloadMap[T],
  clientOpId?: string
): OutboxOp<T> {
  return {
    clientOpId: clientOpId ?? `op_${sessionId}_${seq}_${type.toLowerCase()}`,
    sessionId,
    seq,
    type,
    payload,
    createdAt: new Date().toISOString(),
    status: "queued",
    attempts: 0,
    lastError: null,
    nextRetryAt: null,
    ackedAt: null,
  };
}

/**
 * Computes overall skill-acquisition summary metrics for a session.
 */
export function computeSessionStats(session: SessionState): {
  skillProgramsTotal: number;
  skillProgramsRun: number;
  completionPct: number;
  totalTrials: number;
  independentTrials: number;
  independentPct: number;
  totalBehaviors: number;
} {
  const skillPrograms = session.programs.filter(
    (p) => p.category === "skill_acquisition"
  );
  const skillProgramsRun = skillPrograms.filter((p) =>
    p.targets.some((t) => t.trials.length > 0)
  ).length;
  const completionPct =
    skillPrograms.length === 0
      ? 0
      : Math.round((skillProgramsRun / skillPrograms.length) * 100);

  let totalTrials = 0;
  let independentTrials = 0;
  for (const p of skillPrograms) {
    for (const t of p.targets) {
      totalTrials += t.trials.length;
      independentTrials += t.trials.filter(
        (tr) => tr.outcome === "independent"
      ).length;
    }
  }

  const independentPct =
    totalTrials === 0 ? 0 : Math.round((independentTrials / totalTrials) * 100);

  const totalBehaviors = session.programs
    .filter((p) => p.category === "behavior_reduction")
    .reduce((acc, p) => acc + p.behaviorCount, 0);

  return {
    skillProgramsTotal: skillPrograms.length,
    skillProgramsRun,
    completionPct,
    totalTrials,
    independentTrials,
    independentPct,
    totalBehaviors,
  };
}

/**
 * Builds canonical signed payload digest for caregiver signature verification.
 */
export async function sealCaregiverSignature(
  session: SessionState,
  caregiverName: string,
  relationship: string,
  strokeCount: number,
  signatureDataUrl: string,
  signedOffline: boolean
): Promise<CaregiverSignature> {
  const signedAt = new Date().toISOString();
  const dataUrlDigest = (await sha256Hex(signatureDataUrl || "empty")).slice(0, 16);
  const sessionChecksum = computeSessionChecksum(session);
  const canonicalPayload = JSON.stringify({
    sessionId: session.sessionId,
    clientAlias: session.clientAlias,
    caregiverName,
    relationship,
    signedAt,
    strokeCount,
    dataUrlDigest,
    sessionChecksum,
  });
  const payloadSha256 = await sha256Hex(canonicalPayload);

  return {
    caregiverName,
    relationship,
    signedAt,
    strokeCount,
    dataUrlDigest,
    payloadSha256,
    signedOffline,
    signatureDataUrl,
  };
}

export type TrialRecorderInput = {
  programId: string;
  targetId: string;
  outcome: TrialOutcome;
};

export type BehaviorRecorderInput = Omit<AbcEvent, "id" | "clientOpId">;
