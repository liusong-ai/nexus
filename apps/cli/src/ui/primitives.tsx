import { Box, Text, useStdout } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";

export function HRule({ color, label }: { color?: string; label?: string }): React.JSX.Element {
  const { stdout } = useStdout();
  const width = stdout.columns ?? 80;
  const c = color ?? theme.border;
  if (!label) {
    return <Text color={c}>{"─".repeat(width)}</Text>;
  }
  // Left-aligned: "─── LABEL ──────────────────"
  const prefix = "─── ";
  const suffix = " ─".repeat(Math.max(1, Math.floor((width - prefix.length - label.length - 1) / 2)));
  return (
    <Text color={c}>
      {prefix}
      <Text color={theme.fgMuted}>{label}</Text>
      {suffix}
    </Text>
  );
}

export function KeyHint({ k, desc, color }: { k: string; desc: string; color?: string }): React.JSX.Element {
  return (
    <Text>
      <Text color={theme.accent}>[{k}]</Text>
      <Text color={color ?? theme.fgMuted}> {desc}</Text>
    </Text>
  );
}

export function Badge({ children, color }: { children: React.ReactNode; color?: string }): React.JSX.Element {
  const c = color ?? theme.accent;
  return (
    <Text>
      <Text color={c}>[</Text>
      <Text color={c}>{children}</Text>
      <Text color={c}>]</Text>
    </Text>
  );
}

export function Frame({
  title,
  titleRight,
  children,
  borderColor,
  variant = "single",
}: {
  title?: string;
  titleRight?: string;
  children: React.ReactNode;
  borderColor?: string;
  variant?: "single" | "double";
}): React.JSX.Element {
  const bColor = borderColor ?? theme.border;
  return (
    <Box
      flexDirection="column"
      borderStyle={variant === "double" ? "double" : "round"}
      borderColor={bColor}
      paddingX={1}
    >
      {(title ?? titleRight) && (
        <Box justifyContent="space-between">
          {title && <Text color={theme.fgMuted}>{title}</Text>}
          {titleRight && <Text color={theme.fgDim}>{titleRight}</Text>}
        </Box>
      )}
      {children}
    </Box>
  );
}
