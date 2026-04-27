import { Box, Text, useStdout } from "ink";
import React from "react";
import { theme, glyphs } from "@nexus-v1/design-system";
import type { ReviewChange } from "@nexus-v1/review-model";
import type { ReviewState } from "@nexus-v1/state-store";

type Props = {
  review: ReviewState;
  scrollOffset: number;
};

type LineType = "context" | "added" | "removed" | "hunk" | "meta";

type ParsedLine = {
  oldNo: number | null;
  newNo: number | null;
  type: LineType;
  content: string;
  raw: string;
};

function parseDiff(diffLines: string[]): ParsedLine[] {
  const result: ParsedLine[] = [];
  let oldLine = 0;
  let newLine = 0;

  for (const raw of diffLines) {
    if (raw.startsWith("@@")) {
      const m = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        oldLine = parseInt(m[1]!, 10);
        newLine = parseInt(m[2]!, 10);
      }
      result.push({ oldNo: null, newNo: null, type: "hunk", content: raw, raw });
    } else if (raw.startsWith("+") && !raw.startsWith("+++")) {
      result.push({ oldNo: null, newNo: newLine++, type: "added", content: raw.slice(1), raw });
    } else if (raw.startsWith("-") && !raw.startsWith("---")) {
      result.push({ oldNo: oldLine++, newNo: null, type: "removed", content: raw.slice(1), raw });
    } else if (raw.startsWith("---") || raw.startsWith("+++")) {
      result.push({ oldNo: null, newNo: null, type: "meta", content: raw, raw });
    } else {
      const content = raw.startsWith(" ") ? raw.slice(1) : raw;
      result.push({ oldNo: oldLine++, newNo: newLine++, type: "context", content, raw });
    }
  }

  return result;
}

function getDiffLines(item: ReviewChange): string[] {
  if (item.diff) return item.diff.split("\n");
  if (item.afterText !== undefined) return item.afterText.split("\n").map((l) => `+${l}`);
  return ["(no diff available)"];
}

function truncate(text: string, maxLen: number): string {
  const safe = Math.max(8, maxLen);
  if (text.length <= safe) return text;
  return text.slice(0, safe - 1) + "…";
}

function shortPath(p: string, maxLen: number): string {
  if (p.length <= maxLen) return p;

  const originalParts = p.split("/");
  const parts = [...originalParts];

  while (parts.length > 2 && parts.join("/").length > maxLen) {
    parts.shift();
  }

  return (parts.length < originalParts.length ? "…/" : "") + parts.join("/");
}

function countHunks(lines: ParsedLine[]): number {
  return lines.filter((l) => l.type === "hunk").length;
}

function currentHunkIndex(lines: ParsedLine[], scrollOffset: number): number {
  let hunk = 0;

  for (let i = 0; i < Math.min(scrollOffset + 1, lines.length); i++) {
    if (lines[i]?.type === "hunk") hunk++;
  }

  return Math.max(1, hunk);
}

function fmtNo(n: number | null, width: number): string {
  if (n === null) return " ".repeat(width);
  return String(n).padStart(width);
}

function DiffLine({
  line,
  numWidth,
  maxContentCols,
}: {
  line: ParsedLine;
  numWidth: number;
  maxContentCols: number;
}): React.JSX.Element {
  const { oldNo, newNo, type, content } = line;

  if (type === "meta") {
    return <Text color={theme.fgDim} wrap="truncate">{truncate(content, maxContentCols)}</Text>;
  }

  if (type === "hunk") {
    const m = content.match(/^(@@ .+? @@)(.*)/);

    return (
      <Box width="100%" overflow="hidden">
        <Text color={theme.accent} wrap="truncate">
          {truncate(m?.[1] ?? content, Math.max(8, maxContentCols - 10))}
        </Text>
        {m?.[2] && (
          <Text color={theme.fgDim} wrap="truncate">
            {truncate(m[2] ?? "", Math.max(8, maxContentCols - 20))}
          </Text>
        )}
      </Box>
    );
  }

  if (type === "added") {
    return (
      <Box width="100%" overflow="hidden">
        <Text color={theme.fgDim}>{" ".repeat(numWidth)} </Text>
        <Text color={theme.success}>{fmtNo(newNo, numWidth)}</Text>
        <Text color={theme.success}> + </Text>
        <Text color={theme.success} wrap="truncate">{truncate(content, maxContentCols)}</Text>
      </Box>
    );
  }

  if (type === "removed") {
    return (
      <Box width="100%" overflow="hidden">
        <Text color={theme.danger}>{fmtNo(oldNo, numWidth)}</Text>
        <Text color={theme.fgDim}> {" ".repeat(numWidth)} </Text>
        <Text color={theme.danger}> - </Text>
        <Text color={theme.danger} wrap="truncate">{truncate(content, maxContentCols)}</Text>
      </Box>
    );
  }

  return (
    <Box width="100%" overflow="hidden">
      <Text color={theme.fgDim}>{fmtNo(oldNo, numWidth)}</Text>
      <Text color={theme.fgDim}> {fmtNo(newNo, numWidth)}   </Text>
      <Text color={theme.fgMuted} wrap="truncate">{truncate(content, maxContentCols)}</Text>
    </Box>
  );
}

export function ReviewPane({ review, scrollOffset }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const cols = stdout.columns ?? 80;
  const rows = stdout.rows ?? 24;

  const { active, selectedItemId } = review;
  if (!active) return <></>;

  const items = active.items;
  const selectedItem = items.find((item) => item.id === selectedItemId) ?? items[0];
  const currentIndex = Math.max(0, items.findIndex((item) => item.id === selectedItem?.id));

  const rawLines = selectedItem ? getDiffLines(selectedItem) : [];
  const parsed = parseDiff(rawLines);

  const totalLines = parsed.length;
  const totalHunks = countHunks(parsed);

  const modalWidth = Math.min(Math.max(72, cols - 8), cols - 4);
  const modalHeight = Math.min(Math.max(16, rows - 8), rows - 4);
  const diffHeight = Math.max(6, modalHeight - 9);

  const clampedOffset = Math.min(scrollOffset, Math.max(0, totalLines - diffHeight));
  const visibleLines = parsed.slice(clampedOffset, clampedOffset + diffHeight);

  const hunkIdx = totalHunks > 0 ? currentHunkIndex(parsed, clampedOffset) : 0;
  const scrollPct = totalLines > diffHeight
    ? Math.round((clampedOffset / Math.max(1, totalLines - diffHeight)) * 100)
    : 100;

  const maxLineNo = parsed.reduce((m, l) => Math.max(m, l.oldNo ?? 0, l.newNo ?? 0), 0);
  const numWidth = Math.max(2, String(maxLineNo).length);

  const totalIns = active.items.reduce((s, i) => s + i.insertions, 0);
  const totalDel = active.items.reduce((s, i) => s + i.deletions, 0);

  const maxContentCols = Math.max(20, modalWidth - 18);

  return (
    <Box
      width="100%"
      height="100%"
      flexDirection="column"
      justifyContent="center"
      alignItems="center"
      overflow="hidden"
    >
      <Box
        width={modalWidth}
        height={modalHeight}
        flexDirection="column"
        borderStyle="single"
        borderColor={theme.border}
        paddingX={1}
        overflow="hidden"
      >
        <Box height={1} justifyContent="space-between" overflow="hidden">
          <Box gap={1} overflow="hidden">
            <Text bold inverse color={theme.warn}> PENDING </Text>
            <Text bold color={theme.fg}>proposed change</Text>
            <Text color={theme.fgDim}>·</Text>
            <Text color={theme.accent}>{items.length} file{items.length !== 1 ? "s" : ""}</Text>
            <Text color={theme.success}>+{totalIns}</Text>
            <Text color={theme.danger}>-{totalDel}</Text>
          </Box>

          <Box gap={2} flexShrink={0}>
            {totalHunks > 0 && <Text color={theme.fgDim}>hunk {hunkIdx}/{totalHunks}</Text>}
            <Text color={theme.fgDim}>{currentIndex + 1}/{items.length}</Text>
            {totalLines > diffHeight && <Text color={theme.fgDim}>{scrollPct}%</Text>}
          </Box>
        </Box>

        <Box height={1} overflow="hidden">
          <Text color={theme.accent}>
            @@ {selectedItem ? shortPath(selectedItem.path, modalWidth - 8) : "(no file)"} @@
          </Text>
        </Box>

        <Box
          width="100%"
          height={diffHeight}
          flexDirection="column"
          overflow="hidden"
        >
          {visibleLines.map((line, i) => (
            <DiffLine
              key={clampedOffset + i}
              line={line}
              numWidth={numWidth}
              maxContentCols={maxContentCols}
            />
          ))}

          {totalLines > diffHeight && clampedOffset + diffHeight < totalLines && (
            <Text color={theme.fgDim} wrap="truncate">
              ··· {totalLines - clampedOffset - diffHeight} more lines ···
            </Text>
          )}
        </Box>

        <Box
          height={3}
          flexDirection="column"
          borderStyle="single"
          borderColor={theme.borderDim}
          paddingX={1}
          marginTop={1}
          overflow="hidden"
        >
          <Box height={1} justifyContent="space-between" overflow="hidden">
            <Box gap={1} overflow="hidden">
              <Text color={theme.fgMuted}>{glyphs.section}</Text>
              <Text bold color={theme.fg}>apply this patch to</Text>
              <Text color={theme.accent} wrap="truncate">
                {selectedItem ? shortPath(selectedItem.path, modalWidth - 36) : "(no file)"}
              </Text>
              <Text color={theme.fgMuted}>?</Text>
            </Box>

            <Box gap={2} flexShrink={0}>
              <Text color={theme.success}>[a] yes</Text>
              <Text color={theme.fgMuted}>[e] edit first</Text>
              <Text color={theme.danger}>[r] reject</Text>
            </Box>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}