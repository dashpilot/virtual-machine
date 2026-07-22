import express from "express";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { enqueueBuild, parseGitHubUrl } from "./build.js";
import { storageConfigFromEnv } from "./upload.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT) || 80;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(join(__dirname, "../public")));

app.get("/api/health", (_req, res) => {
  const storage = storageConfigFromEnv();
  res.json({
    ok: true,
    storageConfigured: Boolean(storage.storageZone && storage.accessKey),
    region: storage.region,
    storageZone: storage.storageZone || null,
    pullZoneUrl: storage.pullZoneUrl || null,
  });
});

app.post("/api/deploy", async (req, res) => {
  const { repoUrl, branch, remotePath } = req.body || {};

  if (!repoUrl || typeof repoUrl !== "string") {
    res.status(400).json({ error: "repoUrl is required" });
    return;
  }

  try {
    parseGitHubUrl(repoUrl);
  } catch (err) {
    res.status(400).json({ error: err.message });
    return;
  }

  const storage = storageConfigFromEnv();
  if (!storage.storageZone || !storage.accessKey) {
    res.status(500).json({
      error:
        "Bunny Storage is not configured. Set BUNNY_STORAGE_ZONE and BUNNY_STORAGE_ACCESS_KEY.",
    });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await enqueueBuild({ repoUrl, branch, remotePath }, send);
  } catch {
    // error already streamed
  } finally {
    res.end();
  }
});

await mkdir(process.env.TMP_DIR || "/tmp/builds", { recursive: true });

app.listen(port, () => {
  console.log(`Bunny static builder listening on port ${port}`);
});
