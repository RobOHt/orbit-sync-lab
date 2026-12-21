import React from "react";
import { NETWORK_PROFILES } from "../../../src/sampleData";
import { computeSessionChecksum } from "../../../src/syncEngine";
import type {
  CloudReceiverState,
  NetworkProfileId,
  OutboxOp,
  SessionState,
} from "../../../src/types";

interface SyncInspectorTabProps {
  session: SessionState;
  outbox: OutboxOp[];
  cloud: CloudReceiverState;
  networkProfileId: NetworkProfileId;
  onChangeNetwork: (id: NetworkProfileId) => void;
  storageBackend: string;
  storageBytes: number;
  forceDropNextAck: boolean;
  onToggleDropNextAck: () => void;
  onDrainNow: () => void;
  onSimulateReload: () => void;
  onRefreshAuthToken: () => void;
  onResetWorkspace: () => void;
}

export const SyncInspectorTab: React.FC<SyncInspectorTabProps> = ({
  session,
  outbox,
  cloud,
  networkProfileId,
  onChangeNetwork,
  storageBackend,
  storageBytes,
  forceDropNextAck,
  onToggleDropNextAck,
  onDrainNow,
  onSimulateReload,
  onRefreshAuthToken,
  onResetWorkspace,
}) => {
  const clientChecksum = computeSessionChecksum(session);
  const serverChecksum = computeSessionChecksum(cloud.session);
  const inParity = clientChecksum === serverChecksum;

  const pendingOps = outbox.filter((o) => o.status !== "acked");
  const ackedOps = outbox.filter((o) => o.status === "acked");

  return (
    <div>
      {/* Top KPIs */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Client / Server Parity</div>
          <div className={`kpi-value ${inParity ? "good" : "bad"}`}>
            {inParity ? "MATCH ✓" : "PENDING"}
          </div>
          <div className="kpi-sub mono" style={{ fontSize: 11 }}>
            Client {clientChecksum.slice(0, 8)} · Cloud {serverChecksum.slice(0, 8)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Persistent Outbox</div>
          <div className="kpi-value">
            {pendingOps.length} pending / {ackedOps.length} acked
          </div>
          <div className="kpi-sub">
            Stored in {storageBackend} ({(storageBytes / 1024).toFixed(1)} KB)
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Idempotency Guard</div>
          <div className="kpi-value good">{cloud.duplicateReplaysBlocked} blocked</div>
          <div className="kpi-sub">
            Naive dupes created: <strong>{cloud.naiveDuplicatesCreated}</strong>
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Causal Order Barrier</div>
          <div className="kpi-value">seq #{cloud.highestSeqApplied}</div>
          <div className="kpi-sub">
            Out-of-order closes blocked: {cloud.causalViolationsBlocked}
          </div>
        </div>
      </div>

      {/* Fault Injection & Network Profile Controls */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-header">
          <h3 className="card-title">Network Chaos &amp; Fault Injection Controls</h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn-primary btn-sm" onClick={onDrainNow}>
              Flush / Sync Queue Now
            </button>
            <button className="btn btn-sm" onClick={onSimulateReload}>
              Simulate Browser Crash &amp; Reload
            </button>
            {networkProfileId === "auth_token_expired" && (
              <button className="btn btn-green btn-sm" onClick={onRefreshAuthToken}>
                Refresh Firebase Token &amp; Resume
              </button>
            )}
            <button
              className={`btn btn-sm ${forceDropNextAck ? "btn-danger-outline" : ""}`}
              onClick={onToggleDropNextAck}
            >
              {forceDropNextAck
                ? "Armed: Next ACK Will Drop"
                : "Arm Drop Next ACK (Test Dedup)"}
            </button>
            <button className="btn btn-sm" onClick={onResetWorkspace}>
              Reset Session
            </button>
          </div>
        </div>
        <div className="card-body">
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 10,
            }}
          >
            {Object.values(NETWORK_PROFILES).map((prof) => {
              const active = prof.id === networkProfileId;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => onChangeNetwork(prof.id)}
                  style={{
                    textAlign: "left",
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: active
                      ? "2px solid var(--brand)"
                      : "1px solid var(--border)",
                    background: active ? "var(--brand-soft)" : "var(--surface)",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 3 }}>
                    {prof.label}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                    {prof.description}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Outbox Queue + Cloud Ledger side by side */}
      <div className="two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              Client Outbox Queue ({outbox.length} total)
            </h3>
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              Strict FIFO causal drain per session
            </span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>Seq</th>
                  <th>Operation</th>
                  <th>Status</th>
                  <th>Attempts</th>
                </tr>
              </thead>
              <tbody>
                {outbox.length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ color: "var(--ink-soft)" }}>
                      No operations recorded yet. Go to Session Runner and tap a few
                      trials or collect a caregiver signature.
                    </td>
                  </tr>
                ) : (
                  [...outbox].reverse().map((op) => (
                    <tr key={op.clientOpId}>
                      <td className="mono">#{op.seq}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{op.type}</div>
                        <div
                          className="mono"
                          style={{ fontSize: 11, color: "var(--ink-soft)" }}
                        >
                          {op.clientOpId}
                        </div>
                        {op.lastError && op.status !== "acked" && (
                          <div style={{ fontSize: 11, color: "var(--red)", marginTop: 2 }}>
                            {op.lastError}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`status-chip ${
                            op.status === "failed_naive" ? "failed" : op.status
                          }`}
                        >
                          {op.deduplicatedOnServer ? "acked (deduped)" : op.status}
                        </span>
                      </td>
                      <td className="mono">{op.attempts}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              Simulated Cloud Run / Firestore Receiver Ledger
            </h3>
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              {cloud.acceptedOpIds.length} unique keys stored
            </span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>Seq</th>
                  <th>Outcome</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {cloud.ledger.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ color: "var(--ink-soft)" }}>
                      Cloud ledger is idle. Record operations in Session Runner to watch
                      network delivery, retries, and idempotency checks in real time.
                    </td>
                  </tr>
                ) : (
                  cloud.ledger.map((ev) => {
                    const chipCls =
                      ev.outcome === "COMMITTED" || ev.outcome === "DEDUPLICATED_ACK"
                        ? "good"
                        : ev.outcome === "ACK_LOST_AFTER_COMMIT" ||
                          ev.outcome === "REJECTED_401" ||
                          ev.outcome === "REJECTED_503"
                        ? "warn"
                        : "bad";
                    return (
                      <tr key={ev.id}>
                        <td className="mono">#{ev.seq}</td>
                        <td>
                          <span className={`status-chip ${chipCls}`}>
                            {ev.outcome}
                          </span>
                        </td>
                        <td style={{ fontSize: 12 }}>{ev.detail}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
