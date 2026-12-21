import React, { useEffect, useState } from "react";
import { runChaosBenchmarkSuite } from "../../../src/chaosBenchmark";
import type { BenchmarkSummary } from "../../../src/types";

export const ChaosBenchmarkTab: React.FC = () => {
  const [summary, setSummary] = useState<BenchmarkSummary | null>(null);
  const [running, setRunning] = useState(false);

  const execute = async () => {
    setRunning(true);
    const res = await runChaosBenchmarkSuite();
    setSummary(res);
    setRunning(false);
  };

  useEffect(() => {
    void execute();
  }, []);

  return (
    <div>
      <div className="callout-banner info">
        <div>
          <strong>Deterministic 12-Scenario Chaos Evaluation:</strong> replays the
          exact same seeded home-visit network faults (basement LTE drops, lost HTTP
          200 ACKs, offline caregiver signatures, browser reloads, Cloud Run 503s,
          and 401 Firebase token expiry) through both{" "}
          <strong>Naive Direct Sync</strong> and{" "}
          <strong>Local-First Idempotent Outbox</strong>.
        </div>
        <button
          className="btn btn-primary btn-sm"
          onClick={execute}
          disabled={running}
        >
          {running ? "Running..." : "Re-Run 12-Scenario Suite"}
        </button>
      </div>

      {summary && (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">State Parity (12 Scenarios)</div>
              <div className="kpi-value good">
                {summary.totals.localFirstParityCount}/12 vs{" "}
                <span style={{ color: "var(--red)" }}>
                  {summary.totals.naiveParityCount}/12
                </span>
              </div>
              <div className="kpi-sub">Local-First vs. Naive Direct Sync</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Lost Operations</div>
              <div className="kpi-value good">
                {summary.totals.localFirstTotalLost} vs{" "}
                <span style={{ color: "var(--red)" }}>
                  {summary.totals.naiveTotalLost}
                </span>
              </div>
              <div className="kpi-sub">Zero clinical trials or notes dropped</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Duplicate Trials Created</div>
              <div className="kpi-value good">
                {summary.totals.localFirstTotalDuplicates} vs{" "}
                <span style={{ color: "var(--red)" }}>
                  {summary.totals.naiveTotalDuplicates}
                </span>
              </div>
              <div className="kpi-sub">
                {summary.totals.localFirstDuplicatesBlocked} replays deduplicated by{" "}
                <span className="mono">clientOpId</span>
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Avg UI Blocked Time</div>
              <div className="kpi-value good">
                {summary.totals.localFirstAvgBlockedMs}ms vs{" "}
                <span style={{ color: "var(--red)" }}>
                  {(summary.totals.naiveAvgBlockedMs / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="kpi-sub">
                Caregiver signature failures: {summary.totals.localFirstSignatureFailures}{" "}
                vs {summary.totals.naiveSignatureFailures}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Per-Scenario Chaos Scorecard</h3>
              <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                Same engine verified in <span className="mono">tests/orbitSync.test.ts</span>
              </span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Scenario</th>
                    <th>Ops</th>
                    <th>Naive Blocked</th>
                    <th>Naive Lost / Dups</th>
                    <th>Naive Parity</th>
                    <th>Outbox Blocked</th>
                    <th>Outbox Lost / Dups</th>
                    <th>Outbox Parity</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.scenarios.map((sc) => (
                    <tr key={sc.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{sc.name}</div>
                        <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                          {sc.description}
                        </div>
                      </td>
                      <td className="mono">{sc.opsSubmitted}</td>
                      <td className="mono" style={{ color: "var(--red)" }}>
                        {(sc.naive.uiBlockedMs / 1000).toFixed(1)}s
                      </td>
                      <td className="mono">
                        {sc.naive.opsLost} lost · {sc.naive.duplicateTrialsCreated} dup
                        {sc.naive.signatureFailed && (
                          <div style={{ color: "var(--red)", fontSize: 11 }}>
                            Signature failed
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`status-chip ${sc.naive.stateParity ? "good" : "bad"}`}
                        >
                          {sc.naive.stateParity ? "PASS" : "DRIFT"}
                        </span>
                      </td>
                      <td className="mono" style={{ color: "var(--green)" }}>
                        {sc.localFirst.uiBlockedMs}ms
                      </td>
                      <td className="mono">
                        {sc.localFirst.opsLost} lost · {sc.localFirst.duplicateTrialsCreated} dup
                        {sc.localFirst.duplicatesBlockedByIdempotency > 0 && (
                          <div style={{ color: "var(--green)", fontSize: 11 }}>
                            {sc.localFirst.duplicatesBlockedByIdempotency} deduped
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`status-chip ${
                            sc.localFirst.stateParity ? "good" : "bad"
                          }`}
                        >
                          {sc.localFirst.stateParity ? "MATCH ✓" : "DRIFT"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
