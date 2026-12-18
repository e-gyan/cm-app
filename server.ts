import { startServer } from "./server/app";

// Distinguish direct dev execution (`tsx server.ts`) from compiled production (`node dist/server.cjs`)
const entryScript = (process.argv[1] || "").toLowerCase();
if (entryScript.endsWith("server.ts") && process.env.NODE_ENV !== "production" && process.env.RENDER !== "true") {
  process.env.CM_DEV_SERVER = "1";
} else if (entryScript.endsWith("server.cjs") && !process.env.NODE_ENV) {
  process.env.NODE_ENV = "production";
}

// Launch Express server on PORT (default 3000)
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
