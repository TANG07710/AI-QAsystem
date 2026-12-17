import { useEffect, useRef } from "react";
import { cn } from "../lib/cn";
import { levelBus } from "../lib/speech";

interface OrbAvatarProps {
  speaking: boolean;
  className?: string;
  reflection?: boolean;
}

/** Siri 风格动态光球：深色玻璃壳 + 内部流体色团 + 白色核心，音量驱动整体呼吸。 */
export function OrbAvatar({ speaking, className, reflection = false }: OrbAvatarProps) {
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
      if (wrapRef.current) wrapRef.current.style.transform = `scale(${1 + smoothed.current * 0.12})`;
      if (haloRef.current) {
        haloRef.current.style.opacity = String(0.5 + Math.min(0.4, smoothed.current * 0.8));
        haloRef.current.style.transform = `scale(${1 + smoothed.current * 0.2})`;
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
        className="absolute -inset-[24%] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle at 50% 46%, rgba(125,185,255,0.55) 0%, rgba(160,120,255,0.38) 38%, rgba(90,220,205,0.2) 62%, rgba(160,120,255,0) 78%)",
          opacity: 0.5,
          willChange: "opacity, transform",
        }}
      />

      <div
        ref={wrapRef}
        className={cn(
          "absolute inset-0 rounded-full",
          speaking ? "animate-[orb-pulse_2.4s_ease-in-out_infinite]" : "animate-[orb-breathe_6s_ease-in-out_infinite]",
        )}
        style={{ willChange: "transform" }}
      >
        <div
          className="absolute inset-0 isolate overflow-hidden rounded-full border border-white/20"
          style={{
            background:
              "radial-gradient(circle at 32% 24%, #36436f 0%, #1d2646 38%, #0d1328 72%, #070a16 100%)",
            boxShadow:
              "inset 0 1px 1px rgba(255,255,255,0.32), inset 10px 14px 30px rgba(122,152,255,0.1), inset -16px -20px 40px rgba(2,4,12,0.7), 0 26px 60px -18px rgba(38,48,104,0.5)",
          }}
        >
          <div
            aria-hidden
            className="absolute -inset-[18%] animate-[orb-swirl_26s_linear_infinite] mix-blend-screen"
            style={{ filter: "blur(16px)" }}
          >
            <span
              className="orb-blob animate-[orb-blob-a_13s_ease-in-out_infinite]"
              style={{ left: "4%", top: "2%", background: "radial-gradient(circle, rgba(70,190,255,0.95), rgba(70,190,255,0) 68%)" }}
            />
            <span
              className="orb-blob animate-[orb-blob-b_17s_ease-in-out_infinite]"
              style={{ left: "42%", top: "-2%", background: "radial-gradient(circle, rgba(168,110,255,0.95), rgba(168,110,255,0) 68%)" }}
            />
            <span
              className="orb-blob animate-[orb-blob-c_15s_ease-in-out_infinite]"
              style={{ left: "6%", top: "40%", background: "radial-gradient(circle, rgba(238,116,222,0.85), rgba(238,116,222,0) 70%)" }}
            />
            <span
              className="orb-blob animate-[orb-blob-d_19s_ease-in-out_infinite]"
              style={{ left: "40%", top: "44%", background: "radial-gradient(circle, rgba(64,224,190,0.85), rgba(64,224,190,0) 70%)" }}
            />
          </div>

          <div
            aria-hidden
            className="absolute left-1/2 top-1/2 h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 animate-[orb-core_5s_ease-in-out_infinite] rounded-full"
            style={{
              background: "radial-gradient(circle, #ffffff 0%, rgba(235,245,255,0.85) 38%, rgba(170,210,255,0) 72%)",
              filter: "blur(7px)",
              boxShadow: "0 0 34px 18px rgba(190,225,255,0.45)",
            }}
          />

          <div
            aria-hidden
            className="absolute left-[16%] top-[7%] h-[20%] w-[36%] -rotate-[18deg] rounded-full"
            style={{
              background: "radial-gradient(ellipse at 40% 40%, rgba(255,255,255,0.5), rgba(255,255,255,0) 70%)",
              filter: "blur(8px)",
            }}
          />
          <div
            aria-hidden
            className="absolute inset-0 rounded-full"
            style={{ boxShadow: "inset 0 -10px 24px rgba(80,140,255,0.1), inset 0 0 0 1px rgba(255,255,255,0.08)" }}
          />
        </div>
      </div>

      {reflection ? (
        <div
          aria-hidden
          className="absolute -bottom-[18%] left-1/2 h-[16%] w-[72%] -translate-x-1/2 rounded-[50%] blur-xl"
          style={{
            background: "radial-gradient(ellipse, rgba(120,140,230,0.35) 0%, rgba(120,140,230,0) 70%)",
            opacity: 0.55,
          }}
        />
      ) : null}
    </div>
  );
}
