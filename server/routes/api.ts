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
