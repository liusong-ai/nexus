# Handoff: NEXUS TUI

## Overview
NEXUS is a terminal-based AI agent — a general-purpose assistant for code editing, shell/DevOps work, data analysis, and research. This handoff bundles the design for the TUI (Text User Interface) across six operational states:

1. **Idle / Welcome** — startup banner + slash-command palette
2. **Thinking stream** — collapsible reasoning with token counter
3. **Tool-call cards** — stacked function invocations with status
4. **Diff review** — unified patch + apply/edit/reject prompt
5. **Permission gate** — risk-annotated approval modal
6. **Error + recovery** — failed tool output with plan tracker + MCP panel

All six share a common shell (top status bar + content + input prompt + bottom status bar) and a four-theme system (midnight / paper / amber / solarized).

## About the Design Files
The files in this bundle are **design references created in HTML/React** — prototypes showing intended look and behavior, not production code to copy directly. The TUI target is a real terminal, which means the final implementation will be in a framework like **Ink** (React for CLI), **Textual** (Python), **Bubble Tea** (Go), or **Ratatui** (Rust) — not HTML.

Use the HTML prototypes to understand:
- Information architecture of each state
- Which primitives (frames, status bars, cards) are reused
- Exact glyphs, spacing ratios, and color tokens
- Interaction affordances (keybinds shown in the bottom bar)

Then recreate the designs in your chosen TUI framework using its idiomatic primitives (e.g. Ink's `<Box borderStyle="round">`, Textual's `Container` widgets, Bubble Tea's `lipgloss` styling).

## Fidelity
**High-fidelity.** All colors, glyphs, spacing, and copy are final. Typography is constrained to a monospace family (every cell is one column wide in a real terminal — the web prototype uses JetBrains Mono as a faithful stand-in). Reproduce exact hex values, exact Unicode glyphs, and exact keybinding labels.

---

## Global shell

Every screen uses this layout, top to bottom:

```
┌─ TopBar ──────────────────────────────────────────────────────────┐
│ NEXUS v0.4.1   ~/repo/payments-api   ⎇ main    model sonnet-4.5 sess_7f3a │
├───────────────────────────────────────────────────────────────────┤
│                                                                   │
│                       CONTENT AREA                                │
│                                                                   │
├───────────────────────────────────────────────────────────────────┤
│ Prompt input (if applicable)                                      │
├─ BottomBar ───────────────────────────────────────────────────────┤
│ [/] cmds  [⇥] files  [⌃R] run  [?] help      ctx 34%  $0.42  12m  │
└───────────────────────────────────────────────────────────────────┘
```

**Container dimensions** (web prototype): `820×560` inside a macOS terminal chrome. In a real terminal these map to columns × rows (e.g. ~100×30).

**Status bars** have:
- 6px vertical / 14px horizontal padding
- 18px gap between segments
- 12px font, muted foreground color
- Top bar: `border-bottom: 1px solid border`
- Bottom bar: `border-top: 1px solid border`
- Segments MUST be `whiteSpace: nowrap` to prevent wrapping

---

## Design Tokens

### Themes
Four themes. `midnight` is the default. Tokens are the API — screens reference `theme.fg`, `theme.accent`, etc., never raw hex.

#### midnight (default — modern dark)
```
bg            #0d0f12
bgElevated    #14171c
bgDim         #0a0c0e
fg            #d8dadc
fgMuted       #7a7f86
fgDim         #4a4f56
border        #242830
borderDim     #1a1d22
accent        #7ec8e3   (cool cyan-blue)
accentDim     #3d6a7a
success       #8fc98f
warn          #e8c07d
danger        #e07a7a
addition      #4a6f3f   additionBg  rgba(74,111,63,0.18)
deletion      #6f3f3f   deletionBg  rgba(111,63,63,0.18)
userBubble    #1c2026
```

#### paper (light editorial)
```
bg #f4f1ea  bgElevated #ebe7dd  bgDim #e8e3d6
fg #1a1815  fgMuted #6a6660  fgDim #a39f97
border #c8c1b2  borderDim #d8d2c4
accent #9a3f24  (burnt sienna)  accentDim #c08a70
success #4a6b3a  warn #8a6818  danger #9a2f2a
addition #4a6b3a  deletion #9a2f2a
userBubble #e3ddce
```

#### amber (CRT phosphor — includes scanline overlay)
```
bg #120a04  bgElevated #1a0f06  bgDim #0a0502
fg #ffb54a  fgMuted #b07c2a  fgDim #6a4a1a
border #5a3f15  borderDim #3a2a0d
accent #ffe08a  accentDim #b88d3a
success #c8d460  warn #ffd060  danger #ff7a3a
userBubble #2a1a0a
scanline: true   (repeating horizontal lines, 3px period, mix-blend multiply)
```

#### solarized (warm muted)
```
bg #002b36  bgElevated #073642  bgDim #001f27
fg #93a1a1  fgMuted #657b83  fgDim #586e75
border #0e4653  borderDim #08323c
accent #b58900  accentDim #7a5c0a
success #859900  warn #cb4b16  danger #dc322f
userBubble #073642
```

### Typography
- **Family**: `JetBrains Mono` primary, `IBM Plex Mono` fallback, then `Menlo`, `Consolas`, `ui-monospace`.
- **Weights used**: 400 (body), 500 (names / keys / emphasis), 600 (accents, prompt prefix).
- **Sizes** (web prototype px — map to terminal rows in real implementation):
  - 13px — body chat, tool names
  - 12px — status bars, card subtitles, key hints
  - 11px — badges, timestamps
  - 10px — divider labels, meta
- **Line height**: 1.35 default, 1.5 for diff and code blocks, 1.6 for thinking stream italic.
- Amber theme adds `text-shadow: 0 0 6px rgba(255,181,74,.35)` on the banner only.

### Spacing scale
- Micro: 2, 4, 6
- Small: 8, 10, 12, 14
- Medium: 18, 22
- Large: 48, 60, 80

### Glyph vocabulary
These Unicode characters appear throughout — use them verbatim.

| Purpose | Glyph |
|---|---|
| Box borders (single) | `╭ ╮ ╰ ╯ ─ │` |
| Box borders (double — permission modal) | `╔ ╗ ╚ ╝ ═ ║` |
| Box borders (heavy — optional) | `┏ ┓ ┗ ┛ ━ ┃` |
| Prompt prefix | `❯` |
| Assistant turn | `◇` |
| User turn | `you ›` |
| Running tool | `●` (pulsing) |
| OK tool | `✓` |
| Failed tool | `✗` |
| Pending tool | `◌` |
| Warning / permission | `▲` |
| Section marker | `◆` |
| Connection status (on) | `●` success / `●` warn / `●` dim |
| Context bar fill | `█` accent, `░` borderDim |
| Diamond bullet | `◆` |
| Branch | `⎇` |
| Clock | `◷` |
| Search | `⌕` |
| Read | `⎗` |

---

## Primitive components

Recreate these building blocks first, then compose screens from them.

### 1. Frame (ASCII box)
A titled, rounded-corner box using box-drawing chars. Props:
- `title` — baked into the top border with 6px lateral padding
- `titleRight` — optional right-aligned meta in the top border
- `variant` — `single` (default) / `double` / `heavy`
- `accent` — border color override (used for permission = warn color)
- Body padding: 6px 10px

### 2. StatusBar
Horizontal bar with left-aligned and right-aligned segment arrays. `position: 'top' | 'bottom'` swaps the border side. See global shell above for styling.

### 3. Badge
Inline tag. Props: `color`, `outline`. Styling:
- Padding `0 6px`, 11px font, uppercase, letter-spacing 0.5
- Filled: background `${color}1f`, border `1px solid ${color}33`
- Outline: transparent bg, `1px solid ${color}`

### 4. Prompt
The input line.
- 10px 14px padding
- 1px solid border, bgElevated background
- Prefix in accent color, weight 600 (default `❯`, `◌` while streaming)
- Blinking cursor: `▋` glyph, 1.1s steps(1) blink animation
- Placeholder in `fgDim`

### 5. ToolCard
Tool/function invocation display.
- 2px left border in status color (running=accent, ok=success, err=danger, pending=warn)
- 12px left padding, 14px bottom margin
- Header row: status glyph · icon · **name** · `(args in fgMuted)` · duration right-aligned in fgDim
- Running glyph pulses; 1.4s ease-in-out, opacity 1 → 0.35 → 1
- Children indented 22px, fgMuted, 12px

### 6. Diff
Unified diff block.
- 1px solid borderDim, bgDim background
- Gutter: 42px right-aligned line number in fgDim (userSelect: none)
- Sign column: 18px, showing `+` `-` ` ` or `@@`
- Hunk headers (`@@`) in accent
- Addition rows: additionBg background, addition color
- Deletion rows: deletionBg background, deletion color
- Content column: whiteSpace: pre, 12px mono

### 7. UserTurn / AssistantTurn
- **User**: `userBubble` background, 2px left accent border, `you ›` prefix, 8px 12px padding
- **Assistant**: 18px-wide glyph column (`◇` default, `▲` for errors), no background

### 8. Key hint
Inline keybind label: `[k] description`
- Key: 1px 5px padding, 1px solid border, bgElevated bg, accent color
- Label: fgMuted, 11px

### 9. Divider
Horizontal rule. Optional uppercase label centered in fgMuted with 1px letter-spacing, 10px font.

---

## Screens

### 1. Idle / Welcome
**Purpose**: First screen after startup. Shows identity, readiness, and available commands.

**Layout** (top to bottom):
1. TopBar
2. ASCII banner (5 lines, `NEXUS` block letters, accent color, 10px mono, 1.1 line height)
3. Status line: `ready · connected to ● anthropic · 3 mcp servers attached` — 12px fgMuted
4. Divider with label `quick start`
5. 2-column grid of commands (12px, 68px key column in accent, description in fgMuted):
   - `/help` — show available commands
   - `/model` — switch reasoning model
   - `/plan` — generate a todo list from a goal
   - `/run` — execute a shell command
   - `/diff` — review pending file changes
   - `/mcp` — manage MCP server connections
   - `/cost` — show session usage + spend
   - `/clear` — clear conversation history
6. Tip line at bottom: `tip — press ⇥ to reference a file · @ to mention a symbol`
7. Prompt with placeholder `ask, plan, or type /`
8. BottomBar (ctx 0%, $0.00, 0s)

### 2. Thinking stream
**Purpose**: Show the model is actively reasoning before committing to tool calls.

**Key elements**:
- User turn: the request
- **Thinking block**: `▾ THINKING — 847 tokens · 4.2s` header, then italic 12px fgMuted text indented with 2px borderDim left border, 1.6 line height. Must be collapsible (the `▾` toggles to `▸`).
- Assistant turn intro (short acknowledgement)
- Two completed ToolCards (`read_file`, `grep`) with `ok` status
- One `running` ToolCard with pulsing description
- Prompt replaced with `◌ esc to interrupt` (non-editable)
- BottomBar keys: `esc interrupt`, `⌃T toggle thinking`, `⌃C cancel`

### 3. Tool-call cards
**Purpose**: Show an ordered queue of function invocations.

**Key elements**:
- User turn + assistant ack
- 4 ToolCards showing lifecycle variety:
  - `shell` (ok, match count)
  - `git_blame` (ok, warn count)
  - `mcp::linear search_issues` (running, pulsing)
  - `summarize` (pending, dimmed)
- Divider
- Summary row: `calls 4 · ok 2 · running 1 · queued 1 · tokens 12.4k`

### 4. Diff review
**Purpose**: Review proposed file changes before applying.

**Key elements**:
- Header row: `[pending]` badge · `proposed change · 1 file · +9 −4` · right-aligned `hunk 1 of 2`
- Diff block with realistic TypeScript (`retry.ts` refactor to exponential backoff + jitter)
- Apply prompt bar at bottom: pulsing `◆` warn glyph, question, inline actions `[a] yes` (success), `[e] edit first` (muted), `[q] reject` (danger)
- No input prompt (keybinds replace it)
- BottomBar keys: `a apply`, `e edit`, `n next hunk`, `q reject`

### 5. Permission gate
**Purpose**: Block and request approval before any action with elevated risk.

**Key elements**:
- User turn + assistant ack
- Centered Frame with `variant="double"`, `accent={theme.warn}`, title ` PERMISSION REQUIRED `, titleRight `risk: elevated`
- Frame contents (width 560px):
  - Large `▲` warn icon + heading + subheading
  - Command preview box (bgDim, borderDim border, `$` prefix in accent)
  - Meta grid (2 cols, `fgDim` labels): touches / network / reversible
  - Dashed divider
  - 4 action chips as horizontal row:
    - `[1] allow once` (success border + text)
    - `[2] allow this session` (accent)
    - `[3] always allow` (border, muted)
    - `[n] deny` (danger border + text)
- No input prompt
- BottomBar keys: `1 once`, `2 session`, `3 always`, `n deny`

### 6. Error + recovery
**Purpose**: Show a failed tool call, explain the cause, offer retries, and keep the plan visible.

**Layout**: Two-column (flex 1.4 / 260px fixed).

**Left column**:
- Failed ToolCard (`shell.exec pnpm test billing`, err, 12.3s)
- Inside it: red-tinted log excerpt with FAIL line, bullet, expected vs received (red), stack frame (dim)
- Assistant turn with `▲` glyph: error diagnosis
- Action chip row: `[r] retry with fix` (accent), `[l] view full log` (muted), `[s] skip step` (muted)

**Right column**: two stacked Frames (260px wide)
- **Frame ` plan `**: todo list with glyphs `✓` done (success, strikethrough), `✗` fail (danger), `◯` todo (fgMuted), `●` wip (accent). Footer: `2 done · 1 failed · 2 queued` in fgDim.
- **Frame ` mcp `**: MCP server status rows with colored dots:
  - `● github` (success) · `14 tools`
  - `● linear` (success) · `8 tools`
  - `● postgres` (warn) · `reconnecting…`

Input prompt pre-filled with retry command: `retry with --coverage=off`

---

## Interactions & Behavior

### Animations
- **Cursor blink**: `opacity 1 → 0` at 50%, `1.1s steps(1) infinite`
- **Running spinner/pulse**: `opacity 1 → 0.35 → 1`, `1.4s ease-in-out infinite`
- **Streaming text fade**: `opacity 0 → 1`, `200ms ease-out` as each token arrives
- **Amber scanlines**: static repeating gradient overlay, no animation

### Keybinding contract
Every screen's bottom bar advertises the available keys for that state. Implement these as global listeners scoped to the active screen:

| Screen | Keys |
|---|---|
| Idle | `/` open palette, `⇥` file ref, `⌃R` run, `?` help |
| Thinking | `esc` interrupt, `⌃T` toggle thinking block, `⌃C` cancel |
| Tool calls | (same as idle; user can type while tools run) |
| Diff | `a` apply, `e` edit, `n` next hunk, `q` reject |
| Permission | `1` once, `2` session, `3` always, `n` deny |
| Error | `r` retry, `l` log, `s` skip |

### State transitions
- Idle → Thinking: user submits a prompt
- Thinking → Tool calls: model emits tool_use blocks
- Tool calls → Diff: model proposes edits; BLOCKS for user approval
- Tool calls → Permission: model requests risky shell/network action; BLOCKS
- Any → Error: tool call returns non-zero exit or throws
- Error → Tool calls: user presses `r`

### Streaming rendering
- Tokens append to the last assistant turn with fade-in
- Thinking block grows live while `◌` animates
- Tool cards insert at the bottom of the content area; status glyph animates until resolution

---

## State Management

Required state per session:
- `messages: Message[]` — turns (user/assistant/tool_result)
- `toolCalls: ToolCall[]` — each with `{ id, name, args, status: 'pending'|'running'|'ok'|'err', duration, output }`
- `pendingDiff: Diff | null` — present when Diff screen is active
- `pendingPermission: PermissionRequest | null` — present when Permission screen is active
- `plan: TodoItem[]` — optional; shown in Error screen sidebar
- `mcpServers: McpStatus[]` — `{ name, status, toolCount }`
- `usage: { tokens, cost, elapsedMs, ctxPct }` — drives bottom bar
- `theme: ThemeName` — persisted to user config
- `thinkingCollapsed: boolean` — per-turn UI flag

The screen to show is derived: pending permission > pending diff > any tool still pending/running > streaming > idle.

---

## Files in this bundle

| File | Purpose |
|---|---|
| `NEXUS TUI.html` | Orchestrator — canvas with all 6 states and theme switcher |
| `tui-theme.jsx` | Theme tokens, fonts, keyframes |
| `tui-primitives.jsx` | Frame, StatusBar, Badge, Prompt, ToolCard, Diff, UserTurn, AssistantTurn, Key, Divider |
| `tui-screens.jsx` | NexusShell, TopBar, BottomBar, and all 6 screen components |
| `design-canvas.jsx` | (support) pan/zoom canvas — not part of the product |
| `macos-window.jsx` | (support) terminal window chrome — not part of the product |

---

## Implementation notes by target framework

- **Ink (React + Node)**: most direct port. Replace `<div>` with `<Box>`, use `borderStyle="round"` / `"double"` on Frame. `useInput()` for keybinds. `ink-spinner` for pulsing dots.
- **Textual (Python)**: build each primitive as a `Widget` subclass. Use CSS file with the theme tokens mapped to `$primary`, `$accent`, etc. `RichLog` for streaming content.
- **Bubble Tea (Go)**: use `lipgloss` for styling, `bubbles/viewport` for scrollable content, `bubbles/spinner` for pulse. Theme = a struct of `lipgloss.Color` values.
- **Ratatui (Rust)**: `Block::bordered()` with `BorderType::Rounded` / `Double`. `Style` and `Color::Rgb` for theme. Layout with `Layout::horizontal`/`vertical`.

In all cases: the ASCII glyphs and theme hex values are stable — port them verbatim.
