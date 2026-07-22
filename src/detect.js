import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const OUTPUT_CANDIDATES = [
  "dist",
  "build",
  "out",
  "public",
  "_site",
  "docs/.vitepress/dist",
  "storybook-static",
];

/**
 * Detect how to build a repo and where the static output lives.
 */
export function detectProject(repoDir) {
  if (existsSync(join(repoDir, "package.json"))) {
    return detectNodeProject(repoDir);
  }

  if (
    existsSync(join(repoDir, "hugo.toml")) ||
    existsSync(join(repoDir, "hugo.yaml")) ||
    existsSync(join(repoDir, "config.toml")) ||
    existsSync(join(repoDir, "config.yaml"))
  ) {
    return {
      kind: "hugo",
      install: null,
      build: "hugo --minify",
      outputDir: "public",
      label: "Hugo",
    };
  }

  if (existsSync(join(repoDir, "mkdocs.yml"))) {
    return {
      kind: "mkdocs",
      install: "pip install mkdocs mkdocs-material --quiet",
      build: "mkdocs build",
      outputDir: "site",
      label: "MkDocs",
    };
  }

  if (existsSync(join(repoDir, "index.html"))) {
    return {
      kind: "static",
      install: null,
      build: null,
      outputDir: ".",
      label: "Static HTML",
    };
  }

  throw new Error(
    "Could not detect a static site. Expected package.json, Hugo, MkDocs, or index.html."
  );
}

function detectNodeProject(repoDir) {
  const pkg = JSON.parse(readFileSync(join(repoDir, "package.json"), "utf8"));
  const scripts = pkg.scripts || {};
  const deps = {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
  };

  const packageManager = detectPackageManager(repoDir);
  const install = installCommand(packageManager);
  let build = null;
  let outputDir = null;
  let label = "Node.js";

  if (deps.next) {
    label = "Next.js";
    if (scripts.export) {
      build = `${runScript(packageManager, "build")} && ${runScript(packageManager, "export")}`;
      outputDir = "out";
    } else if (scripts.build) {
      // Prefer static export when configured; otherwise try `out` then `.next` is not static.
      build = runScript(packageManager, "build");
      outputDir = existsSync(join(repoDir, "next.config.js")) ||
        existsSync(join(repoDir, "next.config.mjs")) ||
        existsSync(join(repoDir, "next.config.ts"))
        ? "out"
        : "out";
    }
  } else if (deps.astro) {
    label = "Astro";
    build = scripts.build ? runScript(packageManager, "build") : null;
    outputDir = "dist";
  } else if (deps.gatsby) {
    label = "Gatsby";
    build = scripts.build ? runScript(packageManager, "build") : null;
    outputDir = "public";
  } else if (deps.nuxt || deps["nuxt3"]) {
    label = "Nuxt";
    build = scripts.generate
      ? runScript(packageManager, "generate")
      : scripts.build
        ? runScript(packageManager, "build")
        : null;
    outputDir = "dist";
  } else if (deps.vite || deps["@vitejs/plugin-react"] || deps["@vitejs/plugin-vue"]) {
    label = "Vite";
    build = scripts.build ? runScript(packageManager, "build") : null;
    outputDir = "dist";
  } else if (deps["vitepress"]) {
    label = "VitePress";
    build = scripts.build
      ? runScript(packageManager, "build")
      : `${bin(packageManager)} vitepress build docs`;
    outputDir = "docs/.vitepress/dist";
  } else if (deps["@docusaurus/core"]) {
    label = "Docusaurus";
    build = scripts.build ? runScript(packageManager, "build") : null;
    outputDir = "build";
  } else if (deps.eleventy || deps["@11ty/eleventy"]) {
    label = "Eleventy";
    build = scripts.build ? runScript(packageManager, "build") : null;
    outputDir = "_site";
  } else if (scripts.build) {
    build = runScript(packageManager, "build");
  }

  if (!build && scripts.build) {
    build = runScript(packageManager, "build");
  }

  if (!build && !scripts.build) {
    // No build step — maybe already static assets in public/
    if (existsSync(join(repoDir, "public", "index.html"))) {
      return {
        kind: "static",
        install: null,
        build: null,
        outputDir: "public",
        label: "Static (public/)",
      };
    }
    if (existsSync(join(repoDir, "index.html"))) {
      return {
        kind: "static",
        install: null,
        build: null,
        outputDir: ".",
        label: "Static HTML",
      };
    }
    throw new Error('No "build" script found in package.json.');
  }

  return {
    kind: "node",
    install,
    build,
    outputDir,
    label,
    packageManager,
  };
}

function detectPackageManager(repoDir) {
  if (existsSync(join(repoDir, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(repoDir, "yarn.lock"))) return "yarn";
  if (existsSync(join(repoDir, "bun.lockb")) || existsSync(join(repoDir, "bun.lock"))) {
    return "bun";
  }
  return "npm";
}

function installCommand(pm) {
  switch (pm) {
    case "pnpm":
      return "corepack enable && pnpm install --frozen-lockfile || pnpm install";
    case "yarn":
      return "corepack enable && yarn install --frozen-lockfile || yarn install";
    case "bun":
      return "npm install -g bun && bun install";
    default:
      return "npm ci || npm install";
  }
}

function runScript(pm, script) {
  switch (pm) {
    case "pnpm":
      return `pnpm run ${script}`;
    case "yarn":
      return `yarn ${script}`;
    case "bun":
      return `bun run ${script}`;
    default:
      return `npm run ${script}`;
  }
}

function bin(pm) {
  return pm === "npm" ? "npx" : pm;
}

/**
 * After a build, resolve the directory that contains static assets.
 */
export function resolveOutputDir(repoDir, detected) {
  if (detected.outputDir) {
    const preferred = join(repoDir, detected.outputDir);
    if (existsSync(preferred) && hasHtmlOrAssets(preferred)) {
      return preferred;
    }
  }

  for (const candidate of OUTPUT_CANDIDATES) {
    const path = join(repoDir, candidate);
    if (existsSync(path) && hasHtmlOrAssets(path)) {
      return path;
    }
  }

  if (existsSync(join(repoDir, "index.html"))) {
    return repoDir;
  }

  throw new Error(
    "Build finished but no static output directory was found (tried dist, build, out, public, _site)."
  );
}

function hasHtmlOrAssets(dir) {
  try {
    const entries = readdirSync(dir);
    if (entries.includes("index.html")) return true;
    return entries.some((name) => {
      const full = join(dir, name);
      const stat = statSync(full);
      if (stat.isDirectory()) return true;
      return /\.(html|css|js|json|svg|png|jpg|webp|woff2?)$/i.test(name);
    });
  } catch {
    return false;
  }
}
