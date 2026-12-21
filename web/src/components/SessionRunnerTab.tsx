import React, { useMemo, useState } from "react";
import { computeSessionStats } from "../../../src/syncEngine";
import type {
  NetworkProfile,
  ProgramFilter,
  SessionState,
  SyncMode,
  TrialOutcome,
} from "../../../src/types";
import { SignaturePad } from "./SignaturePad";

interface SessionRunnerTabProps {
  session: SessionState;
  learnerKey: "RutGin" | "MatLeo";
  onSwitchLearner: (learner: "RutGin" | "MatLeo") => void;
  syncMode: SyncMode;
  networkProfile: NetworkProfile;
  pendingCount: number;
  naiveBusyMessage: string | null;
  lastErrorBanner: string | null;
  elapsedSec: number;
  onRecordTrial: (programId: string, targetId: string, outcome: TrialOutcome) => void;
  onUndoLastTrial: (programId: string, targetId: string) => void;
  onLogBehavior: (
    programId: string,
    antecedent: string,
    behavior: string,
    consequence: string,
    durationSec: number
  ) => void;
  onUpdateNote: (note: string) => void;
  onSignSession: (
    caregiverName: string,
    relationship: string,
    strokeCount: number,
    dataUrl: string,
    clinicalNote: string
  ) => Promise<boolean>;
  onJumpToInspector: () => void;
}

function formatElapsed(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

export const SessionRunnerTab: React.FC<SessionRunnerTabProps> = ({
  session,
  learnerKey,
  onSwitchLearner,
  syncMode,
  networkProfile,
  pendingCount,
  naiveBusyMessage,
  lastErrorBanner,
  elapsedSec,
  onRecordTrial,
  onUndoLastTrial,
  onLogBehavior,
  onUpdateNote,
  onSignSession,
  onJumpToInspector,
}) => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ProgramFilter>("run");
  const [selectedProgramId, setSelectedProgramId] = useState<string>(
    session.programs[0]?.id ?? ""
  );
  const [showSignModal, setShowSignModal] = useState(false);
  const [showAbcModal, setShowAbcModal] = useState(false);

  // Signature modal state
  const [caregiverName, setCaregiverName] = useState(
    learnerKey === "RutGin" ? "Rachel Ginsberg" : "Carlos Leon"
  );
  const [relationship, setRelationship] = useState("Parent / Legal Guardian");
  const [noteDraft, setNoteDraft] = useState(session.clinicalNote);
  const [sigData, setSigData] = useState({ strokeCount: 0, dataUrl: "" });
  const [signSubmitting, setSignSubmitting] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);

  // ABC modal state
  const [abcAntecedent, setAbcAntecedent] = useState("Transition from preferred play to table");
  const [abcBehavior, setAbcBehavior] = useState("Active vocal protest and turning away");
  const [abcConsequence, setAbcConsequence] = useState("Prompted functional break card; calm wait");
  const [abcDuration, setAbcDuration] = useState(30);

  const stats = useMemo(() => computeSessionStats(session), [session]);

  const filteredPrograms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return session.programs.filter((p) => {
      const hasData =
        p.category === "skill_acquisition"
          ? p.targets.some((t) => t.trials.length > 0)
          : p.behaviorCount > 0;

      if (filter === "run" && !hasData) return false;
      if (filter === "not_run" && hasData) return false;
      if (filter === "custom" && !p.isCustom) return false;

      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.targets.some((t) => t.name.toLowerCase().includes(q)) ||
        p.tags.some((tg) => tg.toLowerCase().includes(q))
      );
    });
  }, [session.programs, search, filter]);

  const selectedProgram =
    session.programs.find((p) => p.id === selectedProgramId) ??
    filteredPrograms[0] ??
    session.programs[0];

  const isLocked = session.status !== "active";

  const handleOpenSign = () => {
    setNoteDraft(session.clinicalNote);
    setCaregiverName(learnerKey === "RutGin" ? "Rachel Ginsberg" : "Carlos Leon");
    setSignError(null);
    setSigData({ strokeCount: 0, dataUrl: "" });
    setShowSignModal(true);
  };

  const handleSubmitSign = async () => {
    if (!caregiverName.trim()) {
      setSignError("Please enter caregiver name.");
      return;
    }
    if (sigData.strokeCount === 0) {
      setSignError("Capture a signature (or click Draw Sample Signature) first.");
      return;
    }
    setSignSubmitting(true);
    setSignError(null);
    const ok = await onSignSession(
      caregiverName.trim(),
      relationship,
      sigData.strokeCount,
      sigData.dataUrl,
      noteDraft
    );
    setSignSubmitting(false);
    if (ok) {
      setShowSignModal(false);
    } else {
      setSignError(
        "Naive Direct Sync failed to save signature over the current network. Caregiver is stuck waiting — switch to Local-First Outbox to seal & queue offline."
      );
    }
  };

  const handleSubmitAbc = () => {
    if (!selectedProgram) return;
    onLogBehavior(
      selectedProgram.id,
      abcAntecedent.trim() || "Unspecified antecedent",
      abcBehavior.trim() || "Observed target behavior",
      abcConsequence.trim() || "Redirected per BIP",
      Math.max(0, Number(abcDuration) || 0)
    );
    setShowAbcModal(false);
  };

  return (
    <div>
      {/* Instructional callout showing current experiment state */}
      {syncMode === "naive" ? (
        <div className="callout-banner danger">
          <div>
            <strong>Naive Direct Sync active:</strong> every trial tap blocks on a
            live network round-trip and retries without idempotency keys. Try
            switching the network dropdown to <strong>Spotty Home LTE</strong> or{" "}
            <strong>Offline</strong> and tapping trials or collecting a caregiver
            signature.
          </div>
          {naiveBusyMessage && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
              <span className="spinner" /> {naiveBusyMessage}
            </span>
          )}
        </div>
      ) : (
        <div className="callout-banner info">
          <div>
            <strong>Local-First Outbox active:</strong> every tap commits to browser{" "}
            <span className="mono">IndexedDB</span> in &lt;5ms with deterministic{" "}
            <span className="mono">clientOpId</span> keys and monotonic sequence
            numbers. Switch to <strong>Offline</strong>, log trials, sign as
            caregiver, then inspect the sync queue.
          </div>
          {pendingCount > 0 && (
            <button className="btn btn-sm btn-primary" onClick={onJumpToInspector}>
              Inspect {pendingCount} queued op{pendingCount > 1 ? "s" : ""} →
            </button>
          )}
        </div>
      )}

      {lastErrorBanner && (
        <div className="callout-banner danger">
          <span>
            <strong>Sync fault encountered:</strong> {lastErrorBanner}
          </span>
          <button className="btn btn-sm" onClick={onJumpToInspector}>
            Open Sync Inspector
          </button>
        </div>
      )}

      {session.signature && (
        <div className="callout-banner success">
          <div>
            <strong>
              Session sealed{" "}
              {session.status === "signed_synced"
                ? "& synced to Cloud Receiver"
                : "(queued offline in IndexedDB — waiting for Wi-Fi)"}
              :
            </strong>{" "}
            Signed by {session.signature.caregiverName} ({session.signature.relationship}) ·
            SHA-256 <span className="mono">{session.signature.payloadSha256.slice(0, 16)}…</span>
          </div>
          <button className="btn btn-sm" onClick={onJumpToInspector}>
            Verify Parity →
          </button>
        </div>
      )}

      {/* Orbit-style session top bar */}
      <div className="session-topbar">
        <div className="session-client-info">
          <div className="client-chip">
            <span style={{ color: "var(--ink-soft)", fontWeight: 500 }}>Client</span>
            <select
              aria-label="Select learner"
              className="learner-switcher"
              value={learnerKey}
              onChange={(e) => onSwitchLearner(e.target.value as "RutGin" | "MatLeo")}
            >
              <option value="RutGin">RutGin · Ruth G. (Home Visit)</option>
              <option value="MatLeo">MatLeo · Mateo L. (School Visit)</option>
            </select>
          </div>
          <span className="elapsed-pill">Elapsed {formatElapsed(elapsedSec)}</span>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            {session.therapistName} · Sup: {session.bcbaSupervisor}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
            <strong>{stats.totalTrials}</strong> trials ({stats.independentPct}% ind.) ·{" "}
            <strong>{stats.totalBehaviors}</strong> behaviors
          </span>
          <button
            className="btn btn-danger-outline"
            onClick={handleOpenSign}
            disabled={isLocked}
          >
            {isLocked ? "Session Signed" : "End session"}
          </button>
        </div>
      </div>

      {/* Main 2-column Orbit Workspace */}
      <div className="orbit-grid">
        {/* Left Sidebar */}
        <aside className="sidebar-card">
          <div className="progress-header">
            <span style={{ fontWeight: 700, color: "var(--ink)" }}>
              {stats.skillProgramsRun}/{stats.skillProgramsTotal} Skill acquisition programs run
            </span>
            <span className="mono" style={{ fontWeight: 700, color: "var(--green)" }}>
              {stats.completionPct}%
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${stats.completionPct}%` }}
            />
          </div>

          <input
            type="text"
            className="search-input"
            placeholder="Search programs or targets"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className="filter-tabs" role="tablist">
            {(
              [
                ["not_run", "Not run"],
                ["run", "Run"],
                ["custom", "Custom"],
              ] as [ProgramFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`filter-tab ${filter === key ? "active" : ""}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="program-list">
            {filteredPrograms.length === 0 ? (
              <div
                style={{
                  padding: "20px 10px",
                  textAlign: "center",
                  color: "var(--ink-soft)",
                  fontSize: 12,
                }}
              >
                No programs match this filter. Try switching between Not run / Run / Custom.
              </div>
            ) : (
              filteredPrograms.map((prog) => {
                const count =
                  prog.category === "skill_acquisition"
                    ? prog.targets.reduce((acc, t) => acc + t.trials.length, 0)
                    : prog.behaviorCount;
                const isSelected = selectedProgram?.id === prog.id;

                return (
                  <button
                    key={prog.id}
                    type="button"
                    className={`program-row ${isSelected ? "selected" : ""}`}
                    onClick={() => setSelectedProgramId(prog.id)}
                  >
                    <div className="program-row-top">
                      <span className="program-name">
                        <span
                          className={`cat-dot ${
                            prog.category === "skill_acquisition" ? "skill" : "behavior"
                          }`}
                        />
                        {prog.name}
                      </span>
                      <span className={`count-pill ${count > 0 ? "active" : ""}`}>
                        {count}
                      </span>
                    </div>
                    <div className="program-meta">
                      <span>
                        {prog.category === "skill_acquisition"
                          ? `${prog.targets.length} target${prog.targets.length !== 1 ? "s" : ""}`
                          : "Behavior reduction"}
                      </span>
                      <span>{prog.lastRunLabel}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Detail Pane */}
        <section className="detail-card">
          {selectedProgram && (
            <>
              <div className="detail-header">
                <div>
                  <h2 className="detail-title">{selectedProgram.name}</h2>
                  <div className="tag-row">
                    <span
                      className={`tag ${
                        selectedProgram.category === "skill_acquisition"
                          ? "blue"
                          : "orange"
                      }`}
                    >
                      {selectedProgram.category === "skill_acquisition"
                        ? "Skill acquisition"
                        : "Behavior reduction"}
                    </span>
                    <span className="tag green">{selectedProgram.status}</span>
                    {selectedProgram.tags.map((tg) => (
                      <span key={tg} className="tag">
                        {tg}
                      </span>
                    ))}
                  </div>
                </div>
                {selectedProgram.category === "behavior_reduction" && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      className="btn btn-primary"
                      disabled={isLocked || Boolean(naiveBusyMessage)}
                      onClick={() => setShowAbcModal(true)}
                    >
                      + Log ABC Event
                    </button>
                    <button
                      className="btn"
                      disabled={isLocked || Boolean(naiveBusyMessage)}
                      onClick={() =>
                        onLogBehavior(
                          selectedProgram.id,
                          "Quick tally during session",
                          selectedProgram.name.replace(/^\*\*/, ""),
                          "Followed BIP protocol",
                          15
                        )
                      }
                    >
                      Quick +1 Frequency
                    </button>
                  </div>
                )}
              </div>

              <div className="goal-box">
                <div className="goal-row">
                  <span className="goal-label">Treatment Goal:</span>
                  {selectedProgram.treatmentGoal}
                </div>
                <div className="goal-row">
                  <span className="goal-label">Mastery Criteria:</span>
                  {selectedProgram.masteryCriteria}
                </div>
                <div className="goal-row">
                  <span className="goal-label">Procedure:</span>
                  {selectedProgram.procedure}
                </div>
              </div>

              {selectedProgram.category === "skill_acquisition" ? (
                <div>
                  {selectedProgram.targets.map((target) => {
                    const total = target.trials.length;
                    const indCount = target.trials.filter(
                      (t) => t.outcome === "independent"
                    ).length;
                    const pct = total === 0 ? null : Math.round((indCount / total) * 100);
                    const metMin = total >= target.minTrials;

                    return (
                      <div key={target.id} className="target-card">
                        <div className="target-header">
                          <div>
                            <h3 className="target-name">{target.name}</h3>
                            <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                              {target.description}
                            </span>
                          </div>
                          <span
                            className={`pct-badge ${
                              pct === null ? "neutral" : pct >= 80 ? "" : "mid"
                            }`}
                          >
                            {pct === null ? "No trials yet" : `${pct}% Independent`}
                          </span>
                        </div>

                        <div className="trial-tiles">
                          {target.trials.length === 0 ? (
                            <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                              Tap +, P, or − below to record discrete trials.
                            </span>
                          ) : (
                            target.trials.map((tr, i) => (
                              <span
                                key={tr.id}
                                className={`trial-tile ${tr.outcome}`}
                                title={`Trial #${i + 1}: ${tr.outcome}`}
                              >
                                {tr.outcome === "independent"
                                  ? "+"
                                  : tr.outcome === "prompted"
                                  ? "P"
                                  : "−"}
                              </span>
                            ))
                          )}
                        </div>

                        <div className="trial-controls">
                          <div className="trial-btn-group">
                            <button
                              type="button"
                              className="tap-btn ind"
                              disabled={isLocked || Boolean(naiveBusyMessage)}
                              onClick={() =>
                                onRecordTrial(selectedProgram.id, target.id, "independent")
                              }
                            >
                              + Independent
                            </button>
                            <button
                              type="button"
                              className="tap-btn prm"
                              disabled={isLocked || Boolean(naiveBusyMessage)}
                              onClick={() =>
                                onRecordTrial(selectedProgram.id, target.id, "prompted")
                              }
                            >
                              P Prompted
                            </button>
                            <button
                              type="button"
                              className="tap-btn inc"
                              disabled={isLocked || Boolean(naiveBusyMessage)}
                              onClick={() =>
                                onRecordTrial(selectedProgram.id, target.id, "incorrect")
                              }
                            >
                              − Incorrect
                            </button>
                            <button
                              type="button"
                              className="tap-btn undo"
                              disabled={
                                isLocked ||
                                target.trials.length === 0 ||
                                Boolean(naiveBusyMessage)
                              }
                              onClick={() =>
                                onUndoLastTrial(selectedProgram.id, target.id)
                              }
                            >
                              Undo
                            </button>
                          </div>

                          <div className="min-indicator">
                            <span>
                              Min: <strong>{target.minTrials}</strong> ({total}/{target.minTrials})
                            </span>
                            {metMin && (
                              <span style={{ color: "var(--green)", fontWeight: 700 }}>
                                ✓ Min met
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 10,
                    }}
                  >
                    <h3 style={{ margin: 0, fontSize: 14 }}>
                      Recorded Today: {selectedProgram.behaviorCount} instance
                      {selectedProgram.behaviorCount !== 1 ? "s" : ""}
                    </h3>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Antecedent</th>
                          <th>Behavior</th>
                          <th>Consequence</th>
                          <th>Duration</th>
                        </tr>
                      </thead>
                      <tbody>
                        {session.abcEvents.filter(
                          (e) => e.programId === selectedProgram.id
                        ).length === 0 ? (
                          <tr>
                            <td colSpan={5} style={{ color: "var(--ink-soft)" }}>
                              No detailed ABC records logged for this behavior yet. Use
                              "+ Log ABC Event" or "Quick +1 Frequency" above.
                            </td>
                          </tr>
                        ) : (
                          session.abcEvents
                            .filter((e) => e.programId === selectedProgram.id)
                            .map((ev) => (
                              <tr key={ev.id}>
                                <td className="mono" style={{ whiteSpace: "nowrap" }}>
                                  {new Date(ev.timestamp).toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </td>
                                <td>{ev.antecedent}</td>
                                <td>{ev.behavior}</td>
                                <td>{ev.consequence}</td>
                                <td className="mono">{ev.durationSec}s</td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Session Clinical Note draft */}
              <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px solid var(--border)" }}>
                <label className="form-label" htmlFor="session-note-box">
                  Live Session Note Draft (saved locally to IndexedDB)
                </label>
                <textarea
                  id="session-note-box"
                  className="form-textarea"
                  value={session.clinicalNote}
                  disabled={isLocked}
                  onChange={(e) => onUpdateNote(e.target.value)}
                />
              </div>
            </>
          )}
        </section>
      </div>

      {/* End Session & Offline Caregiver Signature Modal */}
      {showSignModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 17 }}>
                  End Session &amp; Caregiver Signature
                </h3>
                <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                  Network: <strong>{networkProfile.shortLabel}</strong> · Sync Mode:{" "}
                  <strong>
                    {syncMode === "local_first" ? "Local-First Outbox" : "Naive Direct Sync"}
                  </strong>
                </div>
              </div>
              <button className="btn btn-sm" onClick={() => setShowSignModal(false)}>
                Close
              </button>
            </div>
            <div className="modal-body">
              <div
                style={{
                  background: "var(--surface-subtle)",
                  borderRadius: 10,
                  padding: "10px 14px",
                  marginBottom: 14,
                  fontSize: 12,
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <span>
                  Learner: <strong>{session.clientFullLabel}</strong>
                </span>
                <span>
                  Trials: <strong>{stats.totalTrials}</strong> ({stats.independentPct}% ind.)
                </span>
                <span>
                  Behaviors: <strong>{stats.totalBehaviors}</strong>
                </span>
              </div>

              {!networkProfile.online && syncMode === "local_first" && (
                <div className="callout-banner success" style={{ marginBottom: 14 }}>
                  Device is offline — signature will be sealed locally with a SHA-256
                  integrity hash in IndexedDB and queued strictly after all earlier
                  trial operations.
                </div>
              )}

              {signError && (
                <div className="callout-banner danger" style={{ marginBottom: 14 }}>
                  {signError}
                </div>
              )}

              <div className="two-col" style={{ gap: 12 }}>
                <div className="form-field">
                  <label className="form-label" htmlFor="cg-name">
                    Caregiver Full Name
                  </label>
                  <input
                    id="cg-name"
                    className="form-input"
                    value={caregiverName}
                    onChange={(e) => setCaregiverName(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="cg-rel">
                    Relationship
                  </label>
                  <input
                    id="cg-rel"
                    className="form-input"
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="cg-note">
                  Final Session Note
                </label>
                <textarea
                  id="cg-note"
                  className="form-textarea"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                />
              </div>

              <div className="form-field">
                <span className="form-label">Caregiver Verification Signature</span>
                <SignaturePad onChange={setSigData} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setShowSignModal(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={signSubmitting}
                onClick={handleSubmitSign}
              >
                {signSubmitting ? (
                  <>
                    <span className="spinner" /> Saving Signature...
                  </>
                ) : syncMode === "local_first" ? (
                  "Seal Signature & Queue Sync"
                ) : (
                  "Submit Signature Over Network"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ABC Modal */}
      {showAbcModal && selectedProgram && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 16 }}>
                Log ABC Event — {selectedProgram.name}
              </h3>
              <button className="btn btn-sm" onClick={() => setShowAbcModal(false)}>
                Close
              </button>
            </div>
            <div className="modal-body">
              <div className="form-field">
                <label className="form-label">Antecedent</label>
                <input
                  className="form-input"
                  value={abcAntecedent}
                  onChange={(e) => setAbcAntecedent(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">Behavior Topography</label>
                <input
                  className="form-input"
                  value={abcBehavior}
                  onChange={(e) => setAbcBehavior(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">Consequence</label>
                <input
                  className="form-input"
                  value={abcConsequence}
                  onChange={(e) => setAbcConsequence(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">Duration (seconds)</label>
                <input
                  type="number"
                  min={0}
                  className="form-input"
                  value={abcDuration}
                  onChange={(e) => setAbcDuration(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setShowAbcModal(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleSubmitAbc}>
                Save ABC Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
