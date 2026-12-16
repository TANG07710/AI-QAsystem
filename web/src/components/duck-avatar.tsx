import { useEffect, useRef } from "react";
import { cn } from "../lib/cn";
import { levelBus } from "../lib/speech";

interface DuckAvatarProps {
  speaking: boolean;
  className?: string;
  fit?: "cover" | "contain";
  objectPosition?: string;
  ring?: boolean;
}

export function DuckAvatar({
  speaking,
  className,
  fit = "cover",
  objectPosition = "50% 22%",
  ring = true,
}: DuckAvatarProps) {
  const idleRef = useRef<HTMLImageElement | null>(null);
  const talkRef = useRef<HTMLImageElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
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
      const easing = goal > current ? 0.45 : 0.18;
      let next = current + (goal - current) * easing;
      if (next < 0.004 && goal === 0) next = 0;
      smoothed.current = next;
      const open = Math.min(1, Math.max(0, (next - 0.04) * 2.4));
      if (talkRef.current) talkRef.current.style.opacity = String(open);
      if (idleRef.current) idleRef.current.style.opacity = String(1 - open);
      if (ringRef.current) ringRef.current.style.opacity = String(next > 0.04 ? Math.min(1, 0.2 + next) : 0);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const image = cn(
    "absolute inset-0 h-full w-full",
    fit === "cover" ? "object-cover" : "object-contain",
    speaking
      ? "animate-[speak-bob_1.6s_ease-in-out_infinite]"
      : "animate-[breathe_5s_ease-in-out_infinite]",
  );

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <img
        ref={idleRef}
        src="/tutor/tutor-idle.jpg"
        alt="鸭鸭老师"
        className={image}
        style={{ objectPosition, willChange: "opacity" }}
      />
      <img
        ref={talkRef}
        src="/tutor/tutor-talk.jpg"
        alt=""
        aria-hidden
        className={cn(image, "opacity-0")}
        style={{ objectPosition, willChange: "opacity" }}
      />
      {ring ? (
        <div
          ref={ringRef}
          className="pointer-events-none absolute inset-0 ring-2 ring-sky-400/70"
          style={{ opacity: 0, willChange: "opacity" }}
        />
      ) : null}
    </div>
  );
}
