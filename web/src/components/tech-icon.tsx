import { ICON_ALIASES, ICON_FILES } from "../lib/icon-map";
import { cn } from "../lib/cn";

const TONES = [
  "bg-sky-100 text-sky-700",
  "bg-emerald-100 text-emerald-700",
  "bg-amber-100 text-amber-700",
  "bg-violet-100 text-violet-700",
  "bg-rose-100 text-rose-700",
  "bg-teal-100 text-teal-700",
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
    return (
      <div
        className={cn(
          "flex shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5",
          box,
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
