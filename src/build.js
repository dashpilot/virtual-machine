import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { detectProject, resolveOutputDir } from "./detect.js";
import { uploadDirectory, storageConfigFromEnv } from "./upload.js";

const MAX_CONCURRENT = 1;
let activeJobs = 0;
const queue = [];

/**
 * Parse common GitHub URL formats into owner/repo/ref.
 */
export function parseGitHubUrl(input) {
  const raw = input.trim().replace(/\.git$/, "");

  // owner/repo
  let match = raw.match(/^([\w.-]+)\/([\w.-]+)(?:@([\w./-]+))?$/);
  if (match) {
    return {
      owner: match[1],
      repo: match[2],
      ref: match[3] || "HEAD",
      cloneUrl: `https://github.com/${match[1]}/${match[2]}.git`,
    };
  }

  // https://github.com/owner/repo[/tree/ref[/subdir]]
  match = raw.match(
    /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)(?:\/(?:tree|blob)\/([\w./-]+))?/i
  );
  if (match) {
    return {
      owner: match[1],
      repo: match[2],
      ref: match[3] || "HEAD",
      cloneUrl: `https://github.com/${match[1]}/${match[2]}.git`,
    };
  }

  // git@github.com:owner/repo.git
  match = raw.match(/^git@github\.com:([\w.-]+)\/([\w.-]+)/i);
  if (match) {
    return {
      owner: match[1],
      repo: match[2],
      ref: "HEAD",
      cloneUrl: `https://github.com/${match[1]}/${match[2]}.git`,
    };
  }

  throw new Error("Invalid GitHub URL. Use https://github.com/owner/repo or owner/repo.");
}

function emit(onProgress, event) {
  onProgress?.(event);
}

function runCommand(command, cwd, onProgress, env = {}) {
  return new Promise((resolve, reject) => {
    emit(onProgress, { type: "command", message: `$ ${command}` });

    const child = spawn(command, {
      cwd,
      shell: true,
      env: { ...process.env, ...env, CI: "true", FORCE_COLOR: "0" },
    });

    const forward = (chunk, stream) => {
      const text = chunk.toString();
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) {
          emit(onProgress, { type: "log", stream, message: line });
        }
      }
    };

    child.stdout.on("data", (d) => forward(d, "stdout"));
    child.stderr.on("data", (d) => forward(d, "stderr"));

    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Command failed (exit ${code}): ${command}`));
    });
  });
}

function cloneUrlWithAuth(cloneUrl) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return cloneUrl;
  return cloneUrl.replace("https://", `https://x-access-token:${token}@`);
}

async function buildOnce({ repoUrl, branch, remotePath }, onProgress) {
  const parsed = parseGitHubUrl(repoUrl);
  const ref = branch?.trim() || (parsed.ref === "HEAD" ? null : parsed.ref);
  const baseTmp = process.env.TMP_DIR || join(tmpdir(), "bunny-builds");
  const workDir = await mkdtemp(join(baseTmp, "job-"));

  emit(onProgress, {
    type: "status",
    message: `Cloning ${parsed.owner}/${parsed.repo}${ref ? `@${ref}` : ""}…`,
  });

  try {
    const branchArg = ref ? `--branch ${shellQuote(ref)}` : "";
    await runCommand(
      `git clone --depth 1 ${branchArg} ${shellQuote(cloneUrlWithAuth(parsed.cloneUrl))} repo`.replace(
        /\s+/g,
        " "
      ),
      workDir,
      onProgress
    );

    const repoDir = join(workDir, "repo");
    const detected = detectProject(repoDir);

    emit(onProgress, {
      type: "status",
      message: `Detected ${detected.label} project.`,
    });

    if (detected.install) {
      emit(onProgress, { type: "status", message: "Installing dependencies…" });
      await runCommand(detected.install, repoDir, onProgress);
    }

    if (detected.build) {
      emit(onProgress, { type: "status", message: "Building static site…" });
      await runCommand(detected.build, repoDir, onProgress, {
        NODE_ENV: "production",
      });
    }

    const outputDir = resolveOutputDir(repoDir, detected);
    emit(onProgress, {
      type: "status",
      message: `Static output: ${outputDir.replace(workDir, ".")}`,
    });

    const storage = storageConfigFromEnv();
    const pathPrefix = remotePath?.trim() || storage.remotePath || "";

    const result = await uploadDirectory(
      outputDir,
      { ...storage, remotePath: pathPrefix },
      onProgress
    );

    const siteUrl = storage.pullZoneUrl
      ? joinUrl(storage.pullZoneUrl, pathPrefix)
      : null;

    emit(onProgress, {
      type: "done",
      message: "Deploy complete.",
      uploaded: result.uploaded,
      siteUrl,
      repo: `${parsed.owner}/${parsed.repo}`,
    });

    return { ...result, siteUrl, repo: `${parsed.owner}/${parsed.repo}` };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function joinUrl(base, path) {
  const b = base.replace(/\/$/, "");
  const p = (path || "").replace(/^\//, "");
  return p ? `${b}/${p}` : b;
}

/**
 * Queue builds so only one heavy job runs at a time in the container.
 */
export function enqueueBuild(job, onProgress) {
  return new Promise((resolve, reject) => {
    queue.push({ job, onProgress, resolve, reject });
    pump();
  });
}

function pump() {
  if (activeJobs >= MAX_CONCURRENT || queue.length === 0) return;

  const next = queue.shift();
  activeJobs += 1;

  emit(next.onProgress, {
    type: "status",
    message: "Build started.",
  });

  buildOnce(next.job, next.onProgress)
    .then(next.resolve)
    .catch((err) => {
      emit(next.onProgress, {
        type: "error",
        message: err.message || String(err),
      });
      next.reject(err);
    })
    .finally(() => {
      activeJobs -= 1;
      pump();
    });
}
