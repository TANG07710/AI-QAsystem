import {
  BookOpen,
  ChevronRight,
  Loader2,
  Minus,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";

import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Chip } from "../components/chip";
import { EvaluationSolid, NavIconTile } from "../components/nav-icons";
import { TechIcon } from "../components/tech-icon";
import { Badge, Button, EmptyState } from "../components/ui";
import { api, type Evaluation, type TechStack } from "../lib/api";
import { cn } from "../lib/cn";
import {
  evaluationTitle,
  formatWhen,
  labelRank,
  previousEvaluation,
  scopeText,
  trendOf,
  type Trend,
} from "../lib/evaluation";

interface EvaluationGroup {
  stack: TechStack;
  items: Evaluation[];
  chapterTitles: Record<number, string>;
}

type PendingDelete =
  | { kind: "selected"; ids: number[] }
  | { kind: "all"; ids: number[] };

const TREND_META: Record<Trend, { label: string; icon: LucideIcon; className: string }> = {
  up: { label: "提升", icon: TrendingUp, className: "text-emerald-600" },
  down: { label: "下降", icon: TrendingDown, className: "text-rose-500" },
  flat: { label: "持平", icon: Minus, className: "text-slate-400" },
};

export function EvaluationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [groups, setGroups] = useState<EvaluationGroup[]>([]);
  const [activeStackId, setActiveStackId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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
        const requestedId = Number(searchParams.get("stack"));
        const requested = next.find((group) => group.stack.id === requestedId);
        const mostRecent = next.reduce<EvaluationGroup | null>((best, group) => {
          if (!best) return group;
          return group.items[0].created_at > best.items[0].created_at ? group : best;
        }, null);
        setGroups(next);
        setActiveStackId(requested?.stack.id ?? mostRecent?.stack.id ?? null);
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
  const chapterTitles = activeGroup?.chapterTitles ?? {};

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
    setSearchParams({ stack: String(stackId) }, { replace: true });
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

  async function confirmDelete() {
    if (!pendingDelete) return;
    const current = pendingDelete;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteRecords([], current.ids);
      const removed = new Set(current.ids);
      const nextGroups = groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) => !removed.has(item.id)),
        }))
        .filter((group) => group.items.length > 0);
      const stillActive =
        activeStackId !== null && nextGroups.some((group) => group.stack.id === activeStackId);
      setGroups(nextGroups);
      if (!stillActive) {
        const fallbackId = nextGroups[0]?.stack.id ?? null;
        setActiveStackId(fallbackId);
        if (fallbackId !== null) {
          setSearchParams({ stack: String(fallbackId) }, { replace: true });
        }
      }
      exitSelection();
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
      ) : groups.length === 0 || !activeGroup ? (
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                  <TrendingUp className="h-4 w-4" />
                </span>
                <h2 className="text-base font-semibold">评估记录</h2>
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

            <div className="overflow-hidden rounded-2xl border border-white/90 bg-white/85 shadow-[0_18px_36px_-30px_rgba(64,84,150,0.55)] backdrop-blur-[2px]">
              {activeItems.map((item, index) => {
                const previous = previousEvaluation(item, activeItems);
                const trend = previous
                  ? trendOf(labelRank(item.label) - labelRank(previous.label))
                  : null;
                const trendMeta = trend ? TREND_META[trend] : null;
                const TrendIcon = trendMeta?.icon;
                const checked = selected.has(item.id);
                const scope = scopeText(item, chapterTitles);
                const title = evaluationTitle(item, chapterTitles, activeGroup.stack.name);
                const rowBody = (
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">{title}</p>
                      <span className="ml-auto shrink-0 text-[11px] tabular-nums text-slate-400">
                        {formatWhen(item.created_at)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {scope ? <Chip icon={BookOpen}>{scope}</Chip> : null}
                      {index === 0 ? <Badge tone="info">最新</Badge> : null}
                      {trendMeta && TrendIcon ? (
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 text-xs font-medium",
                            trendMeta.className,
                          )}
                        >
                          <TrendIcon className="h-3.5 w-3.5" />
                          {trendMeta.label}
                        </span>
                      ) : null}
                      <span className="ml-auto shrink-0 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700 ring-1 ring-sky-100">
                        {item.label}
                      </span>
                    </div>
                  </div>
                );
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex items-center gap-3 px-4 py-3 transition",
                      index > 0 && "border-t border-slate-100",
                      checked ? "bg-slate-50/70" : "hover:bg-slate-50/60",
                    )}
                  >
                    {selecting ? (
                      <>
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`选择评估：${title}`}
                          className="h-4 w-4 shrink-0 cursor-pointer accent-slate-900"
                          onChange={() => toggleItem(item.id)}
                        />
                        <button
                          type="button"
                          onClick={() => toggleItem(item.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          {rowBody}
                        </button>
                      </>
                    ) : (
                      <Link
                        to={`/evaluations/${item.id}?stack=${activeGroup.stack.id}`}
                        className="flex min-w-0 flex-1 items-center gap-3"
                      >
                        {rowBody}
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      </Link>
                    )}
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
