import type { Evaluation } from "./api";

export type Trend = "up" | "down" | "flat";

const LABEL_ORDER = ["刚刚起步", "有待提高", "基本掌握", "掌握扎实", "完美掌握"];

export function trendOf(delta: number): Trend {
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "flat";
}

export function labelRank(label: string) {
  const index = LABEL_ORDER.indexOf(label);
  return index === -1 ? 0 : index;
}

export function formatWhen(value: string) {
  return new Date(value).toLocaleString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function scopeText(item: Evaluation, chapterTitles: Record<number, string>) {
  if (item.scope !== "chapter") return null;
  return chapterTitles[item.chapter_id ?? -1] ?? `章节 #${item.chapter_id}`;
}

export function evaluationTitle(
  item: Evaluation,
  chapterTitles: Record<number, string>,
  stackName = "",
) {
  if (item.title?.trim()) return item.title.trim();
  if (item.scope === "chapter") {
    return `${scopeText(item, chapterTitles) ?? "章节"}评估`;
  }
  return stackName ? `${stackName} 学习评估` : "学习评估";
}

export function previousEvaluation(
  item: Evaluation,
  sorted: Evaluation[],
): Evaluation | undefined {
  const index = sorted.findIndex((entry) => entry.id === item.id);
  if (index === -1) return undefined;
  return sorted
    .slice(index + 1)
    .find((entry) => entry.scope === item.scope && entry.chapter_id === item.chapter_id);
}
