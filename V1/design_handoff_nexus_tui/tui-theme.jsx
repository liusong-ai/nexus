// tui-theme.jsx — theme tokens for NEXUS TUI
// Four themes: midnight (default), paper (light), amber (CRT), solarized (warm)

const TUI_THEMES = {
  midnight: {
    name: 'midnight',
    bg: '#0d0f12',
    bgElevated: '#14171c',
    bgDim: '#0a0c0e',
    fg: '#d8dadc',
    fgMuted: '#7a7f86',
    fgDim: '#4a4f56',
    border: '#242830',
    borderDim: '#1a1d22',
    accent: '#7ec8e3',          // cool blue-cyan
    accentDim: '#3d6a7a',
    success: '#8fc98f',
    warn: '#e8c07d',
    danger: '#e07a7a',
    addition: '#4a6f3f',
    additionBg: 'rgba(74,111,63,0.18)',
    deletion: '#6f3f3f',
    deletionBg: 'rgba(111,63,63,0.18)',
    userBubble: '#1c2026',
    scanline: false,
  },
  paper: {
    name: 'paper',
    bg: '#f4f1ea',
    bgElevated: '#ebe7dd',
    bgDim: '#e8e3d6',
    fg: '#1a1815',
    fgMuted: '#6a6660',
    fgDim: '#a39f97',
    border: '#c8c1b2',
    borderDim: '#d8d2c4',
    accent: '#9a3f24',          // burnt sienna
    accentDim: '#c08a70',
    success: '#4a6b3a',
    warn: '#8a6818',
    danger: '#9a2f2a',
    addition: '#4a6b3a',
    additionBg: 'rgba(74,107,58,0.12)',
    deletion: '#9a2f2a',
    deletionBg: 'rgba(154,47,42,0.10)',
    userBubble: '#e3ddce',
    scanline: false,
  },
  amber: {
    name: 'amber',
    bg: '#120a04',
    bgElevated: '#1a0f06',
    bgDim: '#0a0502',
    fg: '#ffb54a',
    fgMuted: '#b07c2a',
    fgDim: '#6a4a1a',
    border: '#5a3f15',
    borderDim: '#3a2a0d',
    accent: '#ffe08a',
    accentDim: '#b88d3a',
    success: '#c8d460',
    warn: '#ffd060',
    danger: '#ff7a3a',
    addition: '#a89432',
    additionBg: 'rgba(168,148,50,0.18)',
    deletion: '#b85528',
    deletionBg: 'rgba(184,85,40,0.18)',
    userBubble: '#2a1a0a',
    scanline: true,
  },
  solarized: {
    name: 'solarized',
    bg: '#002b36',
    bgElevated: '#073642',
    bgDim: '#001f27',
    fg: '#93a1a1',
    fgMuted: '#657b83',
    fgDim: '#586e75',
    border: '#0e4653',
    borderDim: '#08323c',
    accent: '#b58900',          // yellow
    accentDim: '#7a5c0a',
    success: '#859900',
    warn: '#cb4b16',
    danger: '#dc322f',
    addition: '#859900',
    additionBg: 'rgba(133,153,0,0.14)',
    deletion: '#dc322f',
    deletionBg: 'rgba(220,50,47,0.14)',
    userBubble: '#073642',
    scanline: false,
  },
};

const TUI_FONT = '"JetBrains Mono", "IBM Plex Mono", "Menlo", "Consolas", ui-monospace, monospace';
const TUI_FONT_DISPLAY = '"JetBrains Mono", "IBM Plex Mono", "Menlo", ui-monospace, monospace';

// inject fonts + keyframes once
if (typeof document !== 'undefined' && !document.getElementById('tui-fonts')) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;500;600;700&family=IBM+Plex+Mono:wght@300;400;500;600&display=swap';
  document.head.appendChild(link);

  const s = document.createElement('style');
  s.id = 'tui-fonts';
  s.textContent = `
    @keyframes tui-blink { 0%,49%{opacity:1} 50%,100%{opacity:0} }
    @keyframes tui-spin { to { transform: rotate(360deg); } }
    @keyframes tui-thinking {
      0%,20% { content: '⠋'; } 10% { content: '⠙'; } 20% { content: '⠹'; }
      30% { content: '⠸'; } 40% { content: '⠼'; } 50% { content: '⠴'; }
      60% { content: '⠦'; } 70% { content: '⠧'; } 80% { content: '⠇'; }
      90%,100% { content: '⠏'; }
    }
    @keyframes tui-pulse { 0%,100% { opacity: 1 } 50% { opacity: .35 } }
    @keyframes tui-stream { from { opacity: 0 } to { opacity: 1 } }
    .tui-cursor::after { content: '▋'; animation: tui-blink 1.1s steps(1) infinite; margin-left: 1px; }
    .tui-spin { display:inline-block; animation: tui-spin 1s linear infinite; }
    .tui-pulse { animation: tui-pulse 1.4s ease-in-out infinite; }
    .tui-scanline {
      position: absolute; inset: 0; pointer-events: none;
      background: repeating-linear-gradient(180deg, rgba(0,0,0,0) 0, rgba(0,0,0,0) 2px, rgba(0,0,0,.22) 3px, rgba(0,0,0,0) 4px);
      mix-blend-mode: multiply; z-index: 10;
    }
    .tui-glow-amber { text-shadow: 0 0 6px rgba(255,181,74,.35); }
  `;
  document.head.appendChild(s);
}

Object.assign(window, { TUI_THEMES, TUI_FONT, TUI_FONT_DISPLAY });
