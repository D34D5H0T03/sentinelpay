import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";

import { env } from "./config/env.js";

import apiRoutes from "./routes.js";

import { notFoundHandler } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDistDir = path.resolve(__dirname, "../../frontend/dist");
const frontendIndexHtml = path.join(frontendDistDir, "index.html");

export function createApp() {
  const app = express();

  // Trust the immediate reverse proxy hop (e.g., Vite dev proxy or Nginx) for client IP rate-limiting.
  app.set("trust proxy", 1);

  // Hide unnecessary server-identification header.
  app.disable("x-powered-by");

  // Security headers compatible with local HTTP serving and bundled Vite UI assets.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          "script-src": ["'self'", "'unsafe-inline'"],
          "img-src": ["'self'", "data:"],
          "upgrade-insecure-requests": null,
        },
      },
      hsts: env.nodeEnv === "production",
    }),
  );

  // Log HTTP requests.
  app.use(morgan(env.nodeEnv === "production" ? "combined" : "dev"));

  // Parse JSON request bodies with a tight payload limit.
  app.use(express.json({ limit: "100kb" }));

  // Parse incoming cookies.
  app.use(cookieParser());

  // Mount API routes.
  app.use("/api", apiRoutes);

  // Serve built frontend bundle and SPA GET fallback when frontend/dist exists.
  if (fs.existsSync(frontendIndexHtml)) {
    app.use(express.static(frontendDistDir));

    app.use((req, res, next) => {
      if (
        req.method !== "GET" ||
        req.path === "/api" ||
        req.path.startsWith("/api/")
      ) {
        return next();
      }

      return res.sendFile(frontendIndexHtml);
    });
  }

  // Handle unmatched routes.
  app.use(notFoundHandler);

  // Centralized error handling.
  app.use(errorHandler);

  return app;
}
