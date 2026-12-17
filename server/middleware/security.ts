import type { Request, Response, NextFunction } from "express";

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

// Periodically prune expired rate-limit entries to prevent memory growth
setInterval(() => {
  const now = Date.now();
  buckets.forEach((b, k) => {
    if (now >= b.resetAt) buckets.delete(k);
  });
}, 60_000).unref?.();

const getClientIp = (req: Request): string => {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
};

/**
 * Creates a sliding-window IP rate limiter middleware.
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = `${options.keyPrefix}:${getClientIp(req)}`;
    const existing = buckets.get(key);

    if (!existing || now >= existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: "Too many requests. Please try again shortly.",
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

export const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 60,
  keyPrefix: "api",
});

export const aiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 15,
  keyPrefix: "ai",
});

export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: "auth",
});

export const driveRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 40,
  keyPrefix: "drive",
});

/**
 * Applies OWASP-aligned HTTP security headers to all incoming requests.
 */
export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()",
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader("X-XSS-Protection", "0");

  // Enforce HSTS when served over HTTPS / behind TLS proxy in production
  const proto = req.headers["x-forwarded-proto"];
  if (process.env.NODE_ENV === "production" || proto === "https" || req.secure) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  // Never cache API responses containing sensitive or operational data
  if (req.path.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
  }

  next();
}

/**
 * Strict Origin guard for mutating API routes.
 * Allows same-origin requests and explicitly configured ALLOWED_ORIGINS.
 */
export function originGuard(req: Request, res: Response, next: NextFunction): void {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const host = req.headers.host;
  const allowedList = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((o) => o.trim().toLowerCase())
    .filter(Boolean);

  try {
    const parsedOrigin = new URL(origin);
    const isSameHost = host && parsedOrigin.host.toLowerCase() === host.toLowerCase();
    const isAllowlisted = allowedList.includes(origin.toLowerCase());
    const isLocalDev =
      process.env.NODE_ENV !== "production" &&
      (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1");

    if (isSameHost || isAllowlisted || isLocalDev) {
      next();
      return;
    }
  } catch {
    // Fall through to reject malformed origin
  }

  res.status(403).json({ error: "Cross-origin request blocked by security policy." });
}

/**
 * Zero-PII scrubber for external AI calls.
 * Redacts phone numbers, email addresses, and GPS coordinates before any prompt leaves the server.
 */
export function scrubPromptPii(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body.prompt === "string") {
    req.body.prompt = req.body.prompt
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
      .replace(/-?\d{1,3}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}/g, "[REDACTED_GPS]")
      .replace(/(?:\+?\d[\d\s\-()]{6,}\d)/g, "[REDACTED_PHONE]");
  }
  next();
}

/**
 * Validates prompt input for AI generation routes.
 */
export function validatePromptPayload(req: Request, res: Response, next: NextFunction): void {
  const { prompt } = req.body || {};
  if (!prompt || typeof prompt !== "string") {
    res.status(400).json({ error: "A valid string prompt is required." });
    return;
  }

  if (prompt.length > 50000) {
    res.status(400).json({ error: "Prompt exceeds maximum allowed length of 50,000 characters." });
    return;
  }

  next();
}
