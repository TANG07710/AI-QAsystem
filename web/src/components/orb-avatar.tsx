import { useEffect, useRef } from "react";
import { cn } from "../lib/cn";
import { levelBus } from "../lib/speech";

interface OrbAvatarProps {
  speaking: boolean;
  className?: string;
  reflection?: boolean;
}

/** Siri 风格动态光球：深色玻璃壳 + 内部流体色团 + 白色核心，说话时加速旋转并扩散光波。 */
export function OrbAvatar({ speaking, className, reflection = false }: OrbAvatarProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const fluidRef = useRef<HTMLDivElement | null>(null);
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
      if (wrapRef.current) wrapRef.current.style.transform = `scale(${1 + level * 0.13})`;
      if (haloRef.current) {
        haloRef.current.style.opacity = String(0.5 + Math.min(0.42, level * 0.85));
        haloRef.current.style.transform = `scale(${1 + level * 0.24})`;
      }
      if (fluidRef.current) fluidRef.current.style.transform = `scale(${1 + level * 0.14})`;
      if (coreRef.current) {
        coreRef.current.style.opacity = String(0.75 + Math.min(0.25, level * 0.6));
        coreRef.current.style.boxShadow = `0 0 ${30 + level * 46}px ${14 + level * 26}px rgba(190,225,255,${0.4 + level * 0.35})`;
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
        className="absolute -inset-[24%] rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(circle at 50% 46%, rgba(125,185,255,0.55) 0%, rgba(160,120,255,0.38) 38%, rgba(90,220,205,0.2) 62%, rgba(160,120,255,0) 78%)",
          opacity: 0.5,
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
          <div ref={fluidRef} className="absolute inset-0" style={{ willChange: "transform" }}>
            <div
              aria-hidden
              className={cn(
                "absolute -inset-[18%] mix-blend-screen",
                speaking ? "animate-[orb-swirl_9s_linear_infinite]" : "animate-[orb-swirl_28s_linear_infinite]",
              )}
              style={{ filter: "blur(16px)" }}
            >
              <span
                className={cn("orb-blob", speaking ? "animate-[orb-blob-a_6s_ease-in-out_infinite]" : "animate-[orb-blob-a_13s_ease-in-out_infinite]")}
                style={{ left: "4%", top: "2%", background: "radial-gradient(circle, rgba(70,190,255,0.95), rgba(70,190,255,0) 68%)" }}
              />
              <span
                className={cn("orb-blob", speaking ? "animate-[orb-blob-b_8s_ease-in-out_infinite]" : "animate-[orb-blob-b_17s_ease-in-out_infinite]")}
                style={{ left: "42%", top: "-2%", background: "radial-gradient(circle, rgba(168,110,255,0.95), rgba(168,110,255,0) 68%)" }}
              />
              <span
                className={cn("orb-blob", speaking ? "animate-[orb-blob-c_7s_ease-in-out_infinite]" : "animate-[orb-blob-c_15s_ease-in-out_infinite]")}
                style={{ left: "6%", top: "40%", background: "radial-gradient(circle, rgba(238,116,222,0.85), rgba(238,116,222,0) 70%)" }}
              />
              <span
                className={cn("orb-blob", speaking ? "animate-[orb-blob-d_9s_ease-in-out_infinite]" : "animate-[orb-blob-d_19s_ease-in-out_infinite]")}
                style={{ left: "40%", top: "44%", background: "radial-gradient(circle, rgba(64,224,190,0.85), rgba(64,224,190,0) 70%)" }}
              />
            </div>

            <div
              aria-hidden
              className={cn(
                "absolute -inset-[30%] mix-blend-screen",
                speaking ? "animate-[orb-swirl_5.5s_linear_infinite]" : "animate-[orb-swirl_36s_linear_infinite]",
              )}
              style={{
                background:
                  "conic-gradient(from 0deg, rgba(120,200,255,0) 0deg, rgba(120,200,255,0.4) 55deg, rgba(120,200,255,0) 120deg, rgba(220,130,255,0.38) 190deg, rgba(220,130,255,0) 250deg, rgba(90,230,200,0.35) 310deg, rgba(90,230,200,0) 360deg)",
                filter: "blur(20px)",
              }}
            />
          </div>

          <div
            ref={coreRef}
            aria-hidden
            className="absolute left-1/2 top-1/2 h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              background: "radial-gradient(circle, #ffffff 0%, rgba(235,245,255,0.85) 38%, rgba(170,210,255,0) 72%)",
              filter: "blur(7px)",
              animation: speaking ? "orb-core 2.2s ease-in-out infinite" : "orb-core 5s ease-in-out infinite",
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
