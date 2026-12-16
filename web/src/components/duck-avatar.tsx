import { cn } from "../lib/cn";

interface DuckAvatarProps {
  speaking: boolean;
  level: number;
  className?: string;
  fit?: "cover" | "contain";
  objectPosition?: string;
  ring?: boolean;
}

export function DuckAvatar({
  speaking,
  level,
  className,
  fit = "cover",
  objectPosition = "50% 22%",
  ring = true,
}: DuckAvatarProps) {
  const motion = speaking
    ? "animate-[speak-bob_1.6s_ease-in-out_infinite]"
    : "animate-[breathe_5s_ease-in-out_infinite]";
  const image = cn("absolute inset-0 h-full w-full", fit === "cover" ? "object-cover" : "object-contain", motion);

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <img
        src="/tutor/tutor-idle.jpg"
        alt="鸭鸭老师"
        className={cn(
          image,
          "transition-opacity duration-100",
          speaking && level > 0.08 ? "opacity-0" : "opacity-100",
        )}
        style={{ objectPosition }}
      />
      <img
        src="/tutor/tutor-talk.jpg"
        alt=""
        aria-hidden
        className={cn(
          image,
          "transition-opacity duration-100",
          speaking && level > 0.08 ? "opacity-100" : "opacity-0",
        )}
        style={{ objectPosition }}
      />
      {ring ? (
        <div
          className={cn(
            "pointer-events-none absolute inset-0 ring-2 ring-sky-400/70 transition-opacity duration-150",
            speaking && "animate-[ring-pulse_1.2s_ease-in-out_infinite]",
          )}
          style={{ opacity: speaking ? 0.25 + level * 0.75 : 0 }}
        />
      ) : null}
    </div>
  );
}
