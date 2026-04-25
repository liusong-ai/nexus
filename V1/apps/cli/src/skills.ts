import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Skill = {
  slug: string;        // category/name
  name: string;
  category: string;
  description: string;
  persona?: string | undefined;
  tags: string[];
  prompt: string;      // markdown body with frontmatter stripped
};

const FM_RE = /^---\s*\n([\s\S]*?)\n---\s*\n/;

function parseYamlFrontmatter(raw: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const line of raw.split("\n")) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim();
    const val = line.slice(colon + 1).trim();
    if (!key) continue;
    // Parse list values like [a, b, c]
    if (val.startsWith("[") && val.endsWith("]")) {
      result[key] = val.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean);
    } else {
      result[key] = val.replace(/^["']|["']$/g, "");
    }
  }
  return result;
}

async function parseSkillFile(filePath: string, rootDir: string): Promise<Skill | null> {
  let text: string;
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch {
    return null;
  }

  let fm: Record<string, unknown> = {};
  let body = text;

  const m = FM_RE.exec(text);
  if (m) {
    try { fm = parseYamlFrontmatter(m[1] ?? ""); } catch { /* ignore */ }
    body = text.slice(m[0].length).trim();
  }

  const rel = path.relative(rootDir, filePath);
  const parts = rel.split(path.sep);
  const category = parts.length > 1 ? (parts[0] ?? "common") : "common";
  if (category === "personas") return null;

  const name = (fm["name"] as string | undefined) ?? path.basename(filePath, ".md");
  const expose = (fm["expose"] as string[] | undefined) ?? ["slash_command"];
  if (!expose.includes("slash_command") && !expose.includes("mcp_tool")) return null;

  return {
    slug: `${category}/${name}`,
    name,
    category,
    description: (fm["description"] as string | undefined) ?? "",
    persona: (fm["persona"] as string | undefined) ?? undefined,
    tags: (fm["tags"] as string[] | undefined) ?? [],
    prompt: body,
  };
}

async function loadPersona(dir: string, name: string): Promise<string | null> {
  const p = path.join(dir, "personas", `${name}.md`);
  try {
    const text = await fs.readFile(p, "utf8");
    const m = FM_RE.exec(text);
    return m ? text.slice(m[0].length).trim() : text.trim();
  } catch {
    return null;
  }
}

async function loadFromDir(dir: string): Promise<Skill[]> {
  const skills: Skill[] = [];
  let entries: string[] = [];
  try {
    const raw = await fs.readdir(dir, { recursive: true });
    entries = raw.map((e) => String(e));
  } catch {
    return skills;
  }
  for (const entry of entries) {
    if (!entry.endsWith(".md")) continue;
    const full = path.join(dir, entry);
    const skill = await parseSkillFile(full, dir);
    if (skill) skills.push(skill);
  }
  return skills;
}

export async function loadSkills(extraDirs: string[] = []): Promise<Skill[]> {
  // In dev/interpreted mode, skills live next to this file in skills/builtin/.
  // In a Bun compiled binary, import.meta.dirname is the virtual /$bunfs/root,
  // so we fall back to process.execPath to locate the real binary directory.
  const metaDir = path.dirname(fileURLToPath(import.meta.url));
  const execDir = path.dirname(process.execPath);
  const candidateDirs = [...new Set([metaDir, execDir])];
  const builtinDirs = candidateDirs.map((d) => path.join(d, "skills", "builtin"));

  const dirs = [...builtinDirs, ...extraDirs];
  const seen = new Map<string, Skill>();

  for (const dir of dirs) {
    const loaded = await loadFromDir(dir);
    for (const skill of loaded) {
      seen.set(skill.slug, skill); // later dirs override earlier
    }
  }

  return Array.from(seen.values());
}

/**
 * Render skill prompt: substitute $ARGUMENTS placeholder and optionally
 * prepend persona text (if persona is resolved externally).
 */
export function renderSkillPrompt(skill: Skill, args = "", personaText?: string): string {
  const parts: string[] = [];
  if (personaText) {
    parts.push(personaText);
    parts.push("\n---\n");
  }
  parts.push(skill.prompt.replace(/\$ARGUMENTS/g, args).replace(/\$SELECTION/g, args));
  return parts.join("").trim();
}
