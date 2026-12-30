"""
Children's Ministry Directorate - Optional Python FastAPI Intelligence Sidecar (Phase 3)

Capabilities:
  1. Zero-PII Seasonal Attendance Forecasting (Holt-Winters + calendar-month seasonality)
  2. Multi-Sheet Styled Excel (.xlsx) Workbook Generation (openpyxl)
  3. Print-Ready Multi-Page PDF Certificate Rendering (weasyprint, optional)
  4. Fast Server-Side Portrait Background Cutout (rembg + Pillow, optional)

Security:
  - Enforces optional shared secret header `X-Py-Service-Key` when `PY_SERVICE_SECRET` is set.
  - Strictly Zero-PII on forecasting routes (accepts only dates, integer counts, and church codes).
"""

from __future__ import annotations

import base64
import datetime as dt
import io
import math
import os
import sys
from typing import Dict, List, Optional

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

# Optional heavy libraries (auto-detected so lightweight deployments always start cleanly)
try:
    import openpyxl
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter

    HAS_OPENPYXL = True
except Exception:
    HAS_OPENPYXL = False

try:
    import weasyprint  # type: ignore

    HAS_WEASYPRINT = True
except Exception:
    HAS_WEASYPRINT = False

try:
    from PIL import Image  # type: ignore
    from rembg import remove as rembg_remove  # type: ignore

    HAS_REMBG = True
except Exception:
    HAS_REMBG = False

app = FastAPI(
    title="CMD Python Compute Sidecar",
    version="1.25.0",
    docs_url=None if os.getenv("DISABLE_DOCS") == "1" else "/docs",
)


def _verify_service_key(x_py_service_key: Optional[str]) -> None:
    expected = (os.getenv("PY_SERVICE_SECRET") or "").strip()
    if not expected:
        return
    if not x_py_service_key or x_py_service_key.strip() != expected:
        raise HTTPException(status_code=401, detail="Unauthorized sidecar request.")


# =========================================================================
# Request / Response Models
# =========================================================================


class AttendancePointModel(BaseModel):
    date: str = Field(..., min_length=8, max_length=20)
    total: int = Field(..., ge=0, le=100000)
    members: int = Field(default=0, ge=0, le=100000)
    fnf: int = Field(default=0, ge=0, le=100000)
    visitors: int = Field(default=0, ge=0, le=100000)
    teachers: int = Field(default=0, ge=0, le=100000)


class ForecastRequest(BaseModel):
    points: List[AttendancePointModel] = Field(..., min_length=1, max_length=520)
    horizon_weeks: int = Field(default=8, ge=1, le=26)
    church_label: str = Field(default="CM", max_length=40)


class ForecastStep(BaseModel):
    date: str
    month_label: str
    expected: int
    lower: int
    upper: int
    seasonal_index: float


class ForecastResponse(BaseModel):
    engine: str
    model_name: str
    sample_count: int
    horizon_weeks: int
    next_sunday_expected: int
    next_sunday_lower: int
    next_sunday_upper: int
    horizon_avg: int
    weekly_slope: float
    trend_direction: str
    confidence_pct: int
    seasonality_active: bool
    summary_note: str
    trajectory: List[ForecastStep]


class ExcelSummaryRow(BaseModel):
    metric: str
    value: str


class ExcelAttendanceRow(BaseModel):
    date: str
    church: str
    total: int
    members: int = 0
    fnf: int = 0
    visitors: int = 0
    shepherds: int = 0
    lc_venue: str = ""


class ExcelChurchRow(BaseModel):
    church: str
    active_children: int
    shepherds: int
    latest_attendance: int
    avg_attendance: float


class ExcelExportRequest(BaseModel):
    title: str = Field(default="CMD Ministry Report", max_length=120)
    scope_label: str = Field(default="All Branches", max_length=120)
    generated_date: str = Field(default="", max_length=40)
    summary_rows: List[ExcelSummaryRow] = Field(default_factory=list, max_length=50)
    attendance_rows: List[ExcelAttendanceRow] = Field(default_factory=list, max_length=5000)
    church_rows: List[ExcelChurchRow] = Field(default_factory=list, max_length=100)


class PdfCertificatesRequest(BaseModel):
    html: str = Field(..., min_length=20, max_length=2_000_000)
    filename: str = Field(default="CMD_Certificates.pdf", max_length=120)


class PortraitCutoutRequest(BaseModel):
    image_data_url: str = Field(..., min_length=32, max_length=8_000_000)


# =========================================================================
# Health Endpoint
# =========================================================================


@app.get("/health")
def health() -> Dict[str, object]:
    return {
        "ok": True,
        "service": "cmd-python-sidecar",
        "version": "1.25.0",
        "python_version": sys.version.split(" ")[0],
        "capabilities": {
            "forecasting": True,
            "excel_export": HAS_OPENPYXL,
            "pdf_certificates": HAS_WEASYPRINT,
            "portrait_cutout": HAS_REMBG,
        },
    }


# =========================================================================
# 1. Zero-PII Seasonal Attendance Forecasting (Holt-Winters + Calendar Month)
# =========================================================================


def _parse_iso_date(date_str: str) -> dt.date:
    try:
        return dt.date.fromisoformat(date_str[:10])
    except ValueError:
        return dt.date.today()


def _next_sunday_after(d: dt.date) -> dt.date:
    # Python weekday(): Monday=0 ... Sunday=6
    days_ahead = (6 - d.weekday()) % 7
    if days_ahead == 0:
        days_ahead = 7
    return d + dt.timedelta(days=days_ahead)


@app.post("/forecast/attendance", response_model=ForecastResponse)
def forecast_attendance(
    req: ForecastRequest,
    x_py_service_key: Optional[str] = Header(default=None),
) -> ForecastResponse:
    _verify_service_key(x_py_service_key)

    pts = sorted(req.points, key=lambda p: p.date)
    values = [float(p.total) for p in pts]
    dates = [_parse_iso_date(p.date) for p in pts]
    n = len(values)

    # Compute calendar-month seasonal indices when we have >= 12 sessions across >= 3 months
    month_buckets: Dict[int, List[float]] = {}
    for d, v in zip(dates, values):
        month_buckets.setdefault(d.month, []).append(v)

    overall_mean = sum(values) / max(1, n)
    seasonality_active = n >= 12 and len(month_buckets) >= 3 and overall_mean > 0

    month_index: Dict[int, float] = {}
    if seasonality_active:
        for m, m_vals in month_buckets.items():
            # Empirical Bayes shrinkage toward 1.0 for months with few observations
            weight = len(m_vals) / (len(m_vals) + 2.0)
            raw_ratio = (sum(m_vals) / len(m_vals)) / overall_mean
            shrunk = 1.0 + weight * (raw_ratio - 1.0)
            month_index[m] = max(0.75, min(1.30, shrunk))

    # Deseasonalized Holt double-exponential smoothing (level + damped trend)
    deseasonalized = [
        v / month_index.get(d.month, 1.0) if seasonality_active else v
        for d, v in zip(dates, values)
    ]

    alpha = 0.35
    beta = 0.12
    phi = 0.88  # Damped trend prevents runaway extrapolation

    level = deseasonalized[0]
    trend = (
        (deseasonalized[-1] - deseasonalized[0]) / max(1, n - 1)
        if n >= 2
        else 0.0
    )
    trend = max(-overall_mean * 0.15, min(overall_mean * 0.15, trend))

    residuals: List[float] = []
    for idx in range(1, n):
        one_step = level + phi * trend
        obs = deseasonalized[idx]
        residuals.append(obs - one_step)
        prev_level = level
        level = alpha * obs + (1.0 - alpha) * one_step
        trend = beta * (level - prev_level) + (1.0 - beta) * phi * trend

    # Estimate residual standard deviation for calibrated 80% prediction intervals
    if len(residuals) >= 3:
        mean_res = sum(residuals) / len(residuals)
        var_res = sum((r - mean_res) ** 2 for r in residuals) / max(1, len(residuals) - 1)
        sigma = math.sqrt(max(1.0, var_res))
    else:
        sigma = max(2.0, overall_mean * 0.12)

    last_date = dates[-1]
    next_sun = _next_sunday_after(last_date)
    trajectory: List[ForecastStep] = []
    phi_sum = 0.0

    for step in range(1, req.horizon_weeks + 1):
        phi_sum += phi**step
        target_date = next_sun + dt.timedelta(days=7 * (step - 1))
        s_idx = month_index.get(target_date.month, 1.0) if seasonality_active else 1.0
        base_pred = max(0.0, (level + phi_sum * trend) * s_idx)
        # Prediction interval widens mildly with horizon sqrt(step)
        margin = 1.28 * sigma * math.sqrt(1.0 + 0.12 * (step - 1))
        expected = max(0, round(base_pred))
        lower = max(0, round(base_pred - margin))
        upper = max(expected, round(base_pred + margin))

        trajectory.append(
            ForecastStep(
                date=target_date.isoformat(),
                month_label=target_date.strftime("%b %d"),
                expected=expected,
                lower=lower,
                upper=upper,
                seasonal_index=round(s_idx, 3),
            )
        )

    horizon_avg = round(sum(t.expected for t in trajectory) / max(1, len(trajectory)))
    weekly_slope = round(trend, 2)
    if weekly_slope >= 0.4:
        trend_direction = "GROWING"
    elif weekly_slope <= -0.4:
        trend_direction = "SOFTENING"
    else:
        trend_direction = "STEADY"

    # Confidence increases with sample size and lowers with high coefficient of variation
    cv = sigma / max(1.0, overall_mean)
    sample_factor = min(1.0, n / 24.0)
    confidence_pct = int(round(max(45.0, min(95.0, 58.0 + 28.0 * sample_factor - 18.0 * min(1.0, cv)))))

    note_parts = [
        f"Damped Holt-Winters forecast across {n} sessions for {req.church_label}.",
        "Monthly seasonality active." if seasonality_active else "Trend-weighted baseline active (add 12+ sessions across 3+ months for seasonal factors).",
    ]
    if trend_direction == "GROWING":
        note_parts.append(f"Positive momentum (+{weekly_slope}/week); prepare extra seating and shepherd capacity.")
    elif trend_direction == "SOFTENING":
        note_parts.append(f"Gentle softening ({weekly_slope}/week); prioritize warm outreach check-ins.")
    else:
        note_parts.append("Attendance momentum is steady across the upcoming window.")

    return ForecastResponse(
        engine="python-fastapi",
        model_name="Python Damped Holt-Winters Seasonal Model",
        sample_count=n,
        horizon_weeks=req.horizon_weeks,
        next_sunday_expected=trajectory[0].expected,
        next_sunday_lower=trajectory[0].lower,
        next_sunday_upper=trajectory[0].upper,
        horizon_avg=horizon_avg,
        weekly_slope=weekly_slope,
        trend_direction=trend_direction,
        confidence_pct=confidence_pct,
        seasonality_active=seasonality_active,
        summary_note=" ".join(note_parts),
        trajectory=trajectory,
    )


# =========================================================================
# 2. Multi-Sheet Styled Excel (.xlsx) Generator
# =========================================================================


@app.post("/export/excel")
def export_excel(
    req: ExcelExportRequest,
    x_py_service_key: Optional[str] = Header(default=None),
) -> Response:
    _verify_service_key(x_py_service_key)
    if not HAS_OPENPYXL:
        raise HTTPException(
            status_code=501,
            detail="openpyxl is not installed on the Python sidecar.",
        )

    wb = openpyxl.Workbook()
    header_fill = PatternFill(start_color="312E81", end_color="312E81", fill_type="solid")
    sub_fill = PatternFill(start_color="EEF2FF", end_color="EEF2FF", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)
    title_font = Font(bold=True, color="1E1B4B", size=14)
    bold_font = Font(bold=True, size=10)

    def _style_header(ws, row_idx: int, col_count: int) -> None:
        for c in range(1, col_count + 1):
            cell = ws.cell(row=row_idx, column=c)
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.row_dimensions[row_idx].height = 24

    def _autosize(ws) -> None:
        for col in ws.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                val = str(cell.value or "")
                if len(val) > max_len:
                    max_len = len(val)
            ws.column_dimensions[col_letter].width = min(48, max(12, max_len + 4))

    # Sheet 1: Executive Summary
    ws_sum = wb.active
    ws_sum.title = "Executive Summary"
    ws_sum["A1"] = req.title
    ws_sum["A1"].font = title_font
    ws_sum["A2"] = f"Scope: {req.scope_label} | Generated: {req.generated_date or dt.date.today().isoformat()}"
    ws_sum["A2"].font = Font(italic=True, color="475569", size=10)
    ws_sum.append([])
    ws_sum.append(["Metric", "Value"])
    _style_header(ws_sum, 4, 2)
    for row in req.summary_rows:
        ws_sum.append([row.metric, row.value])
    ws_sum.freeze_panes = "A5"
    _autosize(ws_sum)

    # Sheet 2: Church Breakdown
    ws_ch = wb.create_sheet("Church Breakdown")
    ws_ch.append(["Church", "Active Children", "Shepherds", "Latest Attendance", "Average Attendance"])
    _style_header(ws_ch, 1, 5)
    for row in req.church_rows:
        ws_ch.append([row.church, row.active_children, row.shepherds, row.latest_attendance, round(row.avg_attendance, 1)])
    if req.church_rows:
        last_r = len(req.church_rows) + 1
        ws_ch.append([
            "TOTAL",
            f"=SUM(B2:B{last_r})",
            f"=SUM(C2:C{last_r})",
            f"=SUM(D2:D{last_r})",
            f"=ROUND(AVERAGE(E2:E{last_r}),1)",
        ])
        for c in range(1, 6):
            cell = ws_ch.cell(row=last_r + 1, column=c)
            cell.fill = sub_fill
            cell.font = bold_font
    ws_ch.freeze_panes = "A2"
    _autosize(ws_ch)

    # Sheet 3: Attendance Log
    ws_att = wb.create_sheet("Attendance Log")
    ws_att.append(["Date", "Church", "Total", "Members", "FNFs", "First Timers", "Shepherds", "LC Venue"])
    _style_header(ws_att, 1, 8)
    for row in req.attendance_rows:
        ws_att.append([
            row.date,
            row.church,
            row.total,
            row.members,
            row.fnf,
            row.visitors,
            row.shepherds,
            row.lc_venue,
        ])
    ws_att.freeze_panes = "A2"
    _autosize(ws_att)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    safe_name = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in req.title)[:60] or "CMD_Report"
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}.xlsx"'},
    )


# =========================================================================
# 3. Server-Side Print-Ready PDF Certificates (Optional WeasyPrint)
# =========================================================================


@app.post("/certificates/pdf")
def render_certificates_pdf(
    req: PdfCertificatesRequest,
    x_py_service_key: Optional[str] = Header(default=None),
) -> Response:
    _verify_service_key(x_py_service_key)
    if not HAS_WEASYPRINT:
        raise HTTPException(
            status_code=501,
            detail="weasyprint is not installed on the Python sidecar.",
        )

    pdf_bytes = weasyprint.HTML(string=req.html).write_pdf()
    safe_name = "".join(ch if ch.isalnum() or ch in ("-", "_", ".") else "_" for ch in req.filename)[:80] or "CMD_Certificates.pdf"
    if not safe_name.lower().endswith(".pdf"):
        safe_name += ".pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


# =========================================================================
# 4. Fast Server-Side Portrait Background Cutout (Optional rembg + Pillow)
# =========================================================================


@app.post("/media/cutout")
def portrait_cutout(
    req: PortraitCutoutRequest,
    x_py_service_key: Optional[str] = Header(default=None),
) -> Dict[str, object]:
    _verify_service_key(x_py_service_key)
    if not HAS_REMBG:
        raise HTTPException(
            status_code=501,
            detail="rembg is not installed on the Python sidecar.",
        )

    raw_url = req.image_data_url.strip()
    if "," not in raw_url or not raw_url.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Invalid image data URL.")

    b64_part = raw_url.split(",", 1)[1]
    try:
        img_bytes = base64.b64decode(b64_part)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image payload.")

    if len(img_bytes) > 6 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image exceeds 6 MB limit.")

    src = Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    # Cap resolution to 1024px max side for fast, clean studio cutouts
    src.thumbnail((1024, 1024))
    out_img = rembg_remove(src)
    out_buf = io.BytesIO()
    out_img.save(out_buf, format="PNG")
    out_b64 = base64.b64encode(out_buf.getvalue()).decode("ascii")
    return {
        "ok": True,
        "engine": "python-rembg",
        "imageDataUrl": f"data:image/png;base64,{out_b64}",
    }
