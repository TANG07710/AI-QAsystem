import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Loader2,
  Minus,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Chip } from "../components/chip";
import { EvaluationCard } from "../components/evaluation-card";
import { EvaluationSolid, NavIconTile } from "../components/nav-icons";
import { TechIcon } from "../components/tech-icon";
import { Button, Card, EmptyState } from "../components/ui";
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

const TREND_META: Record<Trend, { label: string; icon: LucideIcon; className: string }> = {
  up: { label: "提升", icon: TrendingUp, className: "text-emerald-600" },
  down: { label: "下降", icon: TrendingDown, className: "text-rose-500" },
  flat: { label: "持平", icon: Minus, className: "text-slate-400" },
};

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
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 font-medium",
                    meta.className,
                  )}
                >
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

export function EvaluationDetailPage() {
  const { evaluationId } = useParams();
  const id = Number(evaluationId);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [previous, setPrevious] = useState<Evaluation | undefined>(undefined);
  const [stack, setStack] = useState<TechStack | null>(null);
  const [chapterTitles, setChapterTitles] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const queryStackId = Number(searchParams.get("stack"));
  const backStackId =
    evaluation?.tech_stack_id ??
    (Number.isInteger(queryStackId) && queryStackId > 0 ? queryStackId : null);
  const backTo = backStackId ? `/evaluations?stack=${backStackId}` : "/evaluations";

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!Number.isInteger(id) || id <= 0) {
        setError("评估记录不存在");
        setLoading(false);
        return;
      }
      try {
        const data = await api.getEvaluation(id);
        if (cancelled) return;
        setEvaluation(data);
        const [stacks, items, progress] = await Promise.all([
          api.listStacks(),
          api.listEvaluations(data.tech_stack_id).catch(() => []),
          api.getProgress(data.tech_stack_id).catch(() => null),
        ]);
        if (cancelled) return;
        setStack(stacks.find((item) => item.id === data.tech_stack_id) ?? null);
        setChapterTitles(
          Object.fromEntries(
            (progress?.chapters ?? []).map((chapter) => [chapter.id, chapter.title]),
          ),
        );
        const sorted = [...items].sort((left, right) =>
          right.created_at.localeCompare(left.created_at),
        );
        setPrevious(previousEvaluation(data, sorted));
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
  }, [id]);

  async function confirmDelete() {
    if (!evaluation) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteEvaluation(evaluation.id);
      navigate(backTo, { replace: true });
    } catch (exc) {
      setDeleteError(exc instanceof Error ? exc.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  const title = evaluation ? evaluationTitle(evaluation, chapterTitles, stack?.name ?? "") : "";
  const scope = evaluation ? scopeText(evaluation, chapterTitles) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-3">
        <Link
          to={backTo}
          aria-label="返回学习评估"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/90 bg-white/80 text-slate-500 transition hover:bg-white hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <NavIconTile icon={EvaluationSolid} tone="#0284c7" />
        <h1 className="text-xl font-semibold">评估详情</h1>
      </header>

      {error ? (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{error}</p>
      ) : null}

      {loading ? (
        <p className="text-sm text-slate-500">加载中…</p>
      ) : !evaluation ? (
        <EmptyState title="评估记录不存在" />
      ) : (
        <>
          <Card className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2.5">
                {stack ? <TechIcon name={stack.name} icon={stack.icon} /> : null}
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900">{title}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-medium text-slate-500">
                      {stack?.name ?? "学习评估"}
                    </span>
                    {scope ? <Chip icon={BookOpen}>{scope}</Chip> : null}
                    <Chip icon={CalendarDays}>{formatWhen(evaluation.created_at)}</Chip>
                  </div>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center rounded-full bg-sky-50 px-3 py-1 text-sm font-semibold text-sky-700 ring-1 ring-sky-100">
                {evaluation.label}
              </span>
            </div>
            <EvaluationCard flat hideTitle evaluation={evaluation} />
          </Card>

          {previous ? <EvaluationDiff latest={evaluation} previous={previous} /> : null}

          <div className="flex justify-end">
            <Button
              variant="secondary"
              size="sm"
              className="text-rose-600 hover:border-rose-200 hover:bg-rose-50"
              onClick={() => {
                setDeleteError(null);
                setConfirming(true);
              }}
            >
              <Trash2 className="h-4 w-4" />
              删除这条评估
            </Button>
          </div>
        </>
      )}

      {confirming && evaluation ? (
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
                  删除这份评估记录？
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">
                  「{title}」的评估结论与建议会一并删除，且无法恢复。
                </p>
              </div>
            </div>
            {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={deleting}
                onClick={() => setConfirming(false)}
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
                删除
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
