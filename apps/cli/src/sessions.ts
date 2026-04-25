import fs from "node:fs/promises";
import path from "node:path";
import type { MessageState } from "@nexus-v1/state-store";

export type SavedSession = {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  messages: MessageState[];
};

function sessionsDir(): string {
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  return path.join(home, ".local", "share", "nexus-v1", "sessions");
}

function sessionPath(sessionId: string): string {
  return path.join(sessionsDir(), `${sessionId}.json`);
}

export function generateSessionId(): string {
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function deriveTitle(messages: readonly MessageState[]): string {
  const first = messages.find((m) => m.role === "user");
  if (!first) return "Untitled session";
  return first.text.slice(0, 60).replace(/\r?\n/g, " ").trim() || "Untitled session";
}

export async function saveSession(sessionId: string, messages: readonly MessageState[]): Promise<void> {
  if (messages.length === 0) return;

  const dir = sessionsDir();
  await fs.mkdir(dir, { recursive: true });

  const filePath = sessionPath(sessionId);

  let existing: SavedSession | null = null;
  try {
    const raw = await fs.readFile(filePath, "utf8");
    existing = JSON.parse(raw) as SavedSession;
  } catch {
    existing = null;
  }

  const now = new Date().toISOString();
  const session: SavedSession = {
    id: sessionId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    title: deriveTitle(messages),
    messages: messages as MessageState[]
  };

  await fs.writeFile(filePath, JSON.stringify(session, null, 2), "utf8");
}

export async function loadLastSession(): Promise<SavedSession | null> {
  const dir = sessionsDir();

  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  const jsonFiles = entries.filter((e) => e.isFile() && e.name.endsWith(".json")).map((e) => e.name);
  if (jsonFiles.length === 0) return null;

  const stats = await Promise.all(
    jsonFiles.map(async (name) => {
      const p = path.join(dir, name);
      try {
        const stat = await fs.stat(p);
        return { name, mtimeMs: stat.mtimeMs };
      } catch {
        return { name, mtimeMs: 0 };
      }
    })
  );

  const newest = stats.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
  if (!newest) return null;

  try {
    const raw = await fs.readFile(path.join(dir, newest.name), "utf8");
    return JSON.parse(raw) as SavedSession;
  } catch {
    return null;
  }
}

export async function loadSessionById(id: string): Promise<SavedSession | null> {
  try {
    const raw = await fs.readFile(sessionPath(id), "utf8");
    return JSON.parse(raw) as SavedSession;
  } catch {
    return null;
  }
}

export async function listSessions(limit = 10): Promise<SavedSession[]> {
  const dir = sessionsDir();

  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const jsonFiles = entries.filter((e) => e.isFile() && e.name.endsWith(".json")).map((e) => e.name);
  if (jsonFiles.length === 0) return [];

  const loaded = (
    await Promise.all(
      jsonFiles.map(async (name) => {
        try {
          const raw = await fs.readFile(path.join(dir, name), "utf8");
          return JSON.parse(raw) as SavedSession;
        } catch {
          return null;
        }
      })
    )
  ).filter((s): s is SavedSession => s !== null);

  return loaded.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit);
}
