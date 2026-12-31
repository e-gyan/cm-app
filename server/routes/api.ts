import crypto from "crypto";
import { Router } from "express";
import { getGenAI } from "../config/gemini";
import {
  validatePromptPayload,
  apiRateLimiter,
  aiRateLimiter,
  authRateLimiter,
  driveRateLimiter,
  originGuard,
  scrubPromptPii,
} from "../middleware/security";
import {
  archiveOriginalPhotoToDrive,
  getDriveConfigStatus,
} from "../services/googleDriveService";

export const apiRouter = Router();

// Apply strict origin check and baseline rate limiting to all API routes
apiRouter.use(originGuard);
apiRouter.use(apiRateLimiter);

const getSessionSecret = (): string => {
  return process.env.SESSION_SECRET || process.env.GEMINI_API_KEY || "cm-app-ephemeral-session-key";
};

const signSessionPayload = (payloadB64: string): string => {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(payloadB64)
    .digest("base64url");
};

const verifySessionCookie = (
  cookieHeader?: string,
): { uid: string; role: string; branchId: string; exp: number } | null => {
  if (!cookieHeader) return null;
  const match = /(?:^|;\s*)cm_session=([^;]+)/.exec(cookieHeader);
  if (!match) return null;
  const raw = match[1].trim();
  const dotIdx = raw.indexOf(".");
  if (dotIdx <= 0) return null;

  const payloadB64 = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  const expectedSig = signSessionPayload(payloadB64);

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!decoded?.uid || typeof decoded.exp !== "number" || Date.now() > decoded.exp) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
};

// Health check endpoint (no sensitive metadata exposed)
apiRouter.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Issue HMAC-signed HttpOnly session cookie for authenticated API usage
apiRouter.post("/auth/session", authRateLimiter, (req, res) => {
  const { userId, role, branchId } = req.body || {};
  if (!userId || typeof userId !== "string" || userId.length > 128) {
    res.status(400).json({ error: "Invalid session payload." });
    return;
  }

  const exp = Date.now() + 8 * 60 * 60 * 1000; // 8 hours
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      role: typeof role === "string" ? role : "NONE",
      branchId: typeof branchId === "string" ? branchId : "",
      exp,
    }),
  ).toString("base64url");
  const sig = signSessionPayload(payload);
  const isProd = process.env.NODE_ENV === "production";

  res.setHeader(
    "Set-Cookie",
    `cm_session=${payload}.${sig}; Path=/api; HttpOnly; SameSite=Strict${isProd ? "; Secure" : ""}; Max-Age=28800`,
  );
  res.json({ ok: true, expiresAt: exp });
});

// Clear HttpOnly session cookie on logout
apiRouter.post("/auth/logout", (_req, res) => {
  const isProd = process.env.NODE_ENV === "production";
  res.setHeader(
    "Set-Cookie",
    `cm_session=; Path=/api; HttpOnly; SameSite=Strict${isProd ? "; Secure" : ""}; Max-Age=0`,
  );
  res.json({ ok: true });
});

// AI Insights Generation Endpoint (rate-limited + Zero-PII scrubbed)
apiRouter.post(
  "/generate-insight",
  aiRateLimiter,
  validatePromptPayload,
  scrubPromptPii,
  async (req, res) => {
    try {
      const { prompt } = req.body;
      const ai = getGenAI();
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
      });

      res.json({ text: response.text });
    } catch (e: any) {
      console.error("Generate insight error:", e?.code || e?.name || "AI_ERROR");
      res.status(500).json({ error: "Failed to generate insight. Please try again later." });
    }
  },
);

// Executive Report Generation Endpoint (rate-limited + Zero-PII scrubbed)
apiRouter.post(
  "/generate-executive-report",
  aiRateLimiter,
  validatePromptPayload,
  scrubPromptPii,
  async (req, res) => {
    try {
      const { prompt } = req.body;
      const ai = getGenAI();
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
      });

      res.json({ text: response.text });
    } catch (e: any) {
      console.error("Generate report error:", e?.code || e?.name || "AI_ERROR");
      res.status(500).json({ error: "Failed to generate executive report. Please try again later." });
    }
  },
);

// Zero-PII Pastoral Follow-Up Template Drafter (accepts ONLY enum metadata — never names or phones)
apiRouter.post("/draft-pastoral-message", aiRateLimiter, async (req, res) => {
  const allowedScenarios = new Set([
    "MISSED_STREAK",
    "FIRST_TIMER_WELCOME",
    "POST_VACATION",
    "SIBLING_CHECKIN",
    "BIRTHDAY_GREETING",
  ]);
  const allowedTones = new Set(["WARM", "CONCISE", "PRAYERFUL"]);

  const { scenario, tone, missedCount, isSiblingGroup } = req.body || {};
  if (!allowedScenarios.has(scenario) || !allowedTones.has(tone)) {
    res.status(400).json({ error: "Invalid scenario or tone." });
    return;
  }

  const safeMissed = Number.isFinite(Number(missedCount))
    ? Math.max(0, Math.min(52, Math.round(Number(missedCount))))
    : 2;

  const scenarioContext: Record<string, string> = {
    MISSED_STREAK: `A child has missed ${safeMissed} consecutive Sundays. Check in warmly on the family and invite them back this Sunday.`,
    FIRST_TIMER_WELCOME:
      "A child visited Children's Ministry for the first time recently. Thank the parent and warmly invite the child back this Sunday.",
    POST_VACATION:
      "A family recently returned from an excused vacation break. Welcome them back warmly and invite the child to join this Sunday.",
    SIBLING_CHECKIN: `Multiple siblings from the same household have missed ${safeMissed} consecutive Sundays together. Check in warmly on the whole household.`,
    BIRTHDAY_GREETING:
      "It is a child's birthday week. Send a joyful, encouraging birthday greeting from Children's Ministry.",
  };

  const prompt = [
    "Write ONE short WhatsApp/SMS message (2 to 3 sentences, under 320 characters) from a Children's Ministry shepherd to a parent.",
    `Scenario: ${scenarioContext[scenario]}`,
    `Tone: ${tone.toLowerCase()}.`,
    isSiblingGroup ? "Refer naturally to [Child] and the household." : "",
    "CRITICAL RULES:",
    "- Use ONLY these exact placeholders: [Parent], [Child], [Church], [Shepherd]. Do NOT invent any real names.",
    "- Write 'and' instead of '&'.",
    "- Output ONLY the message text with no quotes, markdown, or explanation.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const ai = getGenAI();
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
    });
    const template = (response.text || "").trim().replace(/^["']|["']$/g, "");
    res.json({ template });
  } catch (e: any) {
    console.error("Pastoral draft error:", e?.code || e?.name || "AI_ERROR");
    res.status(500).json({ error: "Could not draft message right now." });
  }
});

// Google Drive Archive Status (authenticated session required, exposes no secrets)
apiRouter.get("/drive/status", driveRateLimiter, (req, res) => {
  const session = verifySessionCookie(req.headers.cookie);
  if (!session) {
    res.status(401).json({ error: "Authenticated session required." });
    return;
  }
  res.json(getDriveConfigStatus());
});

// Archive a single original photo to Google Drive (authenticated, rate-limited, non-destructive, Zero-PII logged)
apiRouter.post("/drive/archive-photo", driveRateLimiter, async (req, res) => {
  const session = verifySessionCookie(req.headers.cookie);
  if (!session) {
    res.status(401).json({ error: "Authenticated session required." });
    return;
  }

  const {
    memberId,
    memberName,
    personCategory,
    church,
    imageDataUrl,
    pseudonymizeFilename,
    preserveExistingOnly,
  } = req.body || {};

  if (
    typeof memberId !== "string" ||
    !memberId.trim() ||
    memberId.length > 128 ||
    typeof memberName !== "string" ||
    !memberName.trim() ||
    memberName.length > 150 ||
    (personCategory !== "SHEPHERD" && personCategory !== "CHILD") ||
    typeof imageDataUrl !== "string" ||
    !imageDataUrl.startsWith("data:image/")
  ) {
    res.status(400).json({ error: "Invalid photo archive payload." });
    return;
  }

  try {
    const result = await archiveOriginalPhotoToDrive({
      memberId: memberId.trim(),
      memberName: memberName.trim(),
      personCategory,
      church: typeof church === "string" ? church.trim() : undefined,
      imageDataUrl,
      pseudonymizeFilename: Boolean(pseudonymizeFilename),
      preserveExistingOnly: preserveExistingOnly !== false,
    });

    res.json({
      ok: true,
      status: result.status,
      fileId: result.fileId,
      folderLabel: result.folderLabel,
    });
  } catch (err: any) {
    const code = err?.message || "DRIVE_ARCHIVE_ERROR";
    if (code === "DRIVE_NOT_CONFIGURED") {
      res.status(503).json({ error: "Google Drive backup is not configured on the server." });
      return;
    }
    if (
      code === "INVALID_IMAGE_DATA_URL" ||
      code === "UNSUPPORTED_IMAGE_MIME" ||
      code === "IMAGE_SIZE_OUT_OF_BOUNDS" ||
      code === "INVALID_IMAGE_MAGIC_BYTES"
    ) {
      res.status(400).json({ error: "Invalid or unsupported image file." });
      return;
    }
    console.error("[Drive] Archive endpoint error:", code);
    res.status(502).json({ error: "Could not archive photo to Google Drive." });
  }
});

// =========================================================================
// Phase 3: Optional Python FastAPI Compute Sidecar Proxy (`/api/py/*`)
// =========================================================================

const getPythonServiceUrl = (): string => {
  return (process.env.PYTHON_SERVICE_URL || "").trim().replace(/\/+$/, "");
};

const getPythonServiceHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const secret = (process.env.PY_SERVICE_SECRET || "").trim();
  if (secret) {
    headers["X-Py-Service-Key"] = secret;
  }
  return headers;
};

const fetchWithTimeout = async (
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

// Probe Python sidecar availability and active capabilities (never exposes URL or secrets)
apiRouter.get("/py/status", async (req, res) => {
  const pyUrl = getPythonServiceUrl();
  if (!pyUrl) {
    res.json({
      configured: false,
      online: false,
      hint: "PYTHON_SERVICE_URL is not set on the main app server environment. Add PYTHON_SERVICE_URL (your Render Python URL) and PY_SERVICE_SECRET in Render Environment Variables.",
      capabilities: {
        forecasting: false,
        excel_export: false,
        pdf_certificates: false,
        portrait_cutout: false,
      },
    });
    return;
  }

  const isWakeRequest = req.query?.wake === "1";
  const timeoutMs = isWakeRequest ? 25000 : 6000;

  try {
    const upstream = await fetchWithTimeout(
      `${pyUrl}/health`,
      { method: "GET", headers: getPythonServiceHeaders() },
      timeoutMs,
    );
    if (!upstream.ok) {
      res.json({
        configured: true,
        online: false,
        hint: `Python sidecar responded with HTTP ${upstream.status}. Verify the Python service is Live on Render and PYTHON_SERVICE_URL points to its base URL.`,
        capabilities: {
          forecasting: false,
          excel_export: false,
          pdf_certificates: false,
          portrait_cutout: false,
        },
      });
      return;
    }
    const payload: any = await upstream.json();
    res.json({
      configured: true,
      online: Boolean(payload?.ok),
      version: payload?.version || "",
      pythonVersion: payload?.python_version || "",
      capabilities: payload?.capabilities || {
        forecasting: true,
        excel_export: false,
        pdf_certificates: false,
        portrait_cutout: false,
      },
    });
  } catch {
    res.json({
      configured: true,
      online: false,
      hint: "PYTHON_SERVICE_URL is set, but the Python sidecar did not respond in time (Render free-tier instances sleep after 15m and take ~30s to wake). Click Wake and Check Sidecar to wake it.",
      capabilities: {
        forecasting: false,
        excel_export: false,
        pdf_certificates: false,
        portrait_cutout: false,
      },
    });
  }
});

// Zero-PII Seasonal Attendance Forecast proxy
apiRouter.post("/py/forecast", async (req, res) => {
  const pyUrl = getPythonServiceUrl();
  if (!pyUrl) {
    res.status(503).json({ fallback: true, error: "Python sidecar not configured." });
    return;
  }

  const rawPoints = Array.isArray(req.body?.points) ? req.body.points : [];
  if (rawPoints.length === 0 || rawPoints.length > 520) {
    res.status(400).json({ error: "Invalid forecast series." });
    return;
  }

  // Strictly whitelist numeric/date fields so ZERO PII can ever cross to the sidecar
  const sanitizedPoints = rawPoints.map((p: any) => ({
    date: String(p?.date || "").slice(0, 20),
    total: Math.max(0, Math.min(100000, Math.round(Number(p?.total) || 0))),
    members: Math.max(0, Math.min(100000, Math.round(Number(p?.members) || 0))),
    fnf: Math.max(0, Math.min(100000, Math.round(Number(p?.fnf) || 0))),
    visitors: Math.max(0, Math.min(100000, Math.round(Number(p?.visitors) || 0))),
    teachers: Math.max(0, Math.min(100000, Math.round(Number(p?.teachers) || 0))),
  }));

  const horizonWeeks = Math.max(1, Math.min(26, Math.round(Number(req.body?.horizon_weeks) || 8)));
  const churchLabel = String(req.body?.church_label || "CM").slice(0, 40);

  try {
    const upstream = await fetchWithTimeout(
      `${pyUrl}/forecast/attendance`,
      {
        method: "POST",
        headers: getPythonServiceHeaders(),
        body: JSON.stringify({
          points: sanitizedPoints,
          horizon_weeks: horizonWeeks,
          church_label: churchLabel,
        }),
      },
      15000,
    );
    if (!upstream.ok) {
      res.status(503).json({ fallback: true, error: "Python forecast service unavailable." });
      return;
    }
    const result = await upstream.json();
    res.json(result);
  } catch {
    res.status(503).json({ fallback: true, error: "Python forecast request timed out." });
  }
});

// Multi-Sheet Styled Excel (.xlsx) Workbook proxy
apiRouter.post("/py/export-excel", async (req, res) => {
  const pyUrl = getPythonServiceUrl();
  if (!pyUrl) {
    res.status(503).json({ fallback: true, error: "Python sidecar not configured." });
    return;
  }

  try {
    const upstream = await fetchWithTimeout(
      `${pyUrl}/export/excel`,
      {
        method: "POST",
        headers: getPythonServiceHeaders(),
        body: JSON.stringify(req.body || {}),
      },
      12000,
    );
    if (!upstream.ok) {
      res.status(upstream.status === 501 ? 501 : 503).json({
        fallback: true,
        error: "Python Excel generator unavailable.",
      });
      return;
    }
    const arrBuf = await upstream.arrayBuffer();
    const disp =
      upstream.headers.get("content-disposition") ||
      'attachment; filename="CMD_Report.xlsx"';
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", disp);
    res.send(Buffer.from(arrBuf));
  } catch {
    res.status(503).json({ fallback: true, error: "Python Excel export failed." });
  }
});

// Fast Server-Side Portrait Background Cutout proxy (optional rembg)
apiRouter.post("/py/cutout", async (req, res) => {
  const pyUrl = getPythonServiceUrl();
  if (!pyUrl) {
    res.status(503).json({ fallback: true, error: "Python sidecar not configured." });
    return;
  }

  const imageDataUrl = req.body?.image_data_url;
  if (typeof imageDataUrl !== "string" || !imageDataUrl.startsWith("data:image/")) {
    res.status(400).json({ error: "Invalid image data URL." });
    return;
  }

  try {
    const upstream = await fetchWithTimeout(
      `${pyUrl}/media/cutout`,
      {
        method: "POST",
        headers: getPythonServiceHeaders(),
        body: JSON.stringify({ image_data_url: imageDataUrl }),
      },
      10000,
    );
    if (!upstream.ok) {
      res.status(upstream.status === 501 ? 501 : 503).json({
        fallback: true,
        error: "Python cutout unavailable.",
      });
      return;
    }
    const result = await upstream.json();
    res.json(result);
  } catch {
    res.status(503).json({ fallback: true, error: "Python cutout timed out." });
  }
});
