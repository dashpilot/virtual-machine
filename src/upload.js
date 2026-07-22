import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { lookup } from "mime-types";

const REGION_HOSTS = {
  de: "storage.bunnycdn.com",
  ny: "ny.storage.bunnycdn.com",
  la: "la.storage.bunnycdn.com",
  sg: "sg.storage.bunnycdn.com",
  syd: "syd.storage.bunnycdn.com",
  uk: "uk.storage.bunnycdn.com",
  se: "se.storage.bunnycdn.com",
  br: "br.storage.bunnycdn.com",
  jh: "jh.storage.bunnycdn.com",
};

/**
 * Upload a directory recursively to BunnyCDN Edge Storage.
 */
export async function uploadDirectory(localDir, options, onProgress) {
  const {
    storageZone,
    accessKey,
    region = "de",
    remotePath = "",
  } = options;

  if (!storageZone || !accessKey) {
    throw new Error(
      "Missing Bunny Storage credentials. Set BUNNY_STORAGE_ZONE and BUNNY_STORAGE_ACCESS_KEY."
    );
  }

  const host = REGION_HOSTS[region] || REGION_HOSTS.de;
  const files = await listFiles(localDir);
  let uploaded = 0;

  onProgress?.({
    type: "upload_start",
    message: `Uploading ${files.length} file(s) to ${storageZone}…`,
    total: files.length,
  });

  for (const filePath of files) {
    const rel = relative(localDir, filePath).split("\\").join("/");
    const remote = [remotePath.replace(/^\/|\/$/g, ""), rel]
      .filter(Boolean)
      .join("/");

    await uploadFile({
      host,
      storageZone,
      accessKey,
      remotePath: remote,
      localPath: filePath,
    });

    uploaded += 1;
    onProgress?.({
      type: "upload_file",
      message: `Uploaded ${remote}`,
      uploaded,
      total: files.length,
    });
  }

  onProgress?.({
    type: "upload_done",
    message: `Uploaded ${uploaded} file(s) successfully.`,
    uploaded,
    total: files.length,
  });

  return { uploaded, total: files.length };
}

async function uploadFile({ host, storageZone, accessKey, remotePath, localPath }) {
  const url = `https://${host}/${storageZone}/${remotePath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
  const contentType = lookup(localPath) || "application/octet-stream";
  const body = await readFile(localPath);

  const response = await fetch(url, {
    method: "PUT",
    headers: {
      AccessKey: accessKey,
      "Content-Type": contentType,
    },
    body,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Upload failed for ${remotePath}: HTTP ${response.status} ${text}`.trim()
    );
  }
}

async function listFiles(dir) {
  const results = [];

  async function walk(current) {
    const entries = await readdir(current);
    for (const entry of entries) {
      if (entry === ".git" || entry === "node_modules") continue;
      const full = join(current, entry);
      const info = await stat(full);
      if (info.isDirectory()) {
        await walk(full);
      } else if (info.isFile()) {
        results.push(full);
      }
    }
  }

  await walk(dir);
  return results;
}

export function storageConfigFromEnv() {
  return {
    storageZone: process.env.BUNNY_STORAGE_ZONE || "",
    accessKey: process.env.BUNNY_STORAGE_ACCESS_KEY || "",
    region: process.env.BUNNY_STORAGE_REGION || "de",
    remotePath: process.env.BUNNY_STORAGE_PATH || "",
    pullZoneUrl: process.env.BUNNY_PULL_ZONE_URL || "",
  };
}
