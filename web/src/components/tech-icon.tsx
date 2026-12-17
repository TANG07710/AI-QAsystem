import { ICON_ALIASES, ICON_FILES } from "../lib/icon-map";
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
  size?: "sm" | "md";
}) {
  const src = iconSrc(name, icon);
  const box = size === "md" ? "h-10 w-10" : "h-8 w-8";
  if (src) {
    // 工种图标自带渐变徽章底，直接铺满，不再套白色边框。
    const badge = src.startsWith("/icons/jobs/");
    return (
      <div
        className={cn(
          "flex shrink-0 items-center justify-center",
          badge
            ? cn("overflow-hidden rounded-xl shadow-[0_8px_16px_-12px_rgba(30,58,138,0.6)]", box)
            : cn("rounded-lg border border-slate-200 bg-white p-1.5", box),
        )}
      >
        <img src={src} alt="" className="h-full w-full object-contain" loading="lazy" />
      </div>
    );
  }
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg font-semibold",
        toneFor(name),
        box,
        size === "md" ? "text-base" : "text-sm",
      )}
    >
      {name.trim().slice(0, 1).toUpperCase() || "?"}
    </div>
  );
}
