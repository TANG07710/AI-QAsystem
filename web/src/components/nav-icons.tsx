import type { ComponentType, SVGProps } from "react";
import { cn } from "../lib/cn";

const glyphProps: SVGProps<SVGSVGElement> = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

export function CompassSolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...glyphProps} {...props}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M15.6 8.4 13.5 13.5 8.4 15.6 10.5 10.5z" fill="currentColor" strokeWidth={1.5} />
    </svg>
  );
}

export function LayersSolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...glyphProps} {...props}>
      <path d="M12 3.6 20.4 8 12 12.4 3.6 8z" fill="currentColor" fillOpacity={0.16} />
      <path d="M3.6 12 12 16.4 20.4 12" />
      <path d="M3.6 16 12 20.4 20.4 16" />
    </svg>
  );
}

export function HistorySolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...glyphProps} {...props}>
      <path d="M3.6 12a8.4 8.4 0 1 1 2.5 6" />
      <path d="M3.4 3.9v5h5" />
      <path d="M12 7.8V12l3 1.8" />
    </svg>
  );
}

export function EvaluationSolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...glyphProps} {...props}>
      <path
        d="M9 4.2h6a1.4 1.4 0 0 1 1.4 1.4v1.2H7.6V5.6A1.4 1.4 0 0 1 9 4.2z"
        fill="currentColor"
        fillOpacity={0.16}
      />
      <path d="M7.6 6.8H6.4a1.9 1.9 0 0 0-1.9 1.9v9.9a1.9 1.9 0 0 0 1.9 1.9h11.2a1.9 1.9 0 0 0 1.9-1.9V8.7a1.9 1.9 0 0 0-1.9-1.9h-1.2" />
      <path d="M8.8 12.6 10.9 14.7 15.3 10.3" />
    </svg>
  );
}

export function UserSolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...glyphProps} {...props}>
      <circle cx="12" cy="8.6" r="3.4" />
      <path d="M5.4 19.2c.9-3.2 3.4-5 6.6-5s5.7 1.8 6.6 5" />
    </svg>
  );
}

export function NavIconTile({
  icon: Icon,
  tone,
  className,
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  tone: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/95",
        className,
      )}
      style={{
        color: tone,
        background: `radial-gradient(120% 110% at 18% 10%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.35) 52%, rgba(255,255,255,0.18) 100%), linear-gradient(160deg, color-mix(in srgb, ${tone} 10%, #ffffff), color-mix(in srgb, ${tone} 20%, #eef3ff))`,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.95), inset 0 -6px 12px color-mix(in srgb, ${tone} 16%, transparent), 0 12px 20px -12px color-mix(in srgb, ${tone} 55%, transparent)`,
        backdropFilter: "blur(14px) saturate(1.3)",
        WebkitBackdropFilter: "blur(14px) saturate(1.3)",
      }}
    >
      <i
        aria-hidden
        className="pointer-events-none absolute right-[6%] bottom-[8%] h-[42%] w-[42%] rounded-full blur-[4px]"
        style={{
          background: `radial-gradient(circle, color-mix(in srgb, ${tone} 45%, transparent) 0%, transparent 70%)`,
        }}
      />
      <Icon className="relative h-[22px] w-[22px]" />
    </span>
  );
}
