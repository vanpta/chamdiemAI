import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  gradeOnServer,
  readErrorMessage,
  type GradeInput,
} from "./api/grade.ts";

try {
  process.loadEnvFile();
} catch {
  // .env file is optional (AI Studio / Vercel injects GEMINI_API_KEY directly)
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: "50mb" }));

  app.get("/favicon.ico", (_req, res) => {
    res.status(204).end();
  });

  app.post(["/api/grade", "/api/grade/"], async (req, res) => {
    try {
      const input = req.body as GradeInput;
      const result = await gradeOnServer(input);
      res.json(result);
    } catch (e) {
      const msg = readErrorMessage(e);
      const status = msg.includes("Chưa có ảnh") ? 400 : 500;
      res.status(status).json({ error: msg });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint không tồn tại." });
  });

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.join(__dirname, "dist");
  const distIndexHtml = path.join(distDir, "index.html");
  const useStaticDist =
    process.env.NODE_ENV === "production" && fs.existsSync(distIndexHtml);

  if (useStaticDist) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method === "GET" && !req.path.startsWith("/api")) {
        res.sendFile(distIndexHtml);
      } else {
        next();
      }
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, host: "0.0.0.0", port: PORT },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
