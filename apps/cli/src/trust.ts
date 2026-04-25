import fs from "node:fs/promises";
import path from "node:path";

const CONFIG_DIR = path.join(
  process.env.HOME ?? process.env.USERPROFILE ?? "~",
  ".config", "nexus-v1"
);
const TRUSTED_FILE = path.join(CONFIG_DIR, "trusted-dirs.json");

type TrustedDirs = { dirs: string[] };

async function readTrusted(): Promise<TrustedDirs> {
  try {
    const raw = await fs.readFile(TRUSTED_FILE, "utf8");
    return JSON.parse(raw) as TrustedDirs;
  } catch {
    return { dirs: [] };
  }
}

export async function isTrusted(dir: string): Promise<boolean> {
  const { dirs } = await readTrusted();
  return dirs.includes(path.resolve(dir));
}

export async function trustDir(dir: string): Promise<void> {
  const resolved = path.resolve(dir);
  const data = await readTrusted();
  if (!data.dirs.includes(resolved)) {
    data.dirs.push(resolved);
    await fs.mkdir(CONFIG_DIR, { recursive: true });
    await fs.writeFile(TRUSTED_FILE, JSON.stringify(data, null, 2), "utf8");
  }
}
