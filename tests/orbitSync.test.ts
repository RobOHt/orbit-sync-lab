import { describe, expect, it } from "vitest";
import { runChaosBenchmarkSuite } from "../src/chaosBenchmark";
import {
  binomialUpperTailP,
  computeDcCdc,
  FISHER_CDC_CRITICAL_COUNTS,
  sampleStandardDeviation,
} from "../src/dcCdcMath";
import { createInitialSession, NETWORK_PROFILES } from "../src/sampleData";
import { MemoryPersistence } from "../src/storage";
import {
  applyOperation,
  computeBackoffMs,
  computeSessionChecksum,
  createInitialCloudState,
  createOutboxOp,
  createSeededRng,
  deliverToCloudReceiver,
  sealCaregiverSignature,
} from "../src/syncEngine";

describe("Local-First Outbox & Cloud Receiver", () => {
  it("prevents duplicate trial writes when HTTP 200 ACKs drop after commit", () => {
    const initial = createInitialSession("RutGin");
    let cloud = createInitialCloudState(initial);
    const op = createOutboxOp(initial.sessionId, 1, "TRIAL_RECORDED", {
      programId: "prog_attending",
      targetId: "tgt_book_4m",
      trialId: "tr_ack_drop_1",
      outcome: "independent",
      timestamp: "2026-12-20T15:00:00.000Z",
    });

    // First send commits on server, then drops ACK in transit
    const first = deliverToCloudReceiver(cloud, op, NETWORK_PROFILES.healthy_wifi, {
      enforceIdempotency: true,
      forceDropNextAck: true,
      rng: createSeededRng(42),
    });
    expect(first.result.ok).toBe(false);
    expect(first.result.code).toBe("ACK_TIMEOUT");
    cloud = first.nextCloud;

    // Trial is already on server
    const trialsAfterFirst = cloud.session.programs[0].targets[0].trials.filter(
      (t) => t.id === "tr_ack_drop_1"
    );
    expect(trialsAfterFirst).toHaveLength(1);

    // Retry with same clientOpId returns idempotent ALREADY_APPLIED with zero duplicate rows
    const retry = deliverToCloudReceiver(cloud, op, NETWORK_PROFILES.healthy_wifi, {
      enforceIdempotency: true,
      rng: createSeededRng(43),
    });
    expect(retry.result.ok).toBe(true);
    expect(retry.result.code).toBe("ALREADY_APPLIED");
    expect(retry.nextCloud.duplicateReplaysBlocked).toBe(1);
    expect(retry.nextCloud.naiveDuplicatesCreated).toBe(0);
    const trialsAfterRetry = retry.nextCloud.session.programs[0].targets[0].trials.filter(
      (t) => t.id.startsWith("tr_ack_drop_1")
    );
    expect(trialsAfterRetry).toHaveLength(1);
  });

  it("reproduces duplicate trials in Naive Direct Sync when ACKs drop", () => {
    const initial = createInitialSession("RutGin");
    let cloud = createInitialCloudState(initial);
    const op = createOutboxOp(initial.sessionId, 1, "TRIAL_RECORDED", {
      programId: "prog_attending",
      targetId: "tgt_book_4m",
      trialId: "tr_naive_dup",
      outcome: "independent",
      timestamp: "2026-12-20T15:00:00.000Z",
    });

    const first = deliverToCloudReceiver(cloud, op, NETWORK_PROFILES.healthy_wifi, {
      enforceIdempotency: false,
      forceDropNextAck: true,
      rng: createSeededRng(7),
    });
    cloud = first.nextCloud;

    const retry = deliverToCloudReceiver(cloud, op, NETWORK_PROFILES.healthy_wifi, {
      enforceIdempotency: false,
      rng: createSeededRng(8),
    });
    expect(retry.nextCloud.naiveDuplicatesCreated).toBe(1);
    const trials = retry.nextCloud.session.programs[0].targets[0].trials.filter((t) =>
      t.id.startsWith("tr_naive_dup")
    );
    expect(trials).toHaveLength(2);
  });

  it("blocks out-of-order SESSION_SIGNED via causal barrier until earlier ops commit", () => {
    const initial = createInitialSession("RutGin");
    let cloud = createInitialCloudState(initial);

    const op1 = createOutboxOp(initial.sessionId, 1, "TRIAL_RECORDED", {
      programId: "prog_attending",
      targetId: "tgt_book_4m",
      trialId: "tr_seq_1",
      outcome: "independent",
      timestamp: "2026-12-20T15:01:00.000Z",
    });

    const opSign = createOutboxOp(initial.sessionId, 2, "SESSION_SIGNED", {
      requiresMaxSeq: 1,
      clinicalNote: "Signed note",
      signature: {
        caregiverName: "Parent",
        relationship: "Mother",
        signedAt: "2026-12-20T15:05:00.000Z",
        strokeCount: 3,
        dataUrlDigest: "abcd1234",
        payloadSha256: "0".repeat(64),
        signedOffline: true,
      },
    });

    // Attempting to deliver signature before seq 1 fails with 409 CAUSAL_BARRIER_PENDING
    const early = deliverToCloudReceiver(cloud, opSign, NETWORK_PROFILES.healthy_wifi, {
      enforceIdempotency: true,
      rng: createSeededRng(10),
    });
    expect(early.result.ok).toBe(false);
    expect(early.result.httpStatus).toBe(409);
    expect(early.result.code).toBe("CAUSAL_BARRIER_PENDING");
    expect(early.nextCloud.causalViolationsBlocked).toBe(1);

    // Deliver seq 1 first, then seq 2 succeeds cleanly
    const step1 = deliverToCloudReceiver(early.nextCloud, op1, NETWORK_PROFILES.healthy_wifi, {
      enforceIdempotency: true,
      rng: createSeededRng(11),
    });
    expect(step1.result.ok).toBe(true);

    const step2 = deliverToCloudReceiver(step1.nextCloud, opSign, NETWORK_PROFILES.healthy_wifi, {
      enforceIdempotency: true,
      rng: createSeededRng(12),
    });
    expect(step2.result.ok).toBe(true);
    expect(step2.nextCloud.session.status).toBe("signed_synced");
  });

  it("seals offline caregiver signature with deterministic 64-hex SHA-256 and survives reload", async () => {
    const persistence = new MemoryPersistence();
    const initial = createInitialSession("RutGin");
    const sig = await sealCaregiverSignature(
      initial,
      "Rachel G.",
      "Mother",
      5,
      "data:image/png;base64,iVBORw0KGgo=",
      true
    );
    expect(sig.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(sig.signedOffline).toBe(true);

    const signOp = createOutboxOp(initial.sessionId, 1, "SESSION_SIGNED", {
      requiresMaxSeq: 0,
      clinicalNote: "Offline signed",
      signature: sig,
    });
    const signedClient = applyOperation(initial, signOp, "client");
    const cloud = createInitialCloudState(initial);

    await persistence.save("rutgin", {
      version: 1,
      savedAt: "2026-12-20T15:10:00.000Z",
      learnerKey: "RutGin",
      syncMode: "local_first",
      networkProfileId: "offline_basement",
      session: signedClient,
      outbox: [signOp],
      nextSeq: 2,
      cloud,
    });

    const restored = await persistence.load("rutgin");
    expect(restored).not.toBeNull();
    expect(restored!.session.signature?.payloadSha256).toBe(sig.payloadSha256);
    expect(restored!.outbox).toHaveLength(1);
    expect(computeSessionChecksum(restored!.session)).toBe(
      computeSessionChecksum(signedClient)
    );
  });

  it("computes bounded exponential backoff", () => {
    expect(computeBackoffMs(1)).toBe(600);
    expect(computeBackoffMs(2)).toBe(1200);
    expect(computeBackoffMs(3)).toBe(2400);
    expect(computeBackoffMs(8)).toBe(8000);
  });
});

describe("12-Scenario Chaos Benchmark Suite", () => {
  it("achieves 12/12 state parity, 0 data loss, 0 duplicates, and 0 signature failures in Local-First mode", async () => {
    const summary = await runChaosBenchmarkSuite();
    expect(summary.scenarios).toHaveLength(12);
    expect(summary.totals.localFirstParityCount).toBe(12);
    expect(summary.totals.localFirstTotalLost).toBe(0);
    expect(summary.totals.localFirstTotalDuplicates).toBe(0);
    expect(summary.totals.localFirstSignatureFailures).toBe(0);
    expect(summary.totals.localFirstDuplicatesBlocked).toBeGreaterThan(0);

    // Naive mode demonstrably drops operations, creates duplicates, and fails signatures
    expect(summary.totals.naiveTotalLost).toBeGreaterThan(0);
    expect(summary.totals.naiveTotalDuplicates).toBeGreaterThan(0);
    expect(summary.totals.naiveSignatureFailures).toBeGreaterThan(0);
    expect(summary.totals.naiveParityCount).toBeLessThan(12);
    expect(summary.totals.localFirstAvgBlockedMs).toBeLessThan(
      summary.totals.naiveAvgBlockedMs
    );
  });
});

describe("Dual-Criteria (DC) & Conservative Dual-Criteria (CDC) Clinical Math", () => {
  it("computes baseline mean, sample SD, split-middle trend, and +0.25 SD conservative shift for higher-preferred data", () => {
    const res = computeDcCdc([35, 40, 38, 45, 42, 40], [55, 62, 68, 70, 76, 80, 84, 88], "higher");
    expect(res.valid).toBe(true);
    expect(res.baselineMean).toBeCloseTo(40, 4);
    expect(res.baselineSampleSd).toBeCloseTo(sampleStandardDeviation([35, 40, 38, 45, 42, 40]), 6);
    expect(res.sdShift).toBeCloseTo(0.25 * res.baselineSampleSd, 6);
    expect(res.dcCount).toBe(8);
    expect(res.cdcCount).toBe(8);
    expect(res.fisherCriticalCount).toBe(FISHER_CDC_CRITICAL_COUNTS[8]);
    expect(res.cdcMeetsFisherThreshold).toBe(true);
    expect(res.binomialOneTailedP).toBeCloseTo(1 / 256, 6);
  });

  it("handles lower-preferred behavior reduction with -0.25 SD conservative shift", () => {
    const res = computeDcCdc([9, 8, 10, 8, 9, 7], [6, 5, 6, 4, 3, 3, 2, 1], "lower");
    expect(res.valid).toBe(true);
    expect(res.sdShift).toBeLessThan(0);
    expect(res.dcCount).toBeGreaterThanOrEqual(res.cdcCount);
    expect(res.cdcCount).toBeGreaterThanOrEqual(5);
  });

  it("enforces strict inequality (ties on the projected line do not qualify)", () => {
    // Constant baseline of 50 => mean = 50, SD = 0, trend = 50
    const res = computeDcCdc([50, 50, 50, 50], [50, 51, 49], "higher");
    expect(res.valid).toBe(true);
    expect(res.points[0].meetsDc).toBe(false); // 50 is not strictly > 50
    expect(res.points[1].meetsDc).toBe(true);
    expect(res.points[2].meetsDc).toBe(false);
  });

  it("rejects baselines with fewer than 3 points and computes binomial tail probability accurately", () => {
    const invalid = computeDcCdc([10, 20], [30, 40], "higher");
    expect(invalid.valid).toBe(false);
    expect(binomialUpperTailP(5, 5)).toBeCloseTo(0.03125, 6);
  });
});
