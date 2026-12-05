import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const apiDir = path.join(root, "app", "api");
const backupDir = path.join(root, ".api-static-backup");

function restore() {
  if (fs.existsSync(backupDir)) {
    if (fs.existsSync(apiDir)) {
      fs.rmSync(apiDir, { recursive: true, force: true });
    }
    fs.renameSync(backupDir, apiDir);
  }
}

try {
  // Static export cannot contain route handlers. Move them outside app/ for
  // the duration of the build, then restore them in finally.
  restore();
  if (!fs.existsSync(apiDir)) {
    throw new Error("app/api not found");
  }
  fs.renameSync(apiDir, backupDir);

  const nextBin = path.join(
    root,
    "node_modules",
    "next",
    "dist",
    "bin",
    "next",
  );
  const result = spawnSync(process.execPath, [nextBin, "build"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, STATIC_EXPORT: "1" },
  });
  if (result.status !== 0) {
    process.exitCode = result.status || 1;
  }
} finally {
  restore();
}
