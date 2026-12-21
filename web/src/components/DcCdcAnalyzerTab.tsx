import React, { useMemo, useState } from "react";
import { computeDcCdc } from "../../../src/dcCdcMath";
import { CLINICAL_DC_CDC_PRESETS } from "../../../src/sampleData";
import { computeSessionStats } from "../../../src/syncEngine";
import type { PreferredDirection, SessionState } from "../../../src/types";
import { DcCdcChart } from "./DcCdcChart";

interface DcCdcAnalyzerTabProps {
  session: SessionState;
}

function parseNumberSeries(raw: string): number[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isFinite(n));
}

export const DcCdcAnalyzerTab: React.FC<DcCdcAnalyzerTabProps> = ({ session }) => {
  const [presetId, setPresetId] = useState(CLINICAL_DC_CDC_PRESETS[0].id);
  const [direction, setDirection] = useState<PreferredDirection>(
    CLINICAL_DC_CDC_PRESETS[0].direction
  );
  const [metricUnit, setMetricUnit] = useState(CLINICAL_DC_CDC_PRESETS[0].metricUnit);
  const [baselineText, setBaselineText] = useState(
    CLINICAL_DC_CDC_PRESETS[0].baseline.join(", ")
  );
  const [interventionText, setInterventionText] = useState(
    CLINICAL_DC_CDC_PRESETS[0].intervention.join(", ")
  );
  const [showCdcShift, setShowCdcShift] = useState(true);
  const [pushedNotice, setPushedNotice] = useState<string | null>(null);

  const sessionStats = useMemo(() => computeSessionStats(session), [session]);

  const handleSelectPreset = (id: string) => {
    const p = CLINICAL_DC_CDC_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPresetId(p.id);
    setDirection(p.direction);
    setMetricUnit(p.metricUnit);
    setBaselineText(p.baseline.join(", "));
    setInterventionText(p.intervention.join(", "));
    setPushedNotice(null);
  };

  const handlePushLiveSession = () => {
    const liveVal =
      direction === "higher"
        ? sessionStats.independentPct
        : sessionStats.totalBehaviors;
    const current = parseNumberSeries(interventionText);
    const updated = [...current, liveVal];
    setInterventionText(updated.join(", "));
    setPushedNotice(
      `Appended live ${session.clientAlias} session value (${liveVal}${
        direction === "higher" ? "% independent" : " behaviors"
      }) as Intervention Session #${updated.length}.`
    );
  };

  const baseline = useMemo(() => parseNumberSeries(baselineText), [baselineText]);
  const intervention = useMemo(
    () => parseNumberSeries(interventionText),
    [interventionText]
  );

  const result = useMemo(
    () => computeDcCdc(baseline, intervention, direction),
    [baseline, intervention, direction]
  );

  return (
    <div>
      <div className="callout-banner info">
        <div>
          <strong>Interactive Dual-Criteria (DC) &amp; Conservative Dual-Criteria (CDC) Analyzer:</strong>{" "}
          turns Finni Health's static clinician DC/CDC worksheet into a live single-case
          projection graph using baseline mean, quarter-intersect split-middle trend,
          and the ±0.25 sample SD conservative shift (Fisher, Kelley, &amp; Lomas, 2003).
        </div>
        <button className="btn btn-primary btn-sm" onClick={handlePushLiveSession}>
          + Push Live {session.clientAlias} Session (
          {direction === "higher"
            ? `${sessionStats.independentPct}%`
            : `${sessionStats.totalBehaviors} beh.`}
          )
        </button>
      </div>

      {pushedNotice && (
        <div className="callout-banner success">{pushedNotice}</div>
      )}

      {/* Preset strip */}
      <div className="preset-strip">
        {CLINICAL_DC_CDC_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`preset-btn ${presetId === preset.id ? "active" : ""}`}
            onClick={() => handleSelectPreset(preset.id)}
          >
            {preset.name}
          </button>
        ))}
      </div>

      {/* Controls + Chart */}
      <div className="two-col" style={{ gridTemplateColumns: "340px 1fr" }}>
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Ordered Phase Inputs</h3>
          </div>
          <div className="card-body">
            <div className="form-field">
              <label className="form-label" htmlFor="dc-baseline">
                Baseline Values (comma-separated, min 3)
              </label>
              <input
                id="dc-baseline"
                className="form-input mono"
                value={baselineText}
                onChange={(e) => setBaselineText(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="dc-intervention">
                Intervention Values (comma-separated)
              </label>
              <input
                id="dc-intervention"
                className="form-input mono"
                value={interventionText}
                onChange={(e) => setInterventionText(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">Preferred Clinical Direction</label>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${direction === "higher" ? "btn-primary" : ""}`}
                  onClick={() => setDirection("higher")}
                >
                  Higher Preferred (Skill ↑)
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${direction === "lower" ? "btn-primary" : ""}`}
                  onClick={() => setDirection("lower")}
                >
                  Lower Preferred (Behavior ↓)
                </button>
              </div>
            </div>

            <div className="form-field" style={{ marginTop: 14 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={showCdcShift}
                  onChange={(e) => setShowCdcShift(e.target.checked)}
                />
                <span style={{ fontWeight: 600, fontSize: 13 }}>
                  Overlay ±0.25 SD Conservative Shift (CDC)
                </span>
              </label>
            </div>

            {result.valid && (
              <div
                style={{
                  marginTop: 16,
                  paddingTop: 14,
                  borderTop: "1px solid var(--border)",
                  fontSize: 12,
                  display: "grid",
                  gap: 6,
                }}
              >
                <div>
                  Baseline Mean:{" "}
                  <strong className="mono">{result.baselineMean.toFixed(2)}</strong>
                </div>
                <div>
                  Sample SD (n−1):{" "}
                  <strong className="mono">{result.baselineSampleSd.toFixed(2)}</strong>
                </div>
                <div>
                  CDC Shift (±0.25s):{" "}
                  <strong className="mono">
                    {result.sdShift >= 0 ? "+" : ""}
                    {result.sdShift.toFixed(2)}
                  </strong>
                </div>
                <div>
                  Split-Middle Line:{" "}
                  <strong className="mono">
                    y = {result.splitMiddleSlope.toFixed(2)}x +{" "}
                    {result.splitMiddleIntercept.toFixed(2)}
                  </strong>
                </div>
                <div>
                  One-tailed Binomial p (0.5):{" "}
                  <strong className="mono">{result.binomialOneTailedP.toFixed(4)}</strong>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Single-Case DC / CDC Visual Projection</h3>
            {result.valid && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span className="status-chip queued">
                  DC: {result.dcCount}/{result.interventionCount}
                </span>
                <span
                  className={`status-chip ${
                    result.cdcMeetsFisherThreshold ? "good" : "warn"
                  }`}
                >
                  CDC: {result.cdcCount}/{result.interventionCount}
                  {result.fisherCriticalCount !== null
                    ? ` (Fisher cutoff: ${result.fisherCriticalCount})`
                    : ""}
                </span>
              </div>
            )}
          </div>
          <div className="card-body">
            <DcCdcChart
              result={result}
              metricUnit={metricUnit}
              showCdcShift={showCdcShift}
            />
            <div
              style={{
                marginTop: 14,
                padding: "10px 12px",
                background: "#faf8f4",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
                color: "var(--ink-muted)",
              }}
            >
              <strong>Clinical Visual Analysis Guardrail:</strong> DC and CDC counts
              summarize points strictly beyond projected baseline mean and split-middle
              trend lines. They do not replace qualified BCBA visual inspection of
              level, trend, variability, immediacy of effect, overlap, consistency,
              phase-change logic, and client experience.
            </div>
          </div>
        </div>
      </div>

      {/* Point-by-point ledger */}
      {result.valid && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-header">
            <h3 className="card-title">Point-by-Point Projection Ledger</h3>
            <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
              Strict inequality enforced (ties on projected line do not qualify)
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Session #</th>
                  <th>Observed</th>
                  <th>Projected Mean (DC)</th>
                  <th>Projected Trend (DC)</th>
                  <th>CDC Mean (±0.25s)</th>
                  <th>CDC Trend (±0.25s)</th>
                  <th>Classification</th>
                </tr>
              </thead>
              <tbody>
                {result.points.map((pt) => (
                  <tr key={pt.index}>
                    <td className="mono">#{pt.index}</td>
                    <td className="mono" style={{ fontWeight: 700 }}>
                      {pt.value}
                    </td>
                    <td className="mono">{pt.projectedMean.toFixed(2)}</td>
                    <td className="mono">{pt.projectedTrend.toFixed(2)}</td>
                    <td className="mono">{pt.cdcMean.toFixed(2)}</td>
                    <td className="mono">{pt.cdcTrend.toFixed(2)}</td>
                    <td>
                      <span
                        className={`status-chip ${
                          pt.meetsCdc ? "good" : pt.meetsDc ? "warn" : "bad"
                        }`}
                      >
                        {pt.label}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
