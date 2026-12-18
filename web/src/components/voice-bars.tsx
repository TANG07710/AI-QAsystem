import { useEffect, useRef } from "react";
import { cn } from "../lib/cn";
import { inputLevel } from "../lib/live-mic";

/** 录音中的跳动音量条：静默时轻缓起伏，说话时随输入电平起伏。 */
export function VoiceBars({ count = 24, className }: { count?: number; className?: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const bars = Array.from(container.children) as HTMLElement[];
    const half = (bars.length - 1) / 2;
    let frame = 0;
    let smoothed = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const goal = inputLevel.value;
      const rate = 1 - Math.exp(-(goal > smoothed ? 16 : 8) * dt);
      smoothed += (goal - smoothed) * rate;
      const t = now / 1000;
      const energy = Math.min(1, smoothed * 1.6);
      for (let index = 0; index < bars.length; index += 1) {
        const center = 1 - Math.abs(index - half) / half;
        const taper = 0.35 + 0.65 * center;
        const phase = t * (3.4 + (index % 4) * 1.3) + index * 0.85;
        const idle = (0.2 + 0.22 * (0.5 + 0.5 * Math.sin(phase))) * taper;
        const speech =
          (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(phase * 1.7 + 1.3))) * taper * energy;
        const height = Math.min(1, Math.max(0.12, idle * (1 - energy * 0.55) + speech));
        const bar = bars[index];
        bar.style.transform = `scaleY(${height.toFixed(3)})`;
        bar.style.opacity = (0.32 + 0.58 * center * (0.65 + height * 0.5)).toFixed(2);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [count]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={cn(
        "flex h-6 shrink-0 items-center gap-[3px] [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]",
        className,
      )}
    >
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          className="h-5 w-[3px] shrink-0 origin-center rounded-full bg-slate-500"
          style={{ transform: "scaleY(0.2)", opacity: 0.4 }}
        />
      ))}
    </div>
  );
}
