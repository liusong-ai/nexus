// tui-screens.jsx — the six NEXUS TUI state variations

// ─── Shared shell: top bar + content + input + bottom bar ──────
function NexusShell({ theme, top, children, input, bottom, width = 820, height = 560 }) {
  return (
    <div style={{
      width, height, display: 'flex', flexDirection: 'column',
      background: theme.bg, color: theme.fg,
      fontFamily: TUI_FONT, fontSize: 13,
      position: 'relative', overflow: 'hidden',
    }}>
      {top}
      <div style={{ flex: 1, overflow: 'hidden', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {children}
      </div>
      {input}
      {bottom}
      {theme.scanline && <div className="tui-scanline" />}
    </div>
  );
}

function TopBar({ theme, session = 'sess_7f3a' }) {
  return (
    <TUIStatusBar theme={theme} position="top"
      left={[
        { content: <><span style={{ color: theme.accent, fontWeight: 600, letterSpacing: 1 }}>NEXUS</span><span style={{ color: theme.fgDim }}>v0.4.1</span></> },
        { content: <><span style={{ color: theme.fgDim }}>~/repo/payments-api</span></> },
        { content: <><span style={{ color: theme.fgDim }}>⎇</span><span>main</span></> },
      ]}
      right={[
        { content: <><span style={{ color: theme.fgDim }}>model</span><span style={{ color: theme.accent }}>sonnet-4.5</span></> },
        { content: <><span style={{ color: theme.fgDim }}>{session}</span></> },
      ]}
    />
  );
}

function BottomBar({ theme, ctx = 34, cost = '$0.42', time = '12m', keys }) {
  const pct = ctx;
  const barW = 14;
  const filled = Math.round((pct / 100) * barW);
  return (
    <TUIStatusBar theme={theme} position="bottom"
      left={keys || [
        { content: <TUIKey theme={theme} k="/" label="cmds" /> },
        { content: <TUIKey theme={theme} k="⇥" label="files" /> },
        { content: <TUIKey theme={theme} k="⌃R" label="run" /> },
        { content: <TUIKey theme={theme} k="?" label="help" /> },
      ]}
      right={[
        { content: <>
          <span style={{ color: theme.fgDim }}>ctx</span>
          <span style={{ fontFamily: TUI_FONT, color: theme.accent }}>
            {'█'.repeat(filled)}<span style={{ color: theme.borderDim }}>{'░'.repeat(barW - filled)}</span>
          </span>
          <span>{pct}%</span>
        </> },
        { content: <><span style={{ color: theme.fgDim }}>$</span>{cost}</> },
        { content: <><span style={{ color: theme.fgDim }}>◷</span>{time}</> },
      ]}
    />
  );
}

// ─────────────────────────────────────────────────────────────
// 1 · IDLE / WELCOME — boot banner + slash command palette
// ─────────────────────────────────────────────────────────────
function ScreenIdle({ theme }) {
  const commands = [
    { k: '/help', d: 'show available commands' },
    { k: '/model', d: 'switch reasoning model' },
    { k: '/plan', d: 'generate a todo list from a goal' },
    { k: '/run', d: 'execute a shell command' },
    { k: '/diff', d: 'review pending file changes' },
    { k: '/mcp', d: 'manage MCP server connections' },
    { k: '/cost', d: 'show session usage + spend' },
    { k: '/clear', d: 'clear conversation history' },
  ];
  const banner = [
    '  ███▄    █ ▓█████ ▒██   ██▒ █    ██   ██████ ',
    '  ██ ▀█   █ ▓█   ▀ ▒▒ █ █ ▒░ ██  ▓██▒▒██    ▒ ',
    ' ▓██  ▀█ ██▒▒███   ░░  █   ░▓██  ▒██░░ ▓██▄   ',
    ' ▓██▒  ▐▌██▒▒▓█  ▄  ░ █ █ ▒ ▓▓█  ░██░  ▒   ██▒',
    ' ▒██░   ▓██░░▒████▒▒██▒ ▒██▒▒▒█████▓ ▒██████▒▒',
  ];
  return (
    <NexusShell theme={theme}
      top={<TopBar theme={theme} />}
      input={<div style={{ padding: '0 16px 12px' }}><TUIPrompt theme={theme} placeholder="ask, plan, or type /" cursor /></div>}
      bottom={<BottomBar theme={theme} ctx={0} cost="$0.00" time="0s" />}>
      <pre style={{
        fontFamily: TUI_FONT, color: theme.accent, fontSize: 10,
        lineHeight: 1.1, margin: 0,
        textShadow: theme.name === 'amber' ? '0 0 6px rgba(255,181,74,.35)' : 'none',
      }}>{banner.join('\n')}</pre>
      <div style={{ color: theme.fgMuted, fontSize: 12, marginTop: 4, marginBottom: 10 }}>
        ready · connected to <span style={{ color: theme.success }}>●</span> anthropic · <span style={{ color: theme.fgDim }}>3 mcp servers attached</span>
      </div>

      <TUIDivider theme={theme} label="quick start" />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 24px', marginBottom: 10 }}>
        {commands.map((c) => (
          <div key={c.k} style={{ display: 'flex', gap: 10, fontSize: 12, padding: '2px 0' }}>
            <span style={{ color: theme.accent, width: 68, flexShrink: 0 }}>{c.k}</span>
            <span style={{ color: theme.fgMuted }}>{c.d}</span>
          </div>
        ))}
      </div>

      <div style={{ color: theme.fgDim, fontSize: 11, marginTop: 'auto' }}>
        tip — press <span style={{ color: theme.accent }}>⇥</span> to reference a file · <span style={{ color: theme.accent }}>@</span> to mention a symbol
      </div>
    </NexusShell>
  );
}

// ─────────────────────────────────────────────────────────────
// 2 · THINKING STREAM — collapsible reasoning
// ─────────────────────────────────────────────────────────────
function ScreenThinking({ theme }) {
  return (
    <NexusShell theme={theme}
      top={<TopBar theme={theme} />}
      input={<div style={{ padding: '0 16px 12px' }}><TUIPrompt theme={theme} value="" placeholder="esc to interrupt" cursor={false} prefix="◌" /></div>}
      bottom={<BottomBar theme={theme} ctx={42} cost="$0.18" time="3m 12s"
        keys={[
          { content: <TUIKey theme={theme} k="esc" label="interrupt" /> },
          { content: <TUIKey theme={theme} k="⌃T" label="toggle thinking" /> },
          { content: <TUIKey theme={theme} k="⌃C" label="cancel" /> },
        ]} />}>
      <TUIUserTurn theme={theme}>refactor the payment retry logic in <span style={{ color: theme.accent }}>src/billing/retry.ts</span> to use exponential backoff with jitter</TUIUserTurn>

      <div style={{
        borderLeft: `2px solid ${theme.borderDim}`, paddingLeft: 14, marginBottom: 12,
        color: theme.fgMuted, fontSize: 12, fontStyle: 'italic',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: theme.fgDim, marginBottom: 6, fontStyle: 'normal' }}>
          <span>▾</span>
          <span style={{ textTransform: 'uppercase', letterSpacing: 1, fontSize: 10 }}>thinking</span>
          <span style={{ color: theme.fgDim, fontSize: 10 }}>— 847 tokens · 4.2s</span>
        </div>
        <div style={{ lineHeight: 1.6 }}>
          The user wants exponential backoff with jitter. I should first read the current retry implementation
          to understand the existing interface and call sites. Full jitter (random between 0 and computed delay)
          is generally preferable to equal jitter for thundering-herd avoidance. I'll need to check if there's
          an existing config type for retry parameters, and preserve the current maxAttempts default...
        </div>
      </div>

      <TUIAssistantTurn theme={theme}>
        Let me start by reading the current implementation and its call sites.
      </TUIAssistantTurn>

      <TUIToolCard theme={theme} icon="⎗" name="read_file" args="src/billing/retry.ts" status="ok" duration="42ms">
        <span style={{ color: theme.fgDim }}>94 lines · last modified 3d ago</span>
      </TUIToolCard>

      <TUIToolCard theme={theme} icon="⌕" name="grep" args="'retry(' src/" status="ok" duration="118ms">
        <span style={{ color: theme.fgDim }}>11 matches across 6 files</span>
      </TUIToolCard>

      <TUIToolCard theme={theme} icon="◇" name="reasoning" args="planning change" status="running">
        <span className="tui-pulse">drafting patch — preserving ABI, adding jitter config…</span>
      </TUIToolCard>
    </NexusShell>
  );
}

// ─────────────────────────────────────────────────────────────
// 3 · TOOL-CALL CARDS — stacked function invocations
// ─────────────────────────────────────────────────────────────
function ScreenToolCalls({ theme }) {
  return (
    <NexusShell theme={theme}
      top={<TopBar theme={theme} />}
      input={<div style={{ padding: '0 16px 12px' }}><TUIPrompt theme={theme} value="" placeholder="ask a follow-up…" cursor /></div>}
      bottom={<BottomBar theme={theme} ctx={58} cost="$0.34" time="6m 04s" />}>
      <TUIUserTurn theme={theme}>find all TODO markers older than 30 days and summarize them by owner</TUIUserTurn>

      <TUIAssistantTurn theme={theme}>
        I'll scan the repo, cross-reference git blame, and group by author.
      </TUIAssistantTurn>

      <TUIToolCard theme={theme} icon="⌕" name="shell" args="rg -n 'TODO|FIXME' --json" status="ok" duration="0.8s">
        <div style={{ color: theme.fg, fontSize: 11, fontFamily: TUI_FONT }}>
          <span style={{ color: theme.success }}>✓</span> matched <b>147</b> occurrences in <b>52</b> files
        </div>
      </TUIToolCard>

      <TUIToolCard theme={theme} icon="⎇" name="git_blame" args="147 lines" status="ok" duration="2.1s">
        <div style={{ color: theme.fgMuted, fontSize: 11 }}>
          resolved authors across 52 files · <span style={{ color: theme.warn }}>89</span> older than 30d
        </div>
      </TUIToolCard>

      <TUIToolCard theme={theme} icon="◆" name="mcp::linear" args="search_issues" status="running">
        <span className="tui-pulse">cross-referencing open tickets…</span>
      </TUIToolCard>

      <TUIToolCard theme={theme} icon="◯" name="summarize" args="group_by: author" status="pending">
        <span style={{ color: theme.fgDim }}>queued</span>
      </TUIToolCard>

      <TUIDivider theme={theme} />

      <div style={{ color: theme.fgMuted, fontSize: 11, display: 'flex', gap: 18 }}>
        <span>calls <b style={{ color: theme.fg }}>4</b></span>
        <span>ok <b style={{ color: theme.success }}>2</b></span>
        <span>running <b style={{ color: theme.accent }}>1</b></span>
        <span>queued <b style={{ color: theme.warn }}>1</b></span>
        <span>tokens <b style={{ color: theme.fg }}>12.4k</b></span>
      </div>
    </NexusShell>
  );
}

// ─────────────────────────────────────────────────────────────
// 4 · DIFF VIEW — unified patch + apply prompt
// ─────────────────────────────────────────────────────────────
function ScreenDiff({ theme }) {
  const diffLines = [
    { n: '', t: '@', s: 'src/billing/retry.ts  @@ -12,18 +12,24 @@' },
    { n: 12, t: ' ', s: 'export interface RetryOpts {' },
    { n: 13, t: ' ', s: '  maxAttempts: number;' },
    { n: 14, t: '-', s: '  delayMs: number;' },
    { n: 14, t: '+', s: '  baseMs: number;' },
    { n: 15, t: '+', s: '  capMs?: number;' },
    { n: 16, t: '+', s: '  jitter?: "none" | "full" | "equal";' },
    { n: 17, t: ' ', s: '}' },
    { n: 18, t: ' ', s: '' },
    { n: 19, t: ' ', s: 'export async function retry<T>(' },
    { n: 20, t: ' ', s: '  fn: () => Promise<T>,' },
    { n: 21, t: '-', s: '  { maxAttempts, delayMs }: RetryOpts,' },
    { n: 22, t: '+', s: '  { maxAttempts, baseMs, capMs = 30_000, jitter = "full" }: RetryOpts,' },
    { n: 23, t: ' ', s: '): Promise<T> {' },
    { n: 24, t: '-', s: '  for (let i = 0; i < maxAttempts; i++) {' },
    { n: 25, t: '-', s: '    try { return await fn(); }' },
    { n: 26, t: '-', s: '    catch (e) { await sleep(delayMs); }' },
    { n: 27, t: '+', s: '  for (let i = 0; i < maxAttempts; i++) {' },
    { n: 28, t: '+', s: '    try { return await fn(); } catch (e) {' },
    { n: 29, t: '+', s: '      const expo = Math.min(capMs, baseMs * 2 ** i);' },
    { n: 30, t: '+', s: '      await sleep(jitterDelay(expo, jitter));' },
    { n: 31, t: '+', s: '    }' },
    { n: 32, t: ' ', s: '  }' },
  ];
  return (
    <NexusShell theme={theme}
      top={<TopBar theme={theme} />}
      input={null}
      bottom={<BottomBar theme={theme} ctx={61} cost="$0.38" time="7m 20s"
        keys={[
          { content: <TUIKey theme={theme} k="a" label="apply" /> },
          { content: <TUIKey theme={theme} k="e" label="edit" /> },
          { content: <TUIKey theme={theme} k="n" label="next hunk" /> },
          { content: <TUIKey theme={theme} k="q" label="reject" /> },
        ]} />}>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <TUIBadge theme={theme} color={theme.warn}>pending</TUIBadge>
        <span style={{ color: theme.fg, fontSize: 13 }}>proposed change · <span style={{ color: theme.accent }}>1 file</span> · <span style={{ color: theme.addition }}>+9</span> <span style={{ color: theme.deletion }}>−4</span></span>
        <div style={{ flex: 1 }} />
        <span style={{ color: theme.fgDim, fontSize: 11 }}>hunk 1 of 2</span>
      </div>

      <div style={{ flex: 1, overflow: 'hidden' }}>
        <TUIDiff theme={theme} lines={diffLines} />
      </div>

      <div style={{
        display: 'flex', alignItems: 'center', gap: 14,
        padding: '10px 14px', marginTop: 10,
        background: theme.bgElevated, border: `1px solid ${theme.border}`,
      }}>
        <span className="tui-pulse" style={{ color: theme.warn }}>◆</span>
        <span style={{ color: theme.fg }}>apply this patch to <span style={{ color: theme.accent }}>src/billing/retry.ts</span>?</span>
        <div style={{ flex: 1 }} />
        <span style={{ display: 'flex', gap: 10 }}>
          <span style={{ color: theme.success, fontSize: 12 }}>[a] yes</span>
          <span style={{ color: theme.fgMuted, fontSize: 12 }}>[e] edit first</span>
          <span style={{ color: theme.danger, fontSize: 12 }}>[q] reject</span>
        </span>
      </div>
    </NexusShell>
  );
}

// ─────────────────────────────────────────────────────────────
// 5 · PERMISSIONS PROMPT — approval gate
// ─────────────────────────────────────────────────────────────
function ScreenPermission({ theme }) {
  return (
    <NexusShell theme={theme}
      top={<TopBar theme={theme} />}
      input={null}
      bottom={<BottomBar theme={theme} ctx={47} cost="$0.26" time="4m 50s"
        keys={[
          { content: <TUIKey theme={theme} k="1" label="once" /> },
          { content: <TUIKey theme={theme} k="2" label="session" /> },
          { content: <TUIKey theme={theme} k="3" label="always" /> },
          { content: <TUIKey theme={theme} k="n" label="deny" /> },
        ]} />}>

      <TUIUserTurn theme={theme}>deploy the staging build and tail the logs for 30s</TUIUserTurn>

      <TUIAssistantTurn theme={theme}>
        I need elevated permission to run the deploy script.
      </TUIAssistantTurn>

      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <TUIFrame theme={theme} variant="double" accent={theme.warn}
          title=" PERMISSION REQUIRED "
          titleRight={`risk: elevated`}
          style={{ width: 560 }}>
          <div style={{ padding: '6px 0' }}>
            <div style={{ display: 'flex', gap: 14, marginBottom: 10 }}>
              <span style={{ color: theme.warn, fontSize: 22, lineHeight: 1 }}>▲</span>
              <div>
                <div style={{ color: theme.fg, fontSize: 13, marginBottom: 4 }}>
                  NEXUS wants to execute a shell command that modifies remote state.
                </div>
                <div style={{ color: theme.fgMuted, fontSize: 12 }}>
                  tool · <span style={{ color: theme.accent }}>shell.exec</span> ·
                  working dir <span style={{ color: theme.accent }}>~/repo/payments-api</span>
                </div>
              </div>
            </div>

            <div style={{
              background: theme.bgDim, border: `1px solid ${theme.borderDim}`,
              padding: '8px 12px', fontFamily: TUI_FONT, fontSize: 12,
              color: theme.fg, marginBottom: 12,
            }}>
              <span style={{ color: theme.accent }}>$ </span>
              bin/deploy --env=staging --tail=30s
            </div>

            <div style={{ fontSize: 11, color: theme.fgMuted, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' }}>
              <span style={{ color: theme.fgDim }}>touches</span><span>remote infrastructure · 2 services</span>
              <span style={{ color: theme.fgDim }}>network</span><span>outbound to <span style={{ color: theme.accent }}>deploy.staging.internal</span></span>
              <span style={{ color: theme.fgDim }}>reversible</span><span style={{ color: theme.warn }}>no — creates immutable release tag</span>
            </div>

            <div style={{
              marginTop: 14, paddingTop: 10,
              borderTop: `1px dashed ${theme.borderDim}`,
              display: 'flex', gap: 10, flexWrap: 'wrap',
            }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', border: `1px solid ${theme.success}`, color: theme.success, fontSize: 12 }}>[1] allow once</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', border: `1px solid ${theme.accent}`, color: theme.accent, fontSize: 12 }}>[2] allow this session</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', border: `1px solid ${theme.border}`, color: theme.fgMuted, fontSize: 12 }}>[3] always allow</span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px', border: `1px solid ${theme.danger}`, color: theme.danger, fontSize: 12 }}>[n] deny</span>
            </div>
          </div>
        </TUIFrame>
      </div>
    </NexusShell>
  );
}

// ─────────────────────────────────────────────────────────────
// 6 · ERROR + TODO RECOVERY — failed tool, task tracker, mcp
// ─────────────────────────────────────────────────────────────
function ScreenError({ theme }) {
  const todos = [
    { s: 'done', t: 'read retry.ts and its call sites' },
    { s: 'done', t: 'draft exponential-backoff patch' },
    { s: 'fail', t: 'run unit tests against new retry logic' },
    { s: 'todo', t: 'update call sites in billing/webhook.ts' },
    { s: 'todo', t: 'regenerate API docs' },
  ];
  const glyph = { done: '✓', fail: '✗', todo: '◯', wip: '●' };
  const col = { done: theme.success, fail: theme.danger, todo: theme.fgMuted, wip: theme.accent };

  return (
    <NexusShell theme={theme}
      top={<TopBar theme={theme} />}
      input={<div style={{ padding: '0 16px 12px' }}><TUIPrompt theme={theme} value="retry with --coverage=off" placeholder="" cursor prefix="❯" /></div>}
      bottom={<BottomBar theme={theme} ctx={72} cost="$0.51" time="9m 38s" />}>

      <div style={{ display: 'flex', gap: 14, flex: 1, minHeight: 0 }}>
        <div style={{ flex: 1.4, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
          <TUIToolCard theme={theme} icon="◆" name="shell.exec" args="pnpm test billing" status="err" duration="12.3s">
            <div style={{
              background: theme.deletionBg, border: `1px solid ${theme.deletion}55`,
              padding: '8px 10px', fontFamily: TUI_FONT, fontSize: 11,
              color: theme.fg, marginTop: 6, whiteSpace: 'pre-wrap',
            }}>
              <div style={{ color: theme.danger, marginBottom: 4 }}>FAIL  billing/retry.test.ts</div>
              <div style={{ color: theme.fgMuted }}>● retry › applies jitter to delay</div>
              <div style={{ color: theme.fg }}>   expected: between 500 and 1000ms</div>
              <div style={{ color: theme.danger }}>   received: 4284ms</div>
              <div style={{ color: theme.fgDim, marginTop: 4 }}>   at Object.&lt;anonymous&gt; (retry.test.ts:42:18)</div>
            </div>
          </TUIToolCard>

          <TUIAssistantTurn theme={theme} glyph="▲">
            <span style={{ color: theme.danger }}>Tool call failed.</span> The jitter upper bound is off — my
            <code style={{ color: theme.accent }}> Math.min(capMs, baseMs * 2 ** i)</code> should be passed to full-jitter as a <i>max</i>, not a fixed value. Retrying with a corrected bound.
          </TUIAssistantTurn>

          <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>
            <span style={{ padding: '4px 10px', border: `1px solid ${theme.accent}`, color: theme.accent, fontSize: 11 }}>[r] retry with fix</span>
            <span style={{ padding: '4px 10px', border: `1px solid ${theme.border}`, color: theme.fgMuted, fontSize: 11 }}>[l] view full log</span>
            <span style={{ padding: '4px 10px', border: `1px solid ${theme.border}`, color: theme.fgMuted, fontSize: 11 }}>[s] skip step</span>
          </div>
        </div>

        <div style={{ width: 260, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <TUIFrame theme={theme} title=" plan " bodyStyle={{ fontSize: 12 }}>
            {todos.map((t, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, color: t.s === 'todo' ? theme.fgMuted : theme.fg, padding: '2px 0' }}>
                <span style={{ color: col[t.s], width: 12 }}>{glyph[t.s]}</span>
                <span style={{ textDecoration: t.s === 'done' ? 'line-through' : 'none', opacity: t.s === 'done' ? .7 : 1 }}>{t.t}</span>
              </div>
            ))}
            <div style={{ color: theme.fgDim, fontSize: 10, marginTop: 8, paddingTop: 6, borderTop: `1px solid ${theme.borderDim}` }}>
              2 done · 1 failed · 2 queued
            </div>
          </TUIFrame>

          <TUIFrame theme={theme} title=" mcp " bodyStyle={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
              <span><span style={{ color: theme.success }}>●</span> github</span>
              <span style={{ color: theme.fgDim }}>14 tools</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
              <span><span style={{ color: theme.success }}>●</span> linear</span>
              <span style={{ color: theme.fgDim }}>8 tools</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
              <span><span style={{ color: theme.warn }}>●</span> postgres</span>
              <span style={{ color: theme.fgDim }}>reconnecting…</span>
            </div>
          </TUIFrame>
        </div>
      </div>
    </NexusShell>
  );
}

Object.assign(window, {
  ScreenIdle, ScreenThinking, ScreenToolCalls, ScreenDiff, ScreenPermission, ScreenError,
});
