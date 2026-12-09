import crypto from "crypto";
import { Router } from "express";
import { getGenAI } from "../config/gemini";
import {
  validatePromptPayload,
  apiRateLimiter,
  aiRateLimiter,
  authRateLimiter,
  originGuard,
  scrubPromptPii,
} from "../middleware/security";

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
