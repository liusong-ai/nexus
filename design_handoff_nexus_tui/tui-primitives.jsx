// tui-primitives.jsx — ASCII boxes, status bars, prompt, cards

// ─── Frame: ASCII-boxed container ──────────────────────────────
// Draws a 1-char-wide box using box-drawing characters, with an
// optional title baked into the top border.
function TUIFrame({ title, children, theme, variant = 'single', accent, style = {}, bodyStyle = {}, titleRight }) {
  const chars = variant === 'double'
    ? { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' }
    : variant === 'heavy'
    ? { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' }
    : { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' };
  const borderColor = accent || theme.border;
  return (
    <div style={{ color: borderColor, fontFamily: TUI_FONT, lineHeight: 1.35, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, whiteSpace: 'nowrap', overflow: 'hidden' }}>
        <span>{chars.tl}{chars.h}{chars.h}</span>
        {title && <span style={{ padding: '0 6px', color: accent || theme.accent, fontWeight: 500 }}>{title}</span>}
        <span style={{ flex: 1, overflow: 'hidden' }}>
          {chars.h.repeat(400)}
        </span>
        {titleRight && <span style={{ padding: '0 6px', color: theme.fgMuted }}>{titleRight}</span>}
        <span>{chars.h}{chars.h}{chars.tr}</span>
      </div>
      <div style={{ display: 'flex' }}>
        <span style={{ color: borderColor }}>{chars.v}</span>
        <div style={{ flex: 1, padding: '6px 10px', color: theme.fg, ...bodyStyle }}>
          {children}
        </div>
        <span style={{ color: borderColor }}>{chars.v}</span>
      </div>
      <div style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>
        <span>{chars.bl}</span>
        <span>{chars.h.repeat(400)}</span>
        <span>{chars.br}</span>
      </div>
    </div>
  );
}

// ─── StatusBar: top/bottom bar with segments ───────────────────
function TUIStatusBar({ left = [], right = [], theme, position = 'top' }) {
  const border = position === 'top'
    ? { borderBottom: `1px solid ${theme.border}` }
    : { borderTop: `1px solid ${theme.border}` };
  return (
    <div style={{
      display: 'flex', alignItems: 'center',
      padding: '6px 14px', gap: 18,
      fontFamily: TUI_FONT, fontSize: 12,
      color: theme.fgMuted,
      background: theme.bgDim,
      ...border,
    }}>
      {left.map((seg, i) => <span key={`l${i}`} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', flexShrink: 0, ...(seg.style || {}) }}>{seg.content}</span>)}
      <div style={{ flex: 1 }} />
      {right.map((seg, i) => <span key={`r${i}`} style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', flexShrink: 0, ...(seg.style || {}) }}>{seg.content}</span>)}
    </div>
  );
}

// ─── Badge: inline colored tag ─────────────────────────────────
function TUIBadge({ children, color, theme, outline }) {
  const c = color || theme.accent;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '0 6px', fontSize: 11, fontFamily: TUI_FONT,
      color: c,
      background: outline ? 'transparent' : `${c}1f`,
      border: outline ? `1px solid ${c}` : `1px solid ${c}33`,
      letterSpacing: 0.5, textTransform: 'uppercase',
      fontWeight: 500,
    }}>{children}</span>
  );
}

// ─── Prompt: the input line ────────────────────────────────────
function TUIPrompt({ theme, value = '', placeholder, cursor = true, prefix = '❯' }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10,
      padding: '10px 14px',
      border: `1px solid ${theme.border}`,
      background: theme.bgElevated,
      fontFamily: TUI_FONT, fontSize: 13,
    }}>
      <span style={{ color: theme.accent, fontWeight: 600 }}>{prefix}</span>
      <span style={{ flex: 1, color: value ? theme.fg : theme.fgDim }}>
        {value || placeholder}
        {cursor && <span className="tui-cursor" style={{ color: theme.accent }} />}
      </span>
    </div>
  );
}

// ─── ToolCard: rendering of a tool/function call ───────────────
function TUIToolCard({ theme, icon = '◆', name, args, status, children, duration }) {
  const statusColor = {
    running: theme.accent,
    ok: theme.success,
    err: theme.danger,
    pending: theme.warn,
  }[status] || theme.fgMuted;
  const statusGlyph = {
    running: <span className="tui-pulse">●</span>,
    ok: '✓',
    err: '✗',
    pending: '◌',
  }[status] || '·';
  return (
    <div style={{
      fontFamily: TUI_FONT, fontSize: 13,
      borderLeft: `2px solid ${statusColor}`,
      paddingLeft: 12, marginBottom: 14,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: theme.fg }}>
        <span style={{ color: statusColor, width: 12, display: 'inline-block' }}>{statusGlyph}</span>
        <span style={{ color: theme.fgMuted }}>{icon}</span>
        <span style={{ fontWeight: 500 }}>{name}</span>
        {args && <span style={{ color: theme.fgMuted }}>({args})</span>}
        <div style={{ flex: 1 }} />
        {duration && <span style={{ color: theme.fgDim, fontSize: 11 }}>{duration}</span>}
      </div>
      {children && (
        <div style={{ marginTop: 6, color: theme.fgMuted, fontSize: 12, paddingLeft: 22 }}>
          {children}
        </div>
      )}
    </div>
  );
}

// ─── Line: generic output line w/ optional prefix color ────────
function TUILine({ theme, prefix, color, children, muted, indent = 0 }) {
  return (
    <div style={{
      display: 'flex', gap: 8, fontFamily: TUI_FONT, fontSize: 13,
      color: muted ? theme.fgMuted : theme.fg, lineHeight: 1.5,
      paddingLeft: indent * 14,
    }}>
      {prefix && <span style={{ color: color || theme.fgMuted, flexShrink: 0 }}>{prefix}</span>}
      <span style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{children}</span>
    </div>
  );
}

// ─── Divider: horizontal rule with optional label ──────────────
function TUIDivider({ theme, label, char = '─' }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8,
      fontFamily: TUI_FONT, fontSize: 12,
      color: theme.fgDim, padding: '10px 0',
    }}>
      <span style={{ flex: label ? 0 : 1 }}>{char.repeat(label ? 3 : 120)}</span>
      {label && <>
        <span style={{ color: theme.fgMuted, textTransform: 'uppercase', letterSpacing: 1, fontSize: 10 }}>{label}</span>
        <span style={{ flex: 1 }}>{char.repeat(400)}</span>
      </>}
    </div>
  );
}

// ─── DiffBlock: unified diff viewer ────────────────────────────
function TUIDiff({ theme, lines }) {
  return (
    <div style={{
      fontFamily: TUI_FONT, fontSize: 12, lineHeight: 1.5,
      border: `1px solid ${theme.borderDim}`,
      background: theme.bgDim,
    }}>
      {lines.map((l, i) => {
        const isAdd = l.t === '+';
        const isDel = l.t === '-';
        const isCtx = l.t === ' ' || !l.t;
        const isHdr = l.t === '@';
        const bg = isAdd ? theme.additionBg : isDel ? theme.deletionBg : 'transparent';
        const fg = isHdr ? theme.accent : isAdd ? theme.addition : isDel ? theme.deletion : theme.fg;
        const sign = isHdr ? '@@' : l.t || ' ';
        return (
          <div key={i} style={{ display: 'flex', background: bg }}>
            <span style={{ width: 42, textAlign: 'right', padding: '0 8px', color: theme.fgDim, userSelect: 'none', flexShrink: 0 }}>{l.n || ''}</span>
            <span style={{ width: 18, color: fg, flexShrink: 0 }}>{sign}</span>
            <span style={{ flex: 1, color: fg, paddingRight: 12, whiteSpace: 'pre' }}>{l.s}</span>
          </div>
        );
      })}
    </div>
  );
}

// ─── UserBubble / AssistantBubble: conversation turns ──────────
function TUIUserTurn({ theme, children }) {
  return (
    <div style={{
      display: 'flex', gap: 10,
      fontFamily: TUI_FONT, fontSize: 13,
      padding: '8px 12px',
      background: theme.userBubble,
      borderLeft: `2px solid ${theme.accentDim}`,
      color: theme.fg, marginBottom: 14,
    }}>
      <span style={{ color: theme.accent, fontWeight: 600, flexShrink: 0 }}>you ›</span>
      <span style={{ flex: 1 }}>{children}</span>
    </div>
  );
}

function TUIAssistantTurn({ theme, children, glyph = '◇' }) {
  return (
    <div style={{
      display: 'flex', gap: 10,
      fontFamily: TUI_FONT, fontSize: 13,
      padding: '4px 12px 10px 0',
      color: theme.fg, marginBottom: 8,
    }}>
      <span style={{ color: theme.accent, flexShrink: 0, width: 18 }}>{glyph}</span>
      <span style={{ flex: 1 }}>{children}</span>
    </div>
  );
}

// ─── Key hint: [a] action ───────────────────────────────────
function TUIKey({ theme, k, label }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: TUI_FONT, fontSize: 11 }}>
      <span style={{ color: theme.accent, padding: '1px 5px', border: `1px solid ${theme.border}`, background: theme.bgElevated }}>{k}</span>
      <span style={{ color: theme.fgMuted }}>{label}</span>
    </span>
  );
}

Object.assign(window, {
  TUIFrame, TUIStatusBar, TUIBadge, TUIPrompt, TUIToolCard,
  TUILine, TUIDivider, TUIDiff, TUIUserTurn, TUIAssistantTurn, TUIKey,
});
