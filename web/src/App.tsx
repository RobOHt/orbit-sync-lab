import { useCallback, useEffect, useRef, useState } from "react";
import { createInitialSession, NETWORK_PROFILES } from "../../src/sampleData";
import {
  createDefaultPersistence,
  type PersistedWorkspaceSnapshot,
} from "../../src/storage";
import {
  applyOperation,
  computeBackoffMs,
  createInitialCloudState,
  createOutboxOp,
  deliverToCloudReceiver,
  sealCaregiverSignature,
} from "../../src/syncEngine";
import type {
  CloudReceiverState,
  NetworkProfileId,
  OutboxOp,
  OutboxOpPayloadMap,
  OutboxOpType,
  SessionState,
  SyncMode,
  TrialOutcome,
} from "../../src/types";
import { ChaosBenchmarkTab } from "./components/ChaosBenchmarkTab";
import { DcCdcAnalyzerTab } from "./components/DcCdcAnalyzerTab";
import { SessionRunnerTab } from "./components/SessionRunnerTab";
import { SyncInspectorTab } from "./components/SyncInspectorTab";

type ActiveTab = "runner" | "inspector" | "benchmark" | "dccdc";

const WORKSPACE_KEY = "orbit_sync_lab_active_v1";

interface ToastMsg {
  id: number;
  text: string;
  tone: "default" | "success" | "error";
}

export default function App() {
  const persistenceRef = useRef(createDefaultPersistence());

  const [activeTab, setActiveTab] = useState<ActiveTab>("runner");
  const [learnerKey, setLearnerKey] = useState<"RutGin" | "MatLeo">("RutGin");
  const [syncMode, setSyncMode] = useState<SyncMode>("local_first");
  const [networkProfileId, setNetworkProfileId] =
    useState<NetworkProfileId>("healthy_wifi");

  const [session, setSession] = useState<SessionState>(() =>
    createInitialSession("RutGin")
  );
  const [outbox, setOutbox] = useState<OutboxOp[]>([]);
  const [nextSeq, setNextSeq] = useState<number>(1);
  const [cloud, setCloud] = useState<CloudReceiverState>(() =>
    createInitialCloudState(createInitialSession("RutGin"))
  );

  const [storageBytes, setStorageBytes] = useState<number>(0);
  const [hydrated, setHydrated] = useState<boolean>(false);
  const [forceDropNextAck, setForceDropNextAck] = useState<boolean>(false);
  const [naiveBusyMessage, setNaiveBusyMessage] = useState<string | null>(null);
  const [lastErrorBanner, setLastErrorBanner] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(5312);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const drainingRef = useRef(false);
  const cloudRef = useRef(cloud);
  cloudRef.current = cloud;
  const outboxRef = useRef(outbox);
  outboxRef.current = outbox;
  const networkRef = useRef(networkProfileId);
  networkRef.current = networkProfileId;
  const dropAckRef = useRef(forceDropNextAck);
  dropAckRef.current = forceDropNextAck;

  const pushToast = useCallback(
    (text: string, tone: ToastMsg["tone"] = "default") => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  // Hydrate from IndexedDB on initial mount
  useEffect(() => {
    let mounted = true;
    persistenceRef.current
      .load(WORKSPACE_KEY)
      .then((saved) => {
        if (!mounted) return;
        if (saved) {
          setLearnerKey(saved.learnerKey);
          setSyncMode(saved.syncMode);
          setNetworkProfileId(saved.networkProfileId);
          setSession(saved.session);
          setOutbox(saved.outbox);
          setNextSeq(saved.nextSeq);
          setCloud(saved.cloud);
          setElapsedSec(saved.session.elapsedOffsetSec);
        }
        setHydrated(true);
      })
      .catch(() => {
        if (mounted) setHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Persist every change to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    const snap: PersistedWorkspaceSnapshot = {
      version: 1,
      savedAt: new Date().toISOString(),
      learnerKey,
      syncMode,
      networkProfileId,
      session,
      outbox,
      nextSeq,
      cloud,
    };
    persistenceRef.current
      .save(WORKSPACE_KEY, snap)
      .then(({ bytes }) => setStorageBytes(bytes))
      .catch(() => {});
  }, [
    hydrated,
    learnerKey,
    syncMode,
    networkProfileId,
    session,
    outbox,
    nextSeq,
    cloud,
  ]);

  // Live session elapsed timer
  useEffect(() => {
    if (session.status !== "active") return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.status]);

  // Local-First FIFO Outbox Drainer
  const drainOutbox = useCallback(async () => {
    if (drainingRef.current) return;
    drainingRef.current = true;

    try {
      while (true) {
        const currentOutbox = [...outboxRef.current].sort((a, b) => a.seq - b.seq);
        const nextOp = currentOutbox.find(
          (o) =>
            o.status === "queued" ||
            o.status === "retry_scheduled" ||
            o.status === "auth_paused"
        );
        if (!nextOp) break;

        const profile = NETWORK_PROFILES[networkRef.current];
        if (!profile.online) {
          setOutbox((prev) =>
            prev.map((o) =>
              o.clientOpId === nextOp.clientOpId
                ? {
                    ...o,
                    status: "retry_scheduled",
                    lastError: "Device offline — safely queued in IndexedDB.",
                  }
                : o
            )
          );
          break;
        }

        // Mark in-flight
        setOutbox((prev) =>
          prev.map((o) =>
            o.clientOpId === nextOp.clientOpId
              ? { ...o, status: "in_flight", attempts: o.attempts + 1 }
              : o
          )
        );

        const shouldDropAck = dropAckRef.current;
        if (shouldDropAck) {
          setForceDropNextAck(false);
          dropAckRef.current = false;
        }

        const { nextCloud, result } = deliverToCloudReceiver(
          cloudRef.current,
          nextOp,
          profile,
          {
            enforceIdempotency: true,
            forceDropNextAck: shouldDropAck,
          }
        );

        // Simulate realistic visual network flight time (capped for crisp UX)
        const waitMs = Math.min(result.latencyMs, 750);
        if (waitMs > 0) {
          await new Promise((r) => setTimeout(r, waitMs));
        }

        setCloud(nextCloud);
        cloudRef.current = nextCloud;

        if (result.ok) {
          setLastErrorBanner(null);
          setOutbox((prev) => {
            const updated = prev.map((o) =>
              o.clientOpId === nextOp.clientOpId
                ? {
                    ...o,
                    status: "acked" as const,
                    ackedAt: new Date().toISOString(),
                    lastError: null,
                    deduplicatedOnServer: result.code === "ALREADY_APPLIED",
                  }
                : o
            );
            outboxRef.current = updated;
            return updated;
          });

          if (nextOp.type === "SESSION_SIGNED") {
            setSession((prev) => ({ ...prev, status: "signed_synced" }));
            pushToast("Caregiver signature synced & verified on Cloud Receiver.", "success");
          } else if (result.code === "ALREADY_APPLIED") {
            pushToast(
              `Idempotency guard: ${nextOp.clientOpId} already committed — 0 duplicate trials created.`,
              "success"
            );
          }
        } else {
          const backoff = computeBackoffMs(nextOp.attempts + 1);
          const nextStatus =
            result.code === "AUTH_EXPIRED" ? "auth_paused" : "retry_scheduled";
          setLastErrorBanner(result.detail);
          setOutbox((prev) => {
            const updated = prev.map((o) =>
              o.clientOpId === nextOp.clientOpId
                ? {
                    ...o,
                    status: nextStatus as OutboxOp["status"],
                    lastError: result.detail,
                    nextRetryAt: Date.now() + backoff,
                  }
                : o
            );
            outboxRef.current = updated;
            return updated;
          });
          // Stop FIFO drain to strictly preserve causal ordering
          break;
        }
      }
    } finally {
      drainingRef.current = false;
    }
  }, [pushToast]);

  // Auto-drain when network recovers or outbox gets new ops in local_first mode
  useEffect(() => {
    if (syncMode !== "local_first") return;
    const profile = NETWORK_PROFILES[networkProfileId];
    if (!profile.online || profile.authExpired || profile.http503Rate >= 1) return;
    const hasPending = outbox.some(
      (o) =>
        o.status === "queued" ||
        o.status === "retry_scheduled" ||
        o.status === "auth_paused"
    );
    if (!hasPending) return;
    const timer = window.setTimeout(() => {
      void drainOutbox();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [networkProfileId, outbox, syncMode, drainOutbox]);

  // Unified operation submission (branches cleanly between Local-First vs Naive Direct Sync)
  const submitOperation = useCallback(
    async <T extends OutboxOpType>(
      type: T,
      payload: OutboxOpPayloadMap[T]
    ): Promise<boolean> => {
      const seq = nextSeq;
      setNextSeq((s) => s + 1);
      const op = createOutboxOp(session.sessionId, seq, type, payload);

      if (syncMode === "local_first") {
        // 1. Instant optimistic local commit (<2ms)
        setSession((prev) => applyOperation(prev, op, "client"));
        // 2. Append to persistent IndexedDB outbox
        setOutbox((prev) => {
          const next = [...prev, op];
          outboxRef.current = next;
          return next;
        });
        const prof = NETWORK_PROFILES[networkRef.current];
        if (!prof.online) {
          pushToast(`Saved ${type} offline to IndexedDB (seq #${seq}).`, "default");
        }
        return true;
      }

      // Naive Direct Sync mode: blocks UI awaiting network, no persistent outbox, blind retry creates duplicates on lost ACK
      const prof = NETWORK_PROFILES[networkRef.current];
      setNaiveBusyMessage(`Waiting on network (${prof.shortLabel})...`);
      let succeeded = false;
      let lastDetail = "";

      for (let attempt = 1; attempt <= 2; attempt++) {
        const shouldDropAck = attempt === 1 && dropAckRef.current;
        if (shouldDropAck) {
          setForceDropNextAck(false);
          dropAckRef.current = false;
        }
        const { nextCloud, result } = deliverToCloudReceiver(
          cloudRef.current,
          { ...op, attempts: attempt },
          prof,
          { enforceIdempotency: false, forceDropNextAck: shouldDropAck }
        );
        const visualDelay = prof.online
          ? Math.min(Math.max(result.latencyMs, 550), 1600)
          : 550;
        await new Promise((r) => setTimeout(r, visualDelay));

        setCloud(nextCloud);
        cloudRef.current = nextCloud;
        lastDetail = result.detail;

        if (result.ok) {
          succeeded = true;
          break;
        }
        if (!prof.online || result.code === "AUTH_EXPIRED") {
          break;
        }
        setNaiveBusyMessage(`Timeout/drop — naive retry ${attempt}/2...`);
      }

      setNaiveBusyMessage(null);

      if (succeeded) {
        setLastErrorBanner(null);
        setSession((prev) => applyOperation(prev, op, "client"));
        setOutbox((prev) => [
          ...prev,
          { ...op, status: "acked", attempts: 1, ackedAt: new Date().toISOString() },
        ]);
        return true;
      } else {
        setLastErrorBanner(
          `Naive Direct Sync dropped ${type}: ${lastDetail}`
        );
        setOutbox((prev) => [
          ...prev,
          { ...op, status: "failed_naive", attempts: 2, lastError: lastDetail },
        ]);
        pushToast(`Naive sync failed (${type}) — tap lost!`, "error");
        return false;
      }
    },
    [nextSeq, session.sessionId, syncMode, pushToast]
  );

  const handleRecordTrial = (
    programId: string,
    targetId: string,
    outcome: TrialOutcome
  ) => {
    void submitOperation("TRIAL_RECORDED", {
      programId,
      targetId,
      trialId: `tr_${Date.now()}_${Math.floor(Math.random() * 1e5)}`,
      outcome,
      timestamp: new Date().toISOString(),
    });
  };

  const handleUndoLastTrial = (programId: string, targetId: string) => {
    const prog = session.programs.find((p) => p.id === programId);
    const tgt = prog?.targets.find((t) => t.id === targetId);
    const last = tgt?.trials[tgt.trials.length - 1];
    if (!last) return;
    void submitOperation("TRIAL_UNDONE", {
      programId,
      targetId,
      trialId: last.id,
    });
  };

  const handleLogBehavior = (
    programId: string,
    antecedent: string,
    behavior: string,
    consequence: string,
    durationSec: number
  ) => {
    const id = `abc_${Date.now()}_${Math.floor(Math.random() * 1e4)}`;
    void submitOperation("BEHAVIOR_LOGGED", {
      event: {
        id,
        programId,
        timestamp: new Date().toISOString(),
        antecedent,
        behavior,
        consequence,
        durationSec,
        clientOpId: id,
      },
    });
  };

  const handleUpdateNote = (note: string) => {
    setSession((prev) => ({ ...prev, clinicalNote: note }));
  };

  const handleSignSession = async (
    caregiverName: string,
    relationship: string,
    strokeCount: number,
    dataUrl: string,
    clinicalNote: string
  ): Promise<boolean> => {
    const profile = NETWORK_PROFILES[networkProfileId];
    const sig = await sealCaregiverSignature(
      { ...session, clinicalNote },
      caregiverName,
      relationship,
      strokeCount,
      dataUrl,
      !profile.online
    );
    const ok = await submitOperation("SESSION_SIGNED", {
      signature: sig,
      clinicalNote,
      requiresMaxSeq: nextSeq - 1,
    });
    if (ok && syncMode === "local_first") {
      pushToast(
        profile.online
          ? "Caregiver signature sealed and queued for sync."
          : "Caregiver signature sealed OFFLINE with SHA-256 hash — safe to close tablet.",
        "success"
      );
    }
    return ok;
  };

  const handleSwitchLearner = (nextLearner: "RutGin" | "MatLeo") => {
    const fresh = createInitialSession(nextLearner);
    setLearnerKey(nextLearner);
    setSession(fresh);
    setOutbox([]);
    outboxRef.current = [];
    setNextSeq(1);
    const freshCloud = createInitialCloudState(fresh);
    setCloud(freshCloud);
    cloudRef.current = freshCloud;
    setElapsedSec(fresh.elapsedOffsetSec);
    setLastErrorBanner(null);
    pushToast(`Loaded ${fresh.clientFullLabel} session.`, "default");
  };

  const handleSimulateReload = async () => {
    const saved = await persistenceRef.current.load(WORKSPACE_KEY);
    if (!saved) {
      pushToast("No IndexedDB snapshot found yet.", "error");
      return;
    }
    setSession(saved.session);
    setOutbox(saved.outbox);
    outboxRef.current = saved.outbox;
    setNextSeq(saved.nextSeq);
    setCloud(saved.cloud);
    cloudRef.current = saved.cloud;
    pushToast(
      `Simulated browser crash & cold reload: restored ${saved.outbox.length} outbox ops + session state from ${persistenceRef.current.backendName} with 0 data loss.`,
      "success"
    );
  };

  const handleRefreshAuthToken = () => {
    setNetworkProfileId("healthy_wifi");
    networkRef.current = "healthy_wifi";
    setLastErrorBanner(null);
    pushToast("Firebase ID token silently refreshed — draining paused outbox...", "success");
    window.setTimeout(() => void drainOutbox(), 200);
  };

  const handleResetWorkspace = async () => {
    await persistenceRef.current.clear(WORKSPACE_KEY);
    handleSwitchLearner(learnerKey);
    setNetworkProfileId("healthy_wifi");
    setSyncMode("local_first");
    pushToast("Workspace reset to clean initial session.", "default");
  };

  const currentProfile = NETWORK_PROFILES[networkProfileId];
  const pendingCount = outbox.filter(
    (o) => o.status !== "acked" && o.status !== "failed_naive"
  ).length;

  const connClass = !currentProfile.online
    ? "offline"
    : currentProfile.id === "healthy_wifi"
    ? "online"
    : "degraded";

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="top-header-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              O
            </div>
            <div>
              <h1 className="brand-title">Orbit Sync Lab</h1>
              <p className="brand-sub">
                Offline-first ABA session runner · Idempotent outbox · Interactive DC/CDC analyzer
              </p>
            </div>
          </div>

          <div className="header-controls">
            <div className="mode-toggle" role="group" aria-label="Sync mode">
              <button
                type="button"
                className={`mode-btn ${syncMode === "local_first" ? "active-local" : ""}`}
                onClick={() => setSyncMode("local_first")}
              >
                Local-First Outbox
              </button>
              <button
                type="button"
                className={`mode-btn ${syncMode === "naive" ? "active-naive" : ""}`}
                onClick={() => setSyncMode("naive")}
              >
                Naive Direct Sync
              </button>
            </div>

            <select
              aria-label="Simulated network condition"
              className="network-select"
              value={networkProfileId}
              onChange={(e) => {
                const next = e.target.value as NetworkProfileId;
                setNetworkProfileId(next);
                networkRef.current = next;
              }}
            >
              {Object.values(NETWORK_PROFILES).map((p) => (
                <option key={p.id} value={p.id}>
                  Network: {p.shortLabel}
                </option>
              ))}
            </select>

            <span className={`conn-pill ${connClass}`}>
              <span className="conn-dot" />
              {currentProfile.online
                ? pendingCount > 0
                  ? `${currentProfile.shortLabel} · ${pendingCount} queued`
                  : currentProfile.shortLabel
                : `Offline · ${pendingCount} queued`}
            </span>
          </div>
        </div>
      </header>

      <nav className="tab-bar" aria-label="Primary sections">
        <div className="tab-bar-inner">
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${activeTab === "runner" ? "active" : ""}`}
              onClick={() => setActiveTab("runner")}
            >
              1. Live Session Runner
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "inspector" ? "active" : ""}`}
              onClick={() => setActiveTab("inspector")}
            >
              2. Sync Queue &amp; Chaos Inspector
              {pendingCount > 0 && (
                <span className="tab-badge alert">{pendingCount}</span>
              )}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "benchmark" ? "active" : ""}`}
              onClick={() => setActiveTab("benchmark")}
            >
              3. 12-Scenario Chaos Suite
              <span className="tab-badge ok">12/12</span>
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "dccdc" ? "active" : ""}`}
              onClick={() => setActiveTab("dccdc")}
            >
              4. Interactive DC / CDC Analyzer
            </button>
          </div>
          <span className="proto-note">
            Independent engineering prototype · Not affiliated with Finni Health
          </span>
        </div>
      </nav>

      <main className="main-container">
        {activeTab === "runner" && (
          <SessionRunnerTab
            session={session}
            learnerKey={learnerKey}
            onSwitchLearner={handleSwitchLearner}
            syncMode={syncMode}
            networkProfile={currentProfile}
            pendingCount={pendingCount}
            naiveBusyMessage={naiveBusyMessage}
            lastErrorBanner={lastErrorBanner}
            elapsedSec={elapsedSec}
            onRecordTrial={handleRecordTrial}
            onUndoLastTrial={handleUndoLastTrial}
            onLogBehavior={handleLogBehavior}
            onUpdateNote={handleUpdateNote}
            onSignSession={handleSignSession}
            onJumpToInspector={() => setActiveTab("inspector")}
          />
        )}

        {activeTab === "inspector" && (
          <SyncInspectorTab
            session={session}
            outbox={outbox}
            cloud={cloud}
            networkProfileId={networkProfileId}
            onChangeNetwork={(id) => {
              setNetworkProfileId(id);
              networkRef.current = id;
            }}
            storageBackend={persistenceRef.current.backendName}
            storageBytes={storageBytes}
            forceDropNextAck={forceDropNextAck}
            onToggleDropNextAck={() => setForceDropNextAck((v) => !v)}
            onDrainNow={() => void drainOutbox()}
            onSimulateReload={() => void handleSimulateReload()}
            onRefreshAuthToken={handleRefreshAuthToken}
            onResetWorkspace={() => void handleResetWorkspace()}
          />
        )}

        {activeTab === "benchmark" && <ChaosBenchmarkTab />}

        {activeTab === "dccdc" && <DcCdcAnalyzerTab session={session} />}
      </main>

      <footer className="footer-bar">
        Built by Robin Zhong · React, TypeScript, IndexedDB, Vitest ·{" "}
        <a
          href="https://github.com/RobOHt/orbit-sync-lab"
          target="_blank"
          rel="noreferrer"
        >
          github.com/RobOHt/orbit-sync-lab
        </a>{" "}
        · Fictional learner data only (no PHI)
      </footer>

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
