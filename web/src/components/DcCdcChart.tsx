import React from "react";
import type { DcCdcResult } from "../../../src/types";

interface DcCdcChartProps {
  result: DcCdcResult;
  metricUnit: string;
  showCdcShift: boolean;
}

export const DcCdcChart: React.FC<DcCdcChartProps> = ({
  result,
  metricUnit,
  showCdcShift,
}) => {
  if (!result.valid) {
    return (
      <div style={{ padding: 24, color: "var(--red)", fontSize: 13 }}>
        {result.error}
      </div>
    );
  }

  const W = 780;
  const H = 340;
  const pad = { top: 28, right: 32, bottom: 48, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const totalSessions = result.baseline.length + result.intervention.length;
  const bLen = result.baseline.length;

  const projectedValues: number[] = [
    ...result.baseline,
    ...result.intervention,
    result.baselineMean,
    result.baselineMean + result.sdShift,
  ];
  for (let x = 1; x <= totalSessions; x++) {
    const t = result.splitMiddleSlope * x + result.splitMiddleIntercept;
    projectedValues.push(t, t + result.sdShift);
  }

  const rawMin = Math.min(...projectedValues);
  const rawMax = Math.max(...projectedValues);
  const span = Math.max(4, rawMax - rawMin);
  const yMin = Math.max(0, Math.floor(rawMin - span * 0.12));
  const yMax = Math.ceil(rawMax + span * 0.14);

  const xScale = (sessionIdx: number) =>
    pad.left + ((sessionIdx - 0.5) / totalSessions) * plotW;

  const yScale = (val: number) =>
    pad.top + plotH - ((val - yMin) / Math.max(1, yMax - yMin)) * plotH;

  const phaseX = pad.left + (bLen / totalSessions) * plotW;

  const baselineLinePath = result.baseline
    .map((v, i) => `${i === 0 ? "M" : "L"} ${xScale(i + 1).toFixed(1)} ${yScale(v).toFixed(1)}`)
    .join(" ");

  const interventionLinePath = result.intervention
    .map(
      (v, i) =>
        `${i === 0 ? "M" : "L"} ${xScale(bLen + i + 1).toFixed(1)} ${yScale(v).toFixed(1)}`
    )
    .join(" ");

  const yTicks = 5;
  const tickValues = Array.from({ length: yTicks + 1 }, (_, i) =>
    Math.round(yMin + ((yMax - yMin) * i) / yTicks)
  );

  const trendAtPhase =
    result.splitMiddleSlope * (bLen + 0.5) + result.splitMiddleIntercept;
  const trendAtEnd =
    result.splitMiddleSlope * totalSessions + result.splitMiddleIntercept;
  const trendAtStart = result.splitMiddleSlope * 1 + result.splitMiddleIntercept;

  const clampY = (val: number) =>
    Math.min(pad.top + plotH, Math.max(pad.top, yScale(val)));

  return (
    <div className="chart-container">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: "100%", maxWidth: 820, height: "auto", display: "block" }}
        role="img"
        aria-label="Dual-Criteria and Conservative Dual-Criteria single-case ABA chart"
      >
        {/* Phase background tint */}
        <rect
          x={pad.left}
          y={pad.top}
          width={phaseX - pad.left}
          height={plotH}
          fill="#faf7f2"
        />
        <rect
          x={phaseX}
          y={pad.top}
          width={pad.left + plotW - phaseX}
          height={plotH}
          fill="#ffffff"
        />

        {/* Horizontal gridlines */}
        {tickValues.map((tv) => {
          const y = yScale(tv);
          return (
            <g key={tv}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={y}
                y2={y}
                stroke="#ebe5dc"
                strokeWidth={1}
              />
              <text
                x={pad.left - 10}
                y={y + 4}
                textAnchor="end"
                fontSize={11}
                fill="#6b7280"
                fontFamily="JetBrains Mono, monospace"
              >
                {tv}
              </text>
            </g>
          );
        })}

        {/* Axes */}
        <line
          x1={pad.left}
          x2={pad.left}
          y1={pad.top}
          y2={pad.top + plotH}
          stroke="#9ca3af"
          strokeWidth={1.2}
        />
        <line
          x1={pad.left}
          x2={pad.left + plotW}
          y1={pad.top + plotH}
          y2={pad.top + plotH}
          stroke="#9ca3af"
          strokeWidth={1.2}
        />

        {/* Phase divider */}
        <line
          x1={phaseX}
          x2={phaseX}
          y1={pad.top}
          y2={pad.top + plotH}
          stroke="#1d232a"
          strokeWidth={1.6}
          strokeDasharray="6 4"
        />
        <text
          x={(pad.left + phaseX) / 2}
          y={pad.top + 16}
          textAnchor="middle"
          fontSize={11}
          fontWeight={700}
          fill="#5a6470"
        >
          BASELINE (n={bLen})
        </text>
        <text
          x={(phaseX + pad.left + plotW) / 2}
          y={pad.top + 16}
          textAnchor="middle"
          fontSize={11}
          fontWeight={700}
          fill="#e86320"
        >
          INTERVENTION (n={result.interventionCount})
        </text>

        {/* Baseline mean projected (DC Mean) */}
        <line
          x1={pad.left}
          x2={pad.left + plotW}
          y1={clampY(result.baselineMean)}
          y2={clampY(result.baselineMean)}
          stroke="#2563eb"
          strokeWidth={1.6}
          strokeDasharray="5 4"
        />

        {/* Split-middle trend in baseline + projected into intervention (DC Trend) */}
        <line
          x1={xScale(1)}
          x2={phaseX}
          y1={clampY(trendAtStart)}
          y2={clampY(trendAtPhase)}
          stroke="#7c3aed"
          strokeWidth={1.4}
          strokeOpacity={0.55}
        />
        <line
          x1={phaseX}
          x2={xScale(totalSessions)}
          y1={clampY(trendAtPhase)}
          y2={clampY(trendAtEnd)}
          stroke="#7c3aed"
          strokeWidth={1.8}
          strokeDasharray="5 4"
        />

        {/* Conservative Dual-Criteria (+0.25 SD / -0.25 SD) lines in intervention phase */}
        {showCdcShift && (
          <>
            <line
              x1={phaseX}
              x2={pad.left + plotW}
              y1={clampY(result.baselineMean + result.sdShift)}
              y2={clampY(result.baselineMean + result.sdShift)}
              stroke="#0f766e"
              strokeWidth={2}
            />
            <line
              x1={phaseX}
              x2={xScale(totalSessions)}
              y1={clampY(trendAtPhase + result.sdShift)}
              y2={clampY(trendAtEnd + result.sdShift)}
              stroke="#e86320"
              strokeWidth={2}
            />
          </>
        )}

        {/* Data lines */}
        <path
          d={baselineLinePath}
          fill="none"
          stroke="#4b5563"
          strokeWidth={2.2}
        />
        <path
          d={interventionLinePath}
          fill="none"
          stroke="#1d232a"
          strokeWidth={2.2}
        />

        {/* Baseline dots */}
        {result.baseline.map((v, i) => (
          <g key={`b_${i}`}>
            <circle
              cx={xScale(i + 1)}
              cy={yScale(v)}
              r={4.5}
              fill="#4b5563"
              stroke="#fff"
              strokeWidth={1.5}
            >
              <title>{`Baseline Session ${i + 1}: ${v}`}</title>
            </circle>
          </g>
        ))}

        {/* Intervention dots colored by DC/CDC qualification */}
        {result.points.map((pt) => {
          const fill = pt.meetsCdc
            ? "#15803d"
            : pt.meetsDc
            ? "#d97706"
            : "#dc2626";
          return (
            <g key={`i_${pt.index}`}>
              <circle
                cx={xScale(pt.index)}
                cy={yScale(pt.value)}
                r={5.8}
                fill={fill}
                stroke="#fff"
                strokeWidth={1.8}
              >
                <title>
                  {`Session ${pt.index}: ${pt.value} (${pt.label} | DC mean=${pt.projectedMean.toFixed(1)}, DC trend=${pt.projectedTrend.toFixed(1)}, CDC mean=${pt.cdcMean.toFixed(1)}, CDC trend=${pt.cdcTrend.toFixed(1)})`}
                </title>
              </circle>
            </g>
          );
        })}

        {/* X-axis session numbers */}
        {Array.from({ length: totalSessions }, (_, i) => i + 1).map((s) => (
          <text
            key={`x_${s}`}
            x={xScale(s)}
            y={pad.top + plotH + 18}
            textAnchor="middle"
            fontSize={11}
            fill="#6b7280"
            fontFamily="JetBrains Mono, monospace"
          >
            {s}
          </text>
        ))}

        <text
          x={pad.left + plotW / 2}
          y={H - 8}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill="#5a6470"
        >
          Session Number
        </text>
        <text
          x={16}
          y={pad.top + plotH / 2}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fill="#5a6470"
          transform={`rotate(-90 16 ${pad.top + plotH / 2})`}
        >
          {metricUnit}
        </text>
      </svg>

      <div
        style={{
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          fontSize: 12,
          color: "var(--ink-muted)",
          marginTop: 8,
          paddingTop: 8,
          borderTop: "1px solid var(--border)",
        }}
      >
        <span>
          <strong style={{ color: "#2563eb" }}>- -</strong> Projected Baseline Mean (DC)
        </span>
        <span>
          <strong style={{ color: "#7c3aed" }}>- -</strong> Split-Middle Trend (DC)
        </span>
        {showCdcShift && (
          <>
            <span>
              <strong style={{ color: "#0f766e" }}>━━</strong> CDC Mean ({result.sdShift >= 0 ? "+" : ""}
              {result.sdShift.toFixed(2)})
            </span>
            <span>
              <strong style={{ color: "#e86320" }}>━━</strong> CDC Trend ({result.sdShift >= 0 ? "+" : ""}
              {result.sdShift.toFixed(2)})
            </span>
          </>
        )}
        <span>
          <strong style={{ color: "#15803d" }}>●</strong> Meets CDC
        </span>
        <span>
          <strong style={{ color: "#d97706" }}>●</strong> Meets DC only
        </span>
        <span>
          <strong style={{ color: "#dc2626" }}>●</strong> Below criteria
        </span>
      </div>
    </div>
  );
};
