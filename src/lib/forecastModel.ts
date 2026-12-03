export type ForecastTimeRange = "2W" | "1M" | "3M" | "YTD" | "1Y";

export interface AttendancePoint {
  dateStr: string;
  members: number;
  fnf: number;
  visitors: number;
  teachers: number;
  total: number;
}

export interface CategoryForecast {
  nextSunday: number;
  horizonAvg: number;
  baselineAvg: number;
  target: number;
  low: number;
  high: number;
  deltaPct: number;
}

export interface HorizonStep {
  step: number;
  dateStr: string;
  label: string;
  predicted: number;
  low: number;
  high: number;
}

export interface EnsembleForecastResult {
  timeRange: ForecastTimeRange;
  periodLabel: string;
  horizonWeeks: number;
  sampleCount: number;
  modelName: string;
  confidencePct: number;
  mapePct: number;
  weeklySlope: number;
  trend: "UP" | "DOWN" | "STABLE";
  growthRatePct: number;
  seasonalFactorApplied: boolean;
  total: CategoryForecast;
  members: CategoryForecast;
  fnf: CategoryForecast;
  visitors: CategoryForecast;
  teachers: CategoryForecast;
  trajectory: HorizonStep[];
}

interface PeriodHyperParams {
  label: string;
  trainMaxPoints: number;
  horizonWeeks: number;
  alpha: number; // level smoothing
  beta: number;  // trend smoothing
  phi: number;   // trend damping
  decay: number; // recency weight for weighted ridge regression
  ridgeLambda: number;
  stretchPct: number;
}

const PERIOD_PARAMS: Record<ForecastTimeRange, PeriodHyperParams> = {
  "2W": {
    label: "2-Week Tactical",
    trainMaxPoints: 6,
    horizonWeeks: 2,
    alpha: 0.55,
    beta: 0.25,
    phi: 0.85,
    decay: 0.78,
    ridgeLambda: 1.5,
    stretchPct: 1.04,
  },
  "1M": {
    label: "1-Month Operational",
    trainMaxPoints: 12,
    horizonWeeks: 4,
    alpha: 0.42,
    beta: 0.2,
    phi: 0.88,
    decay: 0.85,
    ridgeLambda: 2.0,
    stretchPct: 1.05,
  },
  "3M": {
    label: "3-Month Quarterly",
    trainMaxPoints: 24,
    horizonWeeks: 6,
    alpha: 0.32,
    beta: 0.15,
    phi: 0.9,
    decay: 0.9,
    ridgeLambda: 3.0,
    stretchPct: 1.06,
  },
  YTD: {
    label: "Year-to-Date Strategic",
    trainMaxPoints: 52,
    horizonWeeks: 8,
    alpha: 0.26,
    beta: 0.12,
    phi: 0.92,
    decay: 0.93,
    ridgeLambda: 4.0,
    stretchPct: 1.07,
  },
  "1Y": {
    label: "Annual Long-Range",
    trainMaxPoints: 52,
    horizonWeeks: 8,
    alpha: 0.24,
    beta: 0.1,
    phi: 0.92,
    decay: 0.94,
    ridgeLambda: 4.5,
    stretchPct: 1.08,
  },
};

const getWeekOfMonthBucket = (dateStr: string): number => {
  const parts = dateStr.split("-").map(Number);
  const day = parts[2] || 1;
  return Math.min(3, Math.floor((day - 1) / 7)); // 0..3 (1st..4th+ Sunday)
};

const addDaysIso = (dateStr: string, days: number): string => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
};

const formatShortDate = (dateStr: string): string => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

/**
 * Holt's Damped Double Exponential Smoothing (level + damped trend)
 */
const runHoltDamped = (
  values: number[],
  horizon: number,
  alpha: number,
  beta: number,
  phi: number
): { forecasts: number[]; oneStepFitted: number[]; slope: number } => {
  const n = values.length;
  if (n === 0) return { forecasts: Array(horizon).fill(0), oneStepFitted: [], slope: 0 };
  if (n === 1) return { forecasts: Array(horizon).fill(values[0]), oneStepFitted: [values[0]], slope: 0 };

  let level = values[0];
  let trend = values[1] - values[0];
  const oneStepFitted: number[] = [values[0]];

  for (let i = 1; i < n; i++) {
    const fitted = level + phi * trend;
    oneStepFitted.push(Math.max(0, fitted));
    const prevLevel = level;
    level = alpha * values[i] + (1 - alpha) * (level + phi * trend);
    trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
  }

  const forecasts: number[] = [];
  let dampedSum = 0;
  for (let h = 1; h <= horizon; h++) {
    dampedSum += Math.pow(phi, h);
    forecasts.push(Math.max(0, level + dampedSum * trend));
  }

  return { forecasts, oneStepFitted, slope: trend };
};

/**
 * Exponentially Weighted Ridge Regression (robust linear trend against outliers)
 */
const runWeightedRidge = (
  values: number[],
  horizon: number,
  decay: number,
  lambda: number
): { forecasts: number[]; slope: number } => {
  const n = values.length;
  if (n === 0) return { forecasts: Array(horizon).fill(0), slope: 0 };
  if (n === 1) return { forecasts: Array(horizon).fill(values[0]), slope: 0 };

  let sumW = 0;
  let sumWX = 0;
  let sumWY = 0;
  const weights: number[] = [];

  for (let i = 0; i < n; i++) {
    const w = Math.pow(decay, n - 1 - i);
    weights.push(w);
    sumW += w;
    sumWX += w * i;
    sumWY += w * values[i];
  }

  const meanX = sumWX / sumW;
  const meanY = sumWY / sumW;

  let covXY = 0;
  let varX = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    covXY += weights[i] * dx * (values[i] - meanY);
    varX += weights[i] * dx * dx;
  }

  // L2 regularization shrinks extreme slopes on short/noisy windows
  const slope = covXY / (varX + lambda);
  const intercept = meanY - slope * meanX;

  const forecasts: number[] = [];
  for (let h = 1; h <= horizon; h++) {
    // Gently damp extrapolation beyond 2 steps
    const effectiveH = h <= 2 ? h : 2 + (h - 2) * 0.7;
    forecasts.push(Math.max(0, intercept + slope * (n - 1 + effectiveH)));
  }

  return { forecasts, slope };
};

/**
 * Week-of-month seasonal additive offsets (dampened to avoid overfitting)
 */
const computeSeasonalOffsets = (
  dates: string[],
  values: number[]
): { offsets: number[]; applied: boolean } => {
  if (values.length < 8) {
    return { offsets: [0, 0, 0, 0], applied: false };
  }
  const overallMean = values.reduce((a, b) => a + b, 0) / values.length;
  const buckets: number[][] = [[], [], [], []];
  for (let i = 0; i < values.length; i++) {
    buckets[getWeekOfMonthBucket(dates[i])].push(values[i] - overallMean);
  }
  const offsets = buckets.map((arr) => {
    if (arr.length < 2) return 0;
    const raw = arr.reduce((a, b) => a + b, 0) / arr.length;
    // Shrink seasonal effect toward 0 by 50% for stability
    return raw * 0.5;
  });
  return { offsets, applied: true };
};

const forecastSeries = (
  dates: string[],
  values: number[],
  futureDates: string[],
  params: PeriodHyperParams,
  applyStretch: boolean
): {
  summary: CategoryForecast;
  stepPredictions: { predicted: number; low: number; high: number }[];
  slope: number;
  mapePct: number;
  seasonalApplied: boolean;
} => {
  const n = values.length;
  const holt = runHoltDamped(
    values,
    params.horizonWeeks,
    params.alpha,
    params.beta,
    params.phi
  );
  const ridge = runWeightedRidge(
    values,
    params.horizonWeeks,
    params.decay,
    params.ridgeLambda
  );
  const seasonal = computeSeasonalOffsets(dates, values);

  // Compute residual standard error and sMAPE from walk-forward Holt fitted values
  let sqErrSum = 0;
  let smapeSum = 0;
  let validErrCount = 0;
  for (let i = 1; i < n; i++) {
    const actual = values[i];
    const pred = holt.oneStepFitted[i];
    const diff = actual - pred;
    sqErrSum += diff * diff;
    const denom = Math.abs(actual) + Math.abs(pred);
    if (denom > 0) {
      smapeSum += (2 * Math.abs(diff)) / denom;
      validErrCount++;
    }
  }

  const rmse = validErrCount > 0 ? Math.sqrt(sqErrSum / validErrCount) : Math.max(1, (values[n - 1] || 0) * 0.1);
  const mapePct = validErrCount > 0 ? Math.min(60, Math.round((smapeSum / validErrCount) * 100)) : 12;

  // Ensemble weights: 60% Holt Damped + 40% Weighted Ridge + damped seasonal offset
  const stepPredictions = futureDates.map((fDate, idx) => {
    const h = idx + 1;
    const blended = 0.6 * holt.forecasts[idx] + 0.4 * ridge.forecasts[idx];
    const seasonalAdj = seasonal.applied
      ? seasonal.offsets[getWeekOfMonthBucket(fDate)]
      : 0;
    const predicted = Math.max(0, Math.round(blended + seasonalAdj));
    const margin = Math.max(1, Math.round(1.28 * rmse * Math.sqrt(h * 0.75)));
    return {
      predicted,
      low: Math.max(0, predicted - margin),
      high: predicted + margin,
    };
  });

  const nextStep = stepPredictions[0] || { predicted: 0, low: 0, high: 0 };
  const horizonAvg = Math.round(
    stepPredictions.reduce((sum, s) => sum + s.predicted, 0) /
      Math.max(1, stepPredictions.length)
  );
  const baselineAvg = Math.round(
    values.reduce((sum, v) => sum + v, 0) / Math.max(1, n)
  );
  const baseForTarget = Math.max(nextStep.predicted, baselineAvg);
  const target = applyStretch
    ? Math.ceil(baseForTarget * params.stretchPct)
    : Math.max(nextStep.predicted, baselineAvg);

  const deltaPct =
    baselineAvg > 0
      ? Math.round(((nextStep.predicted - baselineAvg) / baselineAvg) * 100)
      : 0;

  return {
    summary: {
      nextSunday: nextStep.predicted,
      horizonAvg,
      baselineAvg,
      target,
      low: nextStep.low,
      high: nextStep.high,
      deltaPct,
    },
    stepPredictions,
    slope: 0.6 * holt.slope + 0.4 * ridge.slope,
    mapePct,
    seasonalApplied: seasonal.applied,
  };
};

/**
 * Computes a period-aware ensemble attendance forecast across all categories.
 * Input points must be sorted chronologically (oldest -> newest).
 */
export const computeEnsembleForecast = (
  chronologicalPoints: AttendancePoint[],
  timeRange: ForecastTimeRange
): EnsembleForecastResult | null => {
  if (!chronologicalPoints || chronologicalPoints.length === 0) return null;

  const params = PERIOD_PARAMS[timeRange] || PERIOD_PARAMS["1M"];
  const windowPoints = chronologicalPoints.slice(-params.trainMaxPoints);
  const dates = windowPoints.map((p) => p.dateStr);
  const lastDateStr = dates[dates.length - 1];

  const futureDates: string[] = [];
  for (let h = 1; h <= params.horizonWeeks; h++) {
    futureDates.push(addDaysIso(lastDateStr, h * 7));
  }

  const membersRes = forecastSeries(
    dates,
    windowPoints.map((p) => p.members),
    futureDates,
    params,
    true
  );
  const fnfRes = forecastSeries(
    dates,
    windowPoints.map((p) => p.fnf),
    futureDates,
    params,
    true
  );
  const visitorsRes = forecastSeries(
    dates,
    windowPoints.map((p) => p.visitors),
    futureDates,
    params,
    true
  );
  const teachersRes = forecastSeries(
    dates,
    windowPoints.map((p) => p.teachers),
    futureDates,
    params,
    false
  );
  const totalRes = forecastSeries(
    dates,
    windowPoints.map((p) => p.total),
    futureDates,
    params,
    true
  );

  // Keep category targets coherent with total target
  const coherentTotalTarget =
    membersRes.summary.target +
    fnfRes.summary.target +
    visitorsRes.summary.target +
    teachersRes.summary.target;

  const totalSummary: CategoryForecast = {
    ...totalRes.summary,
    target: Math.max(totalRes.summary.target, coherentTotalTarget),
  };

  // Sample-size adjusted confidence score (55%..96%)
  const sampleFactor = Math.min(1, windowPoints.length / 8);
  const rawAccuracy = Math.max(40, 100 - totalRes.mapePct);
  const confidencePct = Math.min(
    96,
    Math.max(55, Math.round(rawAccuracy * (0.72 + 0.28 * sampleFactor)))
  );

  const lastActualTotal = windowPoints[windowPoints.length - 1]?.total || 0;
  const growthRatePct =
    lastActualTotal > 0
      ? Math.round(((totalSummary.nextSunday - lastActualTotal) / lastActualTotal) * 100)
      : 0;

  const trend: "UP" | "DOWN" | "STABLE" =
    totalRes.slope > 0.35 ? "UP" : totalRes.slope < -0.35 ? "DOWN" : "STABLE";

  const trajectory: HorizonStep[] = futureDates.map((fDate, idx) => ({
    step: idx + 1,
    dateStr: fDate,
    label: formatShortDate(fDate),
    predicted: totalRes.stepPredictions[idx].predicted,
    low: totalRes.stepPredictions[idx].low,
    high: totalRes.stepPredictions[idx].high,
  }));

  return {
    timeRange,
    periodLabel: params.label,
    horizonWeeks: params.horizonWeeks,
    sampleCount: windowPoints.length,
    modelName: totalRes.seasonalApplied
      ? "Holt Damped + Ridge + Seasonal Ensemble"
      : "Holt Damped + Weighted Ridge Ensemble",
    confidencePct,
    mapePct: totalRes.mapePct,
    weeklySlope: Number(totalRes.slope.toFixed(1)),
    trend,
    growthRatePct,
    seasonalFactorApplied: totalRes.seasonalApplied,
    total: totalSummary,
    members: membersRes.summary,
    fnf: fnfRes.summary,
    visitors: visitorsRes.summary,
    teachers: teachersRes.summary,
    trajectory,
  };
};
