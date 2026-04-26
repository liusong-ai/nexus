import { Box, Text } from "ink";
import React from "react";
import { theme } from "@nexus-v1/design-system";

export function HRule({ color, label }: { color?: string; label?: string }): React.JSX.Element {
  const c = color ?? theme.border;
  if (!label) {
    return <Text color={c} wrap="truncate">{"─".repeat(500)}</Text>;
  }
  // Left-aligned: "─── LABEL ─ ─ ─ ─ ─ ..."  truncated at parent width
  return (
    <Text color={c} wrap="truncate">
      {"─── "}
      <Text color={theme.fgMuted}>{label}</Text>
      {" ─".repeat(200)}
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
