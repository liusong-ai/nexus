import { useEffect, useState } from "react";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

export function useSpinner(active: boolean, fps = 12): string {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % SPINNER_FRAMES.length), 1000 / fps);
    return () => clearInterval(id);
  }, [active, fps]);
  return SPINNER_FRAMES[frame]!;
}

export function useBlink(active: boolean, ms = 530): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (!active) { setVisible(true); return; }
    const id = setInterval(() => setVisible((v) => !v), ms);
    return () => clearInterval(id);
  }, [active, ms]);
  return visible;
}

export function useElapsed(active: boolean): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    if (!active) { setMs(0); return; }
    const start = Date.now();
    const id = setInterval(() => setMs(Date.now() - start), 100);
    return () => clearInterval(id);
  }, [active]);
  return ms;
}
