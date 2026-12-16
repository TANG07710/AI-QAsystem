import { useEffect, useRef } from "react";
import { cn } from "../lib/cn";
import { levelBus } from "../lib/speech";

interface OrbAvatarProps {
  speaking: boolean;
  className?: string;
}

/** Siri 风格的动态光球：说话音量驱动缩放与光晕，待机时缓慢呼吸。 */
export function OrbAvatar({ speaking, className }: OrbAvatarProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const target = useRef(0);
  const smoothed = useRef(0);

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
      if (wrapRef.current) wrapRef.current.style.transform = `scale(${1 + smoothed.current * 0.17})`;
      if (haloRef.current) {
        haloRef.current.style.opacity = String(0.42 + Math.min(0.5, smoothed.current * 0.95));
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className={cn("relative aspect-square", className)}>
      <div
        ref={haloRef}
        aria-hidden
        className="absolute -inset-[18%] rounded-full blur-2xl"
        style={{
          background: "radial-gradient(circle, rgba(255,122,84,0.55) 0%, rgba(255,122,84,0) 70%)",
          opacity: 0.42,
          willChange: "opacity",
        }}
      />
      <div
        ref={wrapRef}
        className={cn(
          "absolute inset-0 rounded-full",
          speaking ? "animate-[orb-pulse_2.2s_ease-in-out_infinite]" : "animate-[orb-breathe_6s_ease-in-out_infinite]",
        )}
        style={{ willChange: "transform" }}
      >
        <div
          className="absolute inset-0 overflow-hidden rounded-full"
          style={{
            background:
              "radial-gradient(circle at 32% 28%, #ffe4d1 0%, #ffb18b 36%, #ff7e56 64%, #f2532d 100%)",
            boxShadow:
              "inset -16px -20px 44px rgba(186,44,14,0.32), inset 12px 14px 30px rgba(255,238,224,0.5)",
          }}
        >
          <div
            aria-hidden
            className="absolute -inset-1/4 animate-[spin_24s_linear_infinite]"
            style={{
              background:
                "conic-gradient(from 0deg, rgba(255,255,255,0) 0deg, rgba(255,214,190,0.35) 90deg, rgba(255,255,255,0) 200deg, rgba(255,170,130,0.28) 300deg, rgba(255,255,255,0) 360deg)",
              filter: "blur(10px)",
            }}
          />
          <div
            aria-hidden
            className="absolute inset-[6%] rounded-full"
            style={{
              background:
                "radial-gradient(circle at 66% 76%, rgba(255,206,176,0.35) 0%, rgba(255,206,176,0) 52%)",
            }}
          />
        </div>
      </div>
    </div>
  );
}
