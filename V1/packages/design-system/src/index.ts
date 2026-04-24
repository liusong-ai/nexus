export type Theme = {
  bg: string; bgElevated: string; bgDim: string;
  fg: string; fgMuted: string; fgDim: string;
  border: string; borderDim: string;
  accent: string; accentDim: string;
  success: string; warn: string; danger: string;
  addition: string; deletion: string;
  userBubble: string;
};

export const midnight: Theme = {
  bg: "#0d0f12", bgElevated: "#14171c", bgDim: "#0a0c0e",
  fg: "#d8dadc", fgMuted: "#7a7f86", fgDim: "#4a4f56",
  border: "#242830", borderDim: "#1a1d22",
  accent: "#7ec8e3", accentDim: "#3d6a7a",
  success: "#8fc98f", warn: "#e8c07d", danger: "#e07a7a",
  addition: "#4a6f3f", deletion: "#6f3f3f",
  userBubble: "#1c2026",
};

// Nord — arctic blue palette
export const nord: Theme = {
  bg: "#2e3440", bgElevated: "#3b4252", bgDim: "#242933",
  fg: "#eceff4", fgMuted: "#9099a8", fgDim: "#616e80",
  border: "#434c5e", borderDim: "#3b4252",
  accent: "#88c0d0", accentDim: "#4c7a8a",
  success: "#a3be8c", warn: "#ebcb8b", danger: "#bf616a",
  addition: "#4a6f3f", deletion: "#6f3f3f",
  userBubble: "#3b4252",
};

// Ember — warm amber/orange tones
export const ember: Theme = {
  bg: "#1a1208", bgElevated: "#221a0d", bgDim: "#130d04",
  fg: "#e8d8b8", fgMuted: "#9a8a6a", fgDim: "#5a4a30",
  border: "#3a2e18", borderDim: "#2a2010",
  accent: "#e8a040", accentDim: "#7a5020",
  success: "#88c880", warn: "#e8c060", danger: "#d86858",
  addition: "#4a6f3f", deletion: "#6f3f3f",
  userBubble: "#221a0d",
};

// Smoke — high-contrast cool grey
export const smoke: Theme = {
  bg: "#111214", bgElevated: "#1a1c1f", bgDim: "#0c0d0e",
  fg: "#e2e4e6", fgMuted: "#808488", fgDim: "#484c50",
  border: "#2c2f33", borderDim: "#1e2124",
  accent: "#a0c8f0", accentDim: "#405870",
  success: "#90d090", warn: "#d8c870", danger: "#d87878",
  addition: "#4a6f3f", deletion: "#6f3f3f",
  userBubble: "#1a1c1f",
};

export type ThemeName = "midnight" | "nord" | "ember" | "smoke";

const themes: Record<ThemeName, Theme> = { midnight, nord, ember, smoke };

export const THEME_NAMES: readonly ThemeName[] = ["midnight", "nord", "ember", "smoke"];

// Mutable live binding — ES module live exports mean all importers see updates.
export let theme: Theme = midnight;
export let currentThemeName: ThemeName = "midnight";

export function setTheme(name: ThemeName): void {
  theme = themes[name];
  currentThemeName = name;
}

export const glyphs = {
  prompt: "❯",
  streaming: "◌",
  assistant: "◇",
  userPrefix: "you ›",
  running: "●",
  ok: "✓",
  fail: "✗",
  pending: "◌",
  warn: "▲",
  section: "◆",
  branch: "⎇",
  clock: "◷",
  search: "⌕",
  read: "⎗",
  cursor: "▋",
} as const;

// Backward compatibility for existing usages.
export const designTokens = {
  color: {
    textPrimary: midnight.fg,
    textSecondary: midnight.fgMuted,
    surfaceBase: midnight.bg,
    borderSubtle: midnight.border,
  },
} as const;
