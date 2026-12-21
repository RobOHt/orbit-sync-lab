import type {
  DcCdcPointClassification,
  DcCdcResult,
  PreferredDirection,
} from "./types";

/**
 * Fisher, Kelley, & Lomas (2003) JABA Conservative Dual-Criteria critical counts
 * (minimum number of intervention points strictly beyond both shifted criteria
 * to reach the reference threshold for n intervention sessions, n = 5..25).
 */
export const FISHER_CDC_CRITICAL_COUNTS: Record<number, number> = {
  5: 5,
  6: 6,
  7: 6,
  8: 7,
  9: 8,
  10: 8,
  11: 9,
  12: 9,
  13: 10,
  14: 11,
  15: 12,
  16: 12,
  17: 13,
  18: 13,
  19: 14,
  20: 14,
  21: 15,
  22: 15,
  23: 16,
  24: 17,
  25: 17,
};

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

export function sampleStandardDeviation(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  const sumSq = values.reduce((acc, v) => acc + (v - m) ** 2, 0);
  return Math.sqrt(sumSq / (values.length - 1));
}

function binomialCoeff(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let res = 1;
  const kk = Math.min(k, n - k);
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i;
  }
  return res;
}

/**
 * Exact one-tailed binomial probability P(X >= k) under p = 0.5.
 */
export function binomialUpperTailP(n: number, k: number): number {
  if (n <= 0) return 1;
  if (k <= 0) return 1;
  if (k > n) return 0;
  let sum = 0;
  const denom = 2 ** n;
  for (let i = k; i <= n; i++) {
    sum += binomialCoeff(n, i) / denom;
  }
  return Math.min(1, Math.max(0, sum));
}

/**
 * Compute Dual-Criteria (DC) and Conservative Dual-Criteria (CDC) projections
 * using the standard ABA split-middle (quarter-intersect) baseline trend method
 * and +/- 0.25 * sample SD conservative shift.
 *
 * Baseline sessions are indexed x = 1..B.
 * Intervention sessions are indexed x = B+1..B+I.
 *
 * Split-middle construction:
 * - Even B: split cleanly into [0..B/2 - 1] and [B/2..B - 1].
 * - Odd B: drop the middle datum for the two halves (White & Haring / Fisher et al.
 *   standard split-middle quarter-intersect convention), or when B=3 use [0] and [2].
 * - Compute (x1, y1) = (median x of half 1, median y of half 1) and
 *   (x2, y2) = (median x of half 2, median y of half 2).
 * - Slope m = (y2 - y1) / (x2 - x1), raw intercept b0 = y1 - m * x1.
 * - Vertical split-middle adjustment: adjust b so the median residual of all
 *   baseline points around (m * x + b) is 0 (ensuring half of baseline points
 *   sit on or above and half on or below the split-middle line).
 */
export function computeDcCdc(
  baseline: number[],
  intervention: number[],
  direction: PreferredDirection
): DcCdcResult {
  const emptyBase: DcCdcResult = {
    valid: false,
    direction,
    baseline,
    intervention,
    baselineMean: 0,
    baselineSampleSd: 0,
    sdShift: 0,
    splitMiddleSlope: 0,
    splitMiddleIntercept: 0,
    firstHalfPoint: { x: 1, y: 0 },
    secondHalfPoint: { x: 2, y: 0 },
    dcCount: 0,
    cdcCount: 0,
    interventionCount: intervention.length,
    fisherCriticalCount: null,
    cdcMeetsFisherThreshold: false,
    binomialOneTailedP: 1,
    points: [],
  };

  if (baseline.length < 3) {
    return {
      ...emptyBase,
      error: "At least 3 baseline points are required for split-middle trend projection.",
    };
  }
  if (intervention.length < 1) {
    return {
      ...emptyBase,
      error: "At least 1 intervention point is required for classification.",
    };
  }

  const bLen = baseline.length;
  const baselineMean = mean(baseline);
  const baselineSampleSd = sampleStandardDeviation(baseline);
  const sign = direction === "higher" ? 1 : -1;
  const sdShift = sign * 0.25 * baselineSampleSd;

  const halfSize = Math.floor(bLen / 2);
  const firstHalfIndices = Array.from({ length: halfSize }, (_, i) => i + 1);
  const secondHalfStart = bLen % 2 === 0 ? halfSize : halfSize + 1;
  const secondHalfIndices = Array.from(
    { length: halfSize },
    (_, i) => secondHalfStart + i + 1
  );

  const firstHalfVals = firstHalfIndices.map((x) => baseline[x - 1]);
  const secondHalfVals = secondHalfIndices.map((x) => baseline[x - 1]);

  const x1 = median(firstHalfIndices);
  const y1 = median(firstHalfVals);
  const x2 = median(secondHalfIndices);
  const y2 = median(secondHalfVals);

  const slope = x2 === x1 ? 0 : (y2 - y1) / (x2 - x1);
  const rawIntercept = y1 - slope * x1;

  // Split-middle vertical adjustment so baseline residuals center at median 0
  const residuals = baseline.map((y, idx) => y - (slope * (idx + 1) + rawIntercept));
  const splitMiddleIntercept = rawIntercept + median(residuals);

  const points: DcCdcPointClassification[] = intervention.map((val, idx) => {
    const x = bLen + idx + 1;
    const projectedMean = baselineMean;
    const projectedTrend = slope * x + splitMiddleIntercept;
    const cdcMean = projectedMean + sdShift;
    const cdcTrend = projectedTrend + sdShift;

    const strictCheck = (v: number, lineA: number, lineB: number) =>
      direction === "higher" ? v > lineA && v > lineB : v < lineA && v < lineB;

    const meetsDc = strictCheck(val, projectedMean, projectedTrend);
    const meetsCdc = strictCheck(val, cdcMean, cdcTrend);

    const label: DcCdcPointClassification["label"] = meetsCdc
      ? "Meets CDC"
      : meetsDc
      ? "Meets DC only"
      : "Below criteria";

    return {
      index: x,
      phaseIndex: idx + 1,
      value: val,
      projectedMean,
      projectedTrend,
      cdcMean,
      cdcTrend,
      meetsDc,
      meetsCdc,
      label,
    };
  });

  const dcCount = points.filter((p) => p.meetsDc).length;
  const cdcCount = points.filter((p) => p.meetsCdc).length;
  const n = intervention.length;
  const fisherCriticalCount = FISHER_CDC_CRITICAL_COUNTS[n] ?? null;
  const cdcMeetsFisherThreshold =
    fisherCriticalCount !== null ? cdcCount >= fisherCriticalCount : false;
  const binomialOneTailedP = binomialUpperTailP(n, cdcCount);

  return {
    valid: true,
    direction,
    baseline,
    intervention,
    baselineMean,
    baselineSampleSd,
    sdShift,
    splitMiddleSlope: slope,
    splitMiddleIntercept,
    firstHalfPoint: { x: x1, y: y1 },
    secondHalfPoint: { x: x2, y: y2 },
    dcCount,
    cdcCount,
    interventionCount: n,
    fisherCriticalCount,
    cdcMeetsFisherThreshold,
    binomialOneTailedP,
    points,
  };
}
