import { useEffect, useRef } from "react";
import { cn } from "../lib/cn";
import { levelBus } from "../lib/speech";

interface OrbAvatarProps {
  speaking: boolean;
  className?: string;
  reflection?: boolean;
}

/** 液态星云光球：无硬边界，青→蓝→紫→粉的发光流体缓慢变形，说话时加速扩散光波。 */
export function OrbAvatar({ speaking, className, reflection = false }: OrbAvatarProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const blobRef = useRef<HTMLDivElement | null>(null);
  const coreRef = useRef<HTMLDivElement | null>(null);
  const wavesRef = useRef<HTMLDivElement | null>(null);
  const speakingRef = useRef(speaking);
  const target = useRef(0);
  const smoothed = useRef(0);
  speakingRef.current = speaking;

  useEffect(
    () =>
      levelBus.subscribe((value) => {
        target.current = value;
      }),
    [],
  );

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const goal = target.current;
      const current = smoothed.current;
      const next = current + (goal - current) * (goal > current ? 0.32 : 0.1);
      smoothed.current = next < 0.003 && goal === 0 ? 0 : next;
      const level = smoothed.current;
      if (wrapRef.current) wrapRef.current.style.transform = `scale(${1 + level * 0.16})`;
      if (haloRef.current) {
        haloRef.current.style.opacity = String(0.55 + Math.min(0.4, level * 0.8));
        haloRef.current.style.transform = `scale(${1 + level * 0.22})`;
      }
      if (blobRef.current) {
        blobRef.current.style.filter = `blur(3px) saturate(${(1.1 + level * 0.3).toFixed(2)})`;
      }
      if (coreRef.current) {
        coreRef.current.style.opacity = String(0.7 + Math.min(0.3, level * 0.55));
      }
      if (wavesRef.current) {
        wavesRef.current.style.opacity = String(
          speakingRef.current ? Math.min(0.9, 0.18 + level * 1.1) : 0,
        );
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className={cn("relative aspect-square select-none", className)}>
      <div
        ref={haloRef}
        aria-hidden
        className="absolute -inset-[22%] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle at 50% 48%, rgba(98,190,255,0.62) 0%, rgba(150,120,255,0.5) 40%, rgba(255,126,214,0.34) 64%, rgba(255,126,214,0) 80%)",
          opacity: 0.55,
          willChange: "opacity, transform",
        }}
      />

      <div
        ref={wavesRef}
        aria-hidden
        className="pointer-events-none absolute -inset-[8%] rounded-full"
        style={{ opacity: speaking ? 0.55 : 0 }}
      >
        <span className="orb-wave" style={{ animationDelay: "0s" }} />
        <span className="orb-wave" style={{ animationDelay: "0.9s" }} />
        <span className="orb-wave" style={{ animationDelay: "1.8s" }} />
      </div>

      <div
        ref={wrapRef}
        className={cn(
          "absolute inset-0",
          speaking ? "animate-[orb-pulse_2.4s_ease-in-out_infinite]" : "animate-[orb-breathe_6s_ease-in-out_infinite]",
        )}
        style={{ willChange: "transform" }}
      >
        <div
          ref={blobRef}
          aria-hidden
          className="absolute inset-[3%] animate-[liquid-blob_9s_ease-in-out_infinite_alternate]"
          style={{
            animationDuration: speaking ? "3.6s" : "9s",
            borderRadius: "44% 56% 62% 38% / 48% 42% 58% 52%",
            background: "linear-gradient(140deg, #63e2ff 0%, #6c8cff 28%, #a468ff 54%, #ff7bd4 78%, #ffb2e8 100%)",
            boxShadow:
              "inset 0 0 36px rgba(255,255,255,0.55), 0 0 44px rgba(140,150,255,0.45)",
            filter: "blur(3px) saturate(1.1)",
            willChange: "border-radius, transform, filter",
          }}
        />

        <div
          aria-hidden
          className="absolute bottom-[12%] left-[6%] h-[38%] w-[38%] animate-[orb-blob-a_9s_ease-in-out_infinite] rounded-full"
          style={{
            animationDuration: speaking ? "4.5s" : "9s",
            background: "radial-gradient(circle, rgba(90,255,220,0.72), rgba(90,255,220,0) 68%)",
            filter: "blur(9px)",
          }}
        />

        <div
          ref={coreRef}
          aria-hidden
          className="absolute left-1/2 top-1/2 h-[36%] w-[36%] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background:
              "radial-gradient(circle at 44% 42%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.42) 38%, rgba(255,255,255,0) 70%)",
            filter: "blur(7px)",
            animation: speaking ? "orb-core 2.2s ease-in-out infinite" : "orb-core 5.5s ease-in-out infinite",
            willChange: "opacity",
          }}
        />

        <span
          aria-hidden
          className="absolute left-[26%] top-[16%] h-[10%] w-[16%] -rotate-[22deg] rounded-full"
          style={{
            background: "radial-gradient(ellipse, rgba(255,255,255,0.9), rgba(255,255,255,0) 70%)",
            filter: "blur(2px)",
          }}
        />
      </div>

      {reflection ? (
        <div
          aria-hidden
          className="absolute -bottom-[18%] left-1/2 h-[16%] w-[72%] -translate-x-1/2 rounded-[50%] blur-xl"
          style={{
            background: "radial-gradient(ellipse, rgba(124,150,240,0.36) 0%, rgba(124,150,240,0) 70%)",
            opacity: 0.55,
          }}
        />
      ) : null}
    </div>
  );
}
