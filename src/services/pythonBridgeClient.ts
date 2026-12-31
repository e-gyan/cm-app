export interface PythonCapabilities {
  forecasting: boolean;
  excel_export: boolean;
  pdf_certificates: boolean;
  portrait_cutout: boolean;
}

export interface PythonServiceStatus {
  configured: boolean;
  online: boolean;
  version?: string;
  pythonVersion?: string;
  hint?: string;
  capabilities: PythonCapabilities;
}

export interface PythonForecastStep {
  date: string;
  month_label: string;
  expected: number;
  lower: number;
  upper: number;
  seasonal_index: number;
}

export interface PythonForecastResult {
  engine: string;
  model_name: string;
  sample_count: number;
  horizon_weeks: number;
  next_sunday_expected: number;
  next_sunday_lower: number;
  next_sunday_upper: number;
  horizon_avg: number;
  weekly_slope: number;
  trend_direction: "GROWING" | "STEADY" | "SOFTENING" | string;
  confidence_pct: number;
  seasonality_active: boolean;
  summary_note: string;
  trajectory: PythonForecastStep[];
}

export interface PythonExcelPayload {
  title: string;
  scope_label: string;
  generated_date: string;
  summary_rows: Array<{ metric: string; value: string }>;
  church_rows: Array<{
    church: string;
    active_children: number;
    shepherds: number;
    latest_attendance: number;
    avg_attendance: number;
  }>;
  attendance_rows: Array<{
    date: string;
    church: string;
    total: number;
    members: number;
    fnf: number;
    visitors: number;
    shepherds: number;
    lc_venue: string;
  }>;
}

const OFFLINE_STATUS: PythonServiceStatus = {
  configured: false,
  online: false,
  capabilities: {
    forecasting: false,
    excel_export: false,
    pdf_certificates: false,
    portrait_cutout: false,
  },
};

let cachedStatus: PythonServiceStatus | null = null;
let cachedAtMs = 0;
const STATUS_TTL_MS = 60_000;

export const getPythonComputeStatus = async (
  forceRefresh: boolean = false,
  wake: boolean = false,
): Promise<PythonServiceStatus> => {
  if (typeof window !== "undefined" && navigator.onLine === false) {
    return OFFLINE_STATUS;
  }
  const now = Date.now();
  if (!forceRefresh && cachedStatus && now - cachedAtMs < STATUS_TTL_MS) {
    return cachedStatus;
  }

  try {
    const res = await fetch(wake ? "/api/py/status?wake=1" : "/api/py/status", {
      method: "GET",
      credentials: "same-origin",
    });
    if (!res.ok) {
      cachedStatus = OFFLINE_STATUS;
      cachedAtMs = now;
      return OFFLINE_STATUS;
    }
    const data = (await res.json()) as PythonServiceStatus;
    cachedStatus = {
      configured: Boolean(data?.configured),
      online: Boolean(data?.online),
      version: data?.version,
      pythonVersion: data?.pythonVersion,
      hint: data?.hint,
      capabilities: {
        forecasting: Boolean(data?.capabilities?.forecasting),
        excel_export: Boolean(data?.capabilities?.excel_export),
        pdf_certificates: Boolean(data?.capabilities?.pdf_certificates),
        portrait_cutout: Boolean(data?.capabilities?.portrait_cutout),
      },
    };
    cachedAtMs = now;
    return cachedStatus;
  } catch {
    cachedStatus = OFFLINE_STATUS;
    cachedAtMs = now;
    return OFFLINE_STATUS;
  }
};

export const requestPythonForecast = async (params: {
  points: Array<{
    date: string;
    total: number;
    members?: number;
    fnf?: number;
    visitors?: number;
    teachers?: number;
  }>;
  horizonWeeks?: number;
  churchLabel?: string;
}): Promise<PythonForecastResult | null> => {
  if (!params.points || params.points.length < 3) return null;
  const status = await getPythonComputeStatus();
  if (!status.online || !status.capabilities.forecasting) return null;

  try {
    const res = await fetch("/api/py/forecast", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        points: params.points.map((p) => ({
          date: p.date,
          total: p.total,
          members: p.members || 0,
          fnf: p.fnf || 0,
          visitors: p.visitors || 0,
          teachers: p.teachers || 0,
        })),
        horizon_weeks: params.horizonWeeks || 8,
        church_label: params.churchLabel || "CM",
      }),
    });
    if (!res.ok) return null;
    return (await res.json()) as PythonForecastResult;
  } catch {
    return null;
  }
};

export const downloadPythonExcelWorkbook = async (
  payload: PythonExcelPayload,
): Promise<{ ok: boolean; error?: string }> => {
  const status = await getPythonComputeStatus();
  if (!status.online || !status.capabilities.excel_export) {
    return { ok: false, error: "Python Excel export service is not connected." };
  }

  try {
    const res = await fetch("/api/py/export-excel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { ok: false, error: "Could not generate Excel workbook." };
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const safeName =
      payload.title.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 60) || "CMD_Report";
    link.download = `${safeName}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error while exporting Excel workbook." };
  }
};

/**
 * Attempts fast server-side portrait cutout via Python `rembg` ONLY if online.
 * Returns null immediately when offline so PhotoStudioModal falls back cleanly to local Web Worker.
 */
export const tryPythonPortraitCutout = async (
  imageDataUrl: string,
): Promise<string | null> => {
  const status = await getPythonComputeStatus();
  if (!status.online || !status.capabilities.portrait_cutout) {
    return null;
  }

  try {
    const res = await fetch("/api/py/cutout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ image_data_url: imageDataUrl }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.ok && typeof data?.imageDataUrl === "string" && data.imageDataUrl.startsWith("data:image/")) {
      return data.imageDataUrl;
    }
    return null;
  } catch {
    return null;
  }
};
