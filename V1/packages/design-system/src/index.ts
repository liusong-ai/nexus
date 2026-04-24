export const midnight = {
  bg: "#0d0f12",
  bgElevated: "#14171c",
  bgDim: "#0a0c0e",
  fg: "#d8dadc",
  fgMuted: "#7a7f86",
  fgDim: "#4a4f56",
  border: "#242830",
  borderDim: "#1a1d22",
  accent: "#7ec8e3",
  accentDim: "#3d6a7a",
  success: "#8fc98f",
  warn: "#e8c07d",
  danger: "#e07a7a",
  addition: "#4a6f3f",
  deletion: "#6f3f3f",
  userBubble: "#1c2026",
} as const;

export type Theme = typeof midnight;

export const theme = midnight;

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
