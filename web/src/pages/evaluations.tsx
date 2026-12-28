import {
  Activity,
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Loader2,
  Minus,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Chip } from "../components/chip";
import { EvaluationCard } from "../components/evaluation-card";
import { EvaluationSolid, NavIconTile } from "../components/nav-icons";
import { TechIcon } from "../components/tech-icon";
import { Badge, Button, Card, EmptyState } from "../components/ui";
import { api, type Evaluation, type TechStack } from "../lib/api";
import { cn } from "../lib/cn";

interface EvaluationGroup {
  stack: TechStack;
  items: Evaluation[];
  chapterTitles: Record<number, string>;
}

type PendingDelete =
  | { kind: "evaluation"; target: Evaluation }
  | { kind: "selected"; ids: number[] }
  | { kind: "all"; ids: number[] };

type Trend = "up" | "down" | "flat";

const TREND_META: Record<Trend, { label: string; icon: LucideIcon; className: string }> = {
  up: { label: "提升", icon: TrendingUp, className: "text-emerald-600" },
  down: { label: "下降", icon: TrendingDown, className: "text-rose-500" },
  flat: { label: "持平", icon: Minus, className: "text-slate-400" },
};

const LABEL_ORDER = ["刚刚起步", "有待提高", "基本掌握", "掌握扎实", "完美掌握"];

function trendOf(delta: number): Trend {
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "flat";
}

function labelRank(label: string) {
  const index = LABEL_ORDER.indexOf(label);
  return index === -1 ? 0 : index;
}

function formatWhen(value: string) {
  return new Date(value).toLocaleString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function EvaluationDiff({
  latest,
  previous,
}: {
  latest: Evaluation;
  previous: Evaluation;
}) {
  const labelTrend = trendOf(labelRank(latest.label) - labelRank(previous.label));
  const labelMeta = TREND_META[labelTrend];
  const LabelTrendIcon = labelMeta.icon;
  const previousScores = new Map(previous.dimensions.map((item) => [item.key, item.score]));
  const dimensions = latest.dimensions.map((item) => ({
    key: item.key,
    name: item.name,
    trend: trendOf(item.score - (previousScores.get(item.key) ?? item.score)),
  }));

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-sky-100">
          <TrendingUp className="h-4 w-4" />
        </span>
        <h3 className="text-sm font-semibold">较上次评估</h3>
        <span className="text-xs tabular-nums text-slate-400">
          {formatWhen(previous.created_at)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">综合结论</span>
        <span className="text-slate-500">{previous.label}</span>
        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
        <span className="font-semibold text-sky-700">{latest.label}</span>
        <span
          className={cn(
            "inline-flex items-center gap-1 text-xs font-medium",
            labelMeta.className,
          )}
        >
          <LabelTrendIcon className="h-3.5 w-3.5" />
          {labelMeta.label}
        </span>
      </div>
      {dimensions.length > 0 ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {dimensions.map((item) => {
            const meta = TREND_META[item.trend];
            const Icon = meta.icon;
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
              >
                <span className="truncate text-slate-600">{item.name}</span>
                <span className={cn("inline-flex shrink-0 items-center gap-1 font-medium", meta.className)}>
                  <Icon className="h-3.5 w-3.5" />
                  {meta.label}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}

export function EvaluationsPage() {
  const [groups, setGroups] = useState<EvaluationGroup[]>([]);
  const [activeStackId, setActiveStackId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const stackList = await api.listStacks();
        const loaded = await Promise.all(
          stackList.map(async (stack) => {
            const items = await api.listEvaluations(stack.id);
            if (items.length === 0) return null;
            const progress = await api.getProgress(stack.id).catch(() => null);
            const chapterTitles = Object.fromEntries(
              (progress?.chapters ?? []).map((chapter) => [chapter.id, chapter.title]),
            );
            const sorted = [...items].sort((left, right) =>
              right.created_at.localeCompare(left.created_at),
            );
            return { stack, items: sorted, chapterTitles } satisfies EvaluationGroup;
          }),
        );
        if (cancelled) return;
        const next = loaded.filter((group): group is EvaluationGroup => group !== null);
        const mostRecent = next.reduce<EvaluationGroup | null>((best, group) => {
          if (!best) return group;
          return group.items[0].created_at > best.items[0].created_at ? group : best;
        }, null);
        setGroups(next);
        setActiveStackId(mostRecent?.stack.id ?? null);
        setError(null);
      } catch (exc) {
        if (!cancelled) setError(exc instanceof Error ? exc.message : "加载失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const activeGroup =
    groups.find((group) => group.stack.id === activeStackId) ?? groups[0] ?? null;
  const activeItems = activeGroup?.items ?? [];
  const latest = activeItems[0] ?? null;
  const previous = latest
    ? activeItems
        .slice(1)
        .find((item) => item.scope === latest.scope && item.chapter_id === latest.chapter_id)
    : undefined;

  function scopeText(item: Evaluation) {
    if (item.scope !== "chapter") return "技术栈级";
    const titles = activeGroup?.chapterTitles ?? {};
    return titles[item.chapter_id ?? -1] ?? `章节 #${item.chapter_id}`;
  }

  const selectedIds = activeItems
    .filter((item) => selected.has(item.id))
    .map((item) => item.id);
  const selectedCount = selectedIds.length;
  const allSelected = activeItems.length > 0 && selectedCount === activeItems.length;

  function exitSelection() {
    setSelected(new Set());
    setSelecting(false);
  }

  function switchStack(stackId: number) {
    if (stackId === activeGroup?.stack.id) return;
    setActiveStackId(stackId);
    setExpanded(new Set());
    setDeleteError(null);
    exitSelection();
  }

  function toggleItem(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(activeItems.map((item) => item.id)));
  }

  function toggleExpanded(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const current = pendingDelete;
    setDeleting(true);
    setDeleteError(null);
    try {
      let ids: number[];
      if (current.kind === "evaluation") {
        await api.deleteEvaluation(current.target.id);
        ids = [current.target.id];
      } else {
        await api.deleteRecords([], current.ids);
        ids = current.ids;
      }
      const removed = new Set(ids);
      const nextGroups = groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) => !removed.has(item.id)),
        }))
        .filter((group) => group.items.length > 0);
      const stillActive =
        activeStackId !== null && nextGroups.some((group) => group.stack.id === activeStackId);
      setGroups(nextGroups);
      setExpanded((prev) => new Set([...prev].filter((id) => !removed.has(id))));
      if (!stillActive) {
        setActiveStackId(nextGroups[0]?.stack.id ?? null);
        exitSelection();
      } else if (current.kind === "evaluation") {
        setSelected((prev) => {
          if (!prev.has(current.target.id)) return prev;
          const next = new Set(prev);
          next.delete(current.target.id);
          return next;
        });
      } else {
        exitSelection();
      }
      setPendingDelete(null);
    } catch (exc) {
      setDeleteError(exc instanceof Error ? exc.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  let pendingTitle = "";
  let pendingDescription = "";
  let pendingConfirm = "删除";
  if (pendingDelete) {
    if (pendingDelete.kind === "evaluation") {
      pendingTitle = "删除这份评估记录？";
      pendingDescription = `「${activeGroup?.stack.name ?? ""} · ${scopeText(pendingDelete.target)}」的评估结论与建议会一并删除，且无法恢复。`;
    } else {
      const total = pendingDelete.ids.length;
      const stackName = activeGroup?.stack.name ?? "当前技术栈";
      pendingTitle =
        pendingDelete.kind === "all"
          ? `清空「${stackName}」的全部评估？`
          : `删除选中的 ${total} 份评估？`;
      pendingDescription =
        pendingDelete.kind === "all"
          ? `将删除该技术栈下全部 ${total} 份评估记录，且无法恢复。`
          : `将删除选中的 ${total} 份评估记录，且无法恢复。`;
      pendingConfirm = pendingDelete.kind === "all" ? "清空" : "删除";
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-3">
        <NavIconTile icon={EvaluationSolid} tone="#0284c7" />
        <h1 className="text-xl font-semibold">学习评估</h1>
      </header>

      {error ? (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{error}</p>
      ) : null}

      {loading ? (
        <p className="text-sm text-slate-500">加载中…</p>
      ) : groups.length === 0 || !activeGroup || !latest ? (
        <EmptyState title="还没有学习评估" />
      ) : (
        <>
          {groups.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {groups.map(({ stack, items }) => {
                const active = stack.id === activeGroup.stack.id;
                return (
                  <button
                    key={stack.id}
                    type="button"
                    onClick={() => switchStack(stack.id)}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition",
                      active
                        ? "border-slate-900 bg-gradient-to-br from-slate-900 to-blue-900 text-white shadow-[0_12px_22px_-14px_rgba(30,58,138,0.9)]"
                        : "border-white/90 bg-white/80 text-slate-600 hover:bg-white hover:text-slate-900",
                    )}
                  >
                    <TechIcon name={stack.name} icon={stack.icon} size="sm" />
                    <span>{stack.name}</span>
                    <span
                      className={cn(
                        "text-xs tabular-nums",
                        active ? "text-white/70" : "text-slate-400",
                      )}
                    >
                      {items.length}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                <Activity className="h-4 w-4" />
              </span>
              <h2 className="text-base font-semibold">当前状态</h2>
            </div>
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <TechIcon name={activeGroup.stack.name} icon={activeGroup.stack.icon} />
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-slate-900">
                      {activeGroup.stack.name}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Chip icon={BookOpen}>{scopeText(latest)}</Chip>
                      <Chip icon={CalendarDays}>{formatWhen(latest.created_at)}</Chip>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge tone="info">最新</Badge>
                  <span className="inline-flex items-center rounded-full bg-sky-50 px-3 py-1 text-sm font-semibold text-sky-700 ring-1 ring-sky-100">
                    {latest.label}
                  </span>
                </div>
              </div>
              <EvaluationCard
                flat
                hideTitle
                evaluation={latest}
                chapterTitles={activeGroup.chapterTitles}
              />
            </Card>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                  <TrendingUp className="h-4 w-4" />
                </span>
                <h2 className="text-base font-semibold">变化与历史</h2>
                <span className="text-xs text-slate-400">{activeItems.length} 次</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selecting ? (
                  <>
                    <Button variant="secondary" size="sm" onClick={toggleSelectAll}>
                      {allSelected ? "取消全选" : `全选（${activeItems.length}）`}
                    </Button>
                    {selectedCount > 0 ? (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setDeleteError(null);
                          setPendingDelete({ kind: "selected", ids: selectedIds });
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                        删除所选（{selectedCount}）
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="sm"
                      className="text-rose-600 hover:border-rose-200 hover:bg-rose-50"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete({
                          kind: "all",
                          ids: activeItems.map((item) => item.id),
                        });
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      清空全部
                    </Button>
                    <Button variant="secondary" size="sm" onClick={exitSelection}>
                      完成
                    </Button>
                  </>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => setSelecting(true)}>
                    选择
                  </Button>
                )}
              </div>
            </div>

            {previous ? <EvaluationDiff latest={latest} previous={previous} /> : null}

            <div className="overflow-hidden rounded-2xl border border-white/90 bg-white/85 shadow-[0_18px_36px_-30px_rgba(64,84,150,0.55)] backdrop-blur-[2px]">
              {activeItems.map((item, index) => {
                const open = expanded.has(item.id);
                const checked = selected.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={cn(
                      index > 0 && "border-t border-slate-100",
                      checked && "bg-slate-50/70",
                    )}
                  >
                    <div
                      className={cn(
                        "flex items-center gap-3 px-4 py-3 transition",
                        !checked && "hover:bg-slate-50/60",
                      )}
                    >
                      {selecting ? (
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`选择评估：${scopeText(item)}`}
                          className="h-4 w-4 shrink-0 cursor-pointer accent-slate-900"
                          onChange={() => toggleItem(item.id)}
                        />
                      ) : null}
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => toggleExpanded(item.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                          <Chip icon={BookOpen}>{scopeText(item)}</Chip>
                          <Chip icon={CalendarDays}>{formatWhen(item.created_at)}</Chip>
                        </div>
                        <span className="shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 ring-1 ring-sky-100">
                          {item.label}
                        </span>
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 shrink-0 text-slate-400 transition",
                            open && "rotate-180",
                          )}
                        />
                      </button>
                      {!selecting ? (
                        <button
                          type="button"
                          aria-label="删除评估记录"
                          title="删除评估记录"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-300 transition hover:bg-rose-50 hover:text-rose-600"
                          onClick={() => {
                            setDeleteError(null);
                            setPendingDelete({ kind: "evaluation", target: item });
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                    {open ? (
                      <div className="border-t border-slate-100 bg-slate-50/40 px-4 py-4">
                        <EvaluationCard
                          flat
                          hideTitle
                          evaluation={item}
                          chapterTitles={activeGroup.chapterTitles}
                        />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {pendingDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-evaluation-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                <Trash2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-evaluation-title" className="text-base font-semibold">
                  {pendingTitle}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">
                  {pendingDescription}
                </p>
              </div>
            </div>
            {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={deleting}
                onClick={() => void confirmDelete()}
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                {pendingConfirm}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
