import { ICON_ALIASES, ICON_FILES } from "../lib/icon-map";
import { jobColor } from "../lib/job-tone";
import { cn } from "../lib/cn";

const TONES = [
  "bg-gradient-to-br from-sky-100 to-sky-200 text-sky-700",
  "bg-gradient-to-br from-emerald-100 to-emerald-200 text-emerald-700",
  "bg-gradient-to-br from-amber-100 to-amber-200 text-amber-700",
  "bg-gradient-to-br from-violet-100 to-violet-200 text-violet-700",
  "bg-gradient-to-br from-rose-100 to-rose-200 text-rose-700",
  "bg-gradient-to-br from-teal-100 to-teal-200 text-teal-700",
];

function toneFor(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return TONES[hash % TONES.length];
}

function normalize(name: string) {
  return name.trim().toLowerCase().replace(/[\s._\-]/g, "");
}

// 图标顺序：自定义上传 → devicon/Simple Icons 本地文件 → 首字母色块。
export function iconSrc(name: string, custom?: string | null): string | null {
  if (custom) return custom;
  const key = ICON_ALIASES[normalize(name)];
  return key ? (ICON_FILES[key] ?? null) : null;
}

export function TechIcon({
  name,
  icon,
  size = "md",
}: {
  name: string;
  icon?: string | null;
  size?: "xs" | "sm" | "md";
}) {
  const src = iconSrc(name, icon);
  const box = size === "md" ? "h-10 w-10" : size === "sm" ? "h-8 w-8" : "h-5 w-5";
  if (src) {
    // 工种图标自带软糖质感底板，按工种色投柔和阴影。
    const badge = src.startsWith("/icons/jobs/");
    const badgeColor = badge ? jobColor(name, icon) : null;
    return (
      <div
        className={cn(
          "flex shrink-0 items-center justify-center",
          badge
            ? cn(
                "overflow-hidden",
                size === "md" ? "rounded-[13px]" : size === "sm" ? "rounded-[9px]" : "rounded-[5px]",
                box,
              )
            : cn(
                "border border-slate-200 bg-white",
                size === "xs" ? "rounded-[5px] p-0.5" : "rounded-lg p-1.5",
                box,
              ),
        )}
        style={
          badgeColor
            ? { boxShadow: `0 8px 14px -9px ${badgeColor}80, 0 1px 2px rgba(15, 23, 42, 0.04)` }
            : undefined
        }
      >
        <img src={src} alt="" className="h-full w-full object-contain" loading="lazy" />
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center font-semibold",
        size === "xs" ? "rounded-[5px]" : "rounded-lg",
        toneFor(name),
        box,
        size === "md" ? "text-base" : size === "sm" ? "text-sm" : "text-[10px]",
      )}
    >
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </div>
  );
}
