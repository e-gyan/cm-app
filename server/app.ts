import express from "express";
import fs from "fs";
import path from "path";
import { securityHeaders } from "./middleware/security";
import { apiRouter } from "./routes/api";

export async function createApp() {
  const app = express();

  // Trust Render / Cloudflare reverse proxy so IP rate limiting and HSTS work per-client
  app.set("trust proxy", 1);

  // Basic security and request parsing
  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(express.json({ limit: "6mb" }));

  // Mount backend API router
  app.use("/api", apiRouter);

  const distPath = path.resolve(process.cwd(), "dist");
  const distIndexPath = path.join(distPath, "index.html");
  const hasDistBuild = fs.existsSync(distIndexPath);

  const isDevMode =
    process.env.CM_DEV_SERVER === "1" ||
    (process.env.NODE_ENV !== "production" &&
      process.env.RENDER !== "true" &&
      !hasDistBuild);

  // Frontend SPA serving (Vite middleware ONLY in dev; static dist bundle in production)
  if (isDevMode) {
    // Indirection prevents esbuild from bundling or emitting a top-level require("vite") in production
    const vitePkg = "vite";
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    if (!hasDistBuild) {
      console.error(
        `[Server] WARNING: Production build not found at ${distIndexPath}. Run "npm run build" before starting.`,
      );
    }
    app.use(express.static(distPath));

    // Safe Express 5 SPA catch-all (avoids path-to-regexp wildcard quirks)
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api/")) {
        next();
        return;
      }
      // Never return index.html for missing static assets
      if (
        req.path.startsWith("/assets/") ||
        /\.(js|css|map|png|svg|ico|webp|jpg|jpeg|woff2?)$/i.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      if (!fs.existsSync(distIndexPath)) {
        res.status(503).send("Application build missing. Please run npm run build.");
        return;
      }
      res.sendFile(distIndexPath);
    });
  }

  return { app, mode: isDevMode ? "development" : "production", hasDistBuild };
}

export async function startServer() {
  process.on("unhandledRejection", (reason) => {
    console.error("[Server] Unhandled Promise Rejection:", reason);
  });
  process.on("uncaughtException", (err) => {
    console.error("[Server] Uncaught Exception:", err);
  });

  const PORT = Number(process.env.PORT) || 3000;
  const { app, mode, hasDistBuild } = await createApp();

  app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `[Server] Running on port ${PORT} (mode=${mode}, distBuild=${hasDistBuild})`,
    );
  });
}
