import { Box, Text, useStdout } from "ink";
import React from "react";
import { theme, glyphs } from "@nexus-v1/design-system";
import type { ReviewChange } from "@nexus-v1/review-model";
import type { ReviewState } from "@nexus-v1/state-store";

type Props = {
  review: ReviewState;
  scrollOffset: number;
};

// ── Diff parser ──────────────────────────────────────────────────────────────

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
      if (m) { oldLine = parseInt(m[1]!, 10); newLine = parseInt(m[2]!, 10); }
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

// ── Diff line renderer ────────────────────────────────────────────────────────

const NO_COL = "    ";

function fmtNo(n: number | null, width: number): string {
  if (n === null) return " ".repeat(width);
  return String(n).padStart(width);
}

function DiffLine({ line, numWidth }: { line: ParsedLine; numWidth: number }): React.JSX.Element {
  const { oldNo, newNo, type, content } = line;

  if (type === "meta") {
    return <Text color={theme.fgDim}>{content}</Text>;
  }

  if (type === "hunk") {
    // Extract the @@ ... @@ part and the trailing context
    const m = content.match(/^(@@ .+? @@)(.*)/);
    return (
      <Box>
        <Text color={theme.accentDim}>{m ? m[1] : content}</Text>
        {m && m[2] && <Text color={theme.fgDim}>{m[2]}</Text>}
      </Box>
    );
  }

  if (type === "added") {
    return (
      <Box>
        <Text color={theme.fgDim}>{NO_COL.slice(0, numWidth)} </Text>
        <Text color={theme.success}>{fmtNo(newNo, numWidth)}</Text>
        <Text color={theme.success}> + </Text>
        <Text color={theme.success}>{content}</Text>
      </Box>
    );
  }

  if (type === "removed") {
    return (
      <Box>
        <Text color={theme.danger}>{fmtNo(oldNo, numWidth)}</Text>
        <Text color={theme.fgDim}> {" ".repeat(numWidth)} </Text>
        <Text color={theme.danger}> - </Text>
        <Text color={theme.danger}>{content}</Text>
      </Box>
    );
  }

  // context
  return (
    <Box>
      <Text color={theme.fgDim}>{fmtNo(oldNo, numWidth)}</Text>
      <Text color={theme.fgDim}> {fmtNo(newNo, numWidth)}   </Text>
      <Text color={theme.fgMuted}>{content}</Text>
    </Box>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function getDiffLines(item: ReviewChange): string[] {
  if (item.diff) return item.diff.split("\n");
  if (item.afterText !== undefined) {
    return item.afterText.split("\n").map((l) => `+${l}`);
  }
  return ["(no diff available)"];
}

function shortPath(p: string, maxLen: number): string {
  if (p.length <= maxLen) return p;
  const parts = p.split("/");
  while (parts.length > 2 && parts.join("/").length > maxLen) parts.shift();
  return (parts.length < p.split("/").length ? "…/" : "") + parts.join("/");
}

// ── ReviewPane ────────────────────────────────────────────────────────────────

export function ReviewPane({ review, scrollOffset }: Props): React.JSX.Element {
  const { stdout } = useStdout();
  const termRows = stdout?.rows ?? 30;
  const termCols = stdout?.columns ?? 80;

  const { active, selectedItemId } = review;
  if (!active) return <></>;

  const items = active.items;
  const selectedItem = items.find((item) => item.id === selectedItemId) ?? items[0];
  const currentIndex = items.findIndex((item) => item.id === selectedItem?.id);

  const rawLines = selectedItem ? getDiffLines(selectedItem) : [];
  const parsed = parseDiff(rawLines);
  const totalLines = parsed.length;
  const totalHunks = countHunks(parsed);

  // Compute visible diff area height
  const fileListRows = Math.min(items.length, 3) + 1;
  const reservedRows = 3 /* header */ + fileListRows + 2 /* confirm strip */ + 1 /* padding */;
  const visibleDiffRows = Math.max(4, termRows - reservedRows);

  const clampedOffset = Math.min(scrollOffset, Math.max(0, totalLines - visibleDiffRows));
  const visibleLines = parsed.slice(clampedOffset, clampedOffset + visibleDiffRows);

  const hunkIdx = totalHunks > 0 ? currentHunkIndex(parsed, clampedOffset) : 0;
  const scrollPct = totalLines > visibleDiffRows
    ? Math.round((clampedOffset / Math.max(1, totalLines - visibleDiffRows)) * 100)
    : 100;

  // Line number column width
  const maxLineNo = parsed.reduce((m, l) => Math.max(m, l.oldNo ?? 0, l.newNo ?? 0), 0);
  const numWidth = Math.max(2, String(maxLineNo).length);

  // Summary stats for the header
  const totalIns = active.items.reduce((s, i) => s + i.insertions, 0);
  const totalDel = active.items.reduce((s, i) => s + i.deletions, 0);

  return (
    <Box flexDirection="column" marginX={1} flexGrow={1}>

      {/* ── Status header ── */}
      <Box justifyContent="space-between" paddingX={1}>
        <Box gap={2}>
          <Text bold inverse color={theme.warn}> PENDING </Text>
          <Text color={theme.fgMuted}>
            proposed change · {items.length} file{items.length !== 1 ? "s" : ""}
          </Text>
          <Text color={theme.success}>+{totalIns}</Text>
          <Text color={theme.danger}>-{totalDel}</Text>
        </Box>
        <Box gap={2}>
          {totalHunks > 0 && (
            <Text color={theme.fgDim}>hunk {hunkIdx} of {totalHunks}</Text>
          )}
          <Text color={theme.fgDim}>{currentIndex + 1}/{items.length}</Text>
          {totalLines > visibleDiffRows && <Text color={theme.fgDim}>{scrollPct}%</Text>}
        </Box>
      </Box>

      {/* ── File list ── */}
      <Box flexDirection="column" paddingX={1}>
        {items.slice(0, 3).map((item) => {
          const sel = item.id === selectedItem?.id;
          return (
            <Box key={item.id} gap={1}>
              <Text color={sel ? theme.accent : theme.fgDim}>{sel ? "›" : " "}</Text>
              <Text color={sel ? theme.fg : theme.fgMuted}>
                {shortPath(item.path, termCols - 24)}
              </Text>
              <Text color={theme.success}>+{item.insertions}</Text>
              <Text color={theme.danger}>-{item.deletions}</Text>
            </Box>
          );
        })}
        {items.length > 3 && (
          <Text color={theme.fgDim}>  ··· {items.length - 3} more files  [/] to navigate</Text>
        )}
      </Box>

      {/* ── Diff view ── */}
      <Box flexDirection="column" borderStyle="single" borderColor={theme.border} marginTop={0} flexGrow={1} overflow="hidden">
        {visibleLines.map((line, i) => (
          <DiffLine key={clampedOffset + i} line={line} numWidth={numWidth} />
        ))}
        {totalLines > visibleDiffRows && clampedOffset + visibleDiffRows < totalLines && (
          <Text color={theme.fgDim}>  ··· {totalLines - clampedOffset - visibleDiffRows} more lines ···</Text>
        )}
      </Box>

      {/* ── Confirmation strip ── */}
      {selectedItem && (
        <Box paddingX={1} paddingTop={0} justifyContent="space-between">
          <Box gap={1}>
            <Text color={theme.accent}>{glyphs.section}</Text>
            <Text color={theme.fgMuted}>apply to</Text>
            <Text bold color={theme.fg}>{shortPath(selectedItem.path, termCols - 44)}</Text>
            <Text color={theme.fgMuted}>?</Text>
          </Box>
          <Box gap={2}>
            <Box gap={1}><Text bold color={theme.success}>[a] yes</Text></Box>
            <Box gap={1}><Text color={theme.fgMuted}>[e] edit first</Text></Box>
            <Box gap={1}><Text bold color={theme.danger}>[r] reject</Text></Box>
          </Box>
        </Box>
      )}
    </Box>
  );
}
