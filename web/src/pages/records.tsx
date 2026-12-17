import {
  Activity,
  AlertTriangle,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  History,
  Layers,
  Lightbulb,
  Loader2,
  MessagesSquare,
  Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Chip } from "../components/chip";
import { TechIcon } from "../components/tech-icon";
import { Badge, Button, Card, EmptyState } from "../components/ui";
import { api, type Conversation, type Evaluation, type TechStack } from "../lib/api";
import { cn } from "../lib/cn";

function SectionTitle({
  icon: Icon,
  title,
  count,
}: {
  icon: LucideIcon;
  title: string;
  count?: number;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-sky-100">
        <Icon className="h-4 w-4" />
      </span>
      <h2 className="text-base font-semibold">{title}</h2>
      {typeof count === "number" ? (
        <span className="text-xs text-slate-400">{count} 条</span>
      ) : null}
    </div>
  );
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

const LABEL_TONES: { min: number; text: string; ring: string }[] = [
  { min: 75, text: "text-emerald-600", ring: "bg-emerald-50 ring-emerald-100" },
  { min: 40, text: "text-amber-600", ring: "bg-amber-50 ring-amber-100" },
  { min: 0, text: "text-rose-500", ring: "bg-rose-50 ring-rose-100" },
];

export function RecordsPage() {
  const [stacks, setStacks] = useState<TechStack[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [chapterTitles, setChapterTitles] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: "conversation"; target: Conversation }
    | { kind: "evaluation"; target: Evaluation }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const [stackList, conversationList] = await Promise.all([
          api.listStacks(),
          api.listConversations(),
        ]);
        // 章节级评估只存了 chapter_id，用进度接口补章节名。
        const perStack = await Promise.all(
          stackList.map(async (stack) => {
            const items = await api.listEvaluations(stack.id);
            const chapters = items.some((item) => item.scope === "chapter")
              ? (await api.getProgress(stack.id)).chapters
              : [];
            return { items, chapters };
          }),
        );
        setStacks(stackList);
        setConversations(conversationList);
        setChapterTitles(
          Object.fromEntries(
            perStack.flatMap(({ chapters }) => chapters.map((chapter) => [chapter.id, chapter.title])),
          ),
        );
        setEvaluations(
          perStack
            .flatMap(({ items }) => items)
            .sort((left, right) => right.created_at.localeCompare(left.created_at)),
        );
        setError(null);
      } catch (exc) {
        setError(exc instanceof Error ? exc.message : "加载失败");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  const stackOf = (id: number) => stacks.find((stack) => stack.id === id);
  const stackName = (id: number) => stackOf(id)?.name ?? `#${id}`;
  const scopeTextOf = (evaluation: Evaluation) =>
    evaluation.scope === "chapter"
      ? chapterTitles[evaluation.chapter_id ?? -1] ?? `章节 #${evaluation.chapter_id}`
      : "技术栈级";

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (pendingDelete.kind === "conversation") {
        await api.deleteConversation(pendingDelete.target.id);
        setConversations((items) => items.filter((item) => item.id !== pendingDelete.target.id));
      } else {
        await api.deleteEvaluation(pendingDelete.target.id);
        setEvaluations((items) => items.filter((item) => item.id !== pendingDelete.target.id));
      }
      setPendingDelete(null);
    } catch (exc) {
      setDeleteError(exc instanceof Error ? exc.message : "删除失败");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-violet-500 text-white shadow-[0_12px_22px_-14px_rgba(96,165,250,0.95)]">
          <History className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold">学习记录</h1>
          <p className="text-sm text-slate-500">对话历史与评估记录</p>
        </div>
      </header>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      <section className="space-y-3">
        <SectionTitle
          icon={MessagesSquare}
          title="对话历史"
          count={loading ? undefined : conversations.length}
        />
        {loading ? (
          <p className="text-sm text-slate-500">加载中…</p>
        ) : conversations.length === 0 ? (
          <EmptyState title="还没有对话" hint="从技术栈页面点「开始对话」" />
        ) : (
          <div className="space-y-2.5">
            {conversations.map((conversation) => {
              const stack = stackOf(conversation.tech_stack_id);
              const practicing = conversation.status === "practicing";
              return (
                <div
                  key={conversation.id}
                  className="group flex items-center gap-2 rounded-2xl border border-white/90 bg-white/85 p-4 shadow-xs backdrop-blur-[2px] transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md hover:shadow-slate-200/60"
                >
                  <Link
                    to={`/records/${conversation.id}`}
                    className="flex min-w-0 flex-1 items-center gap-4"
                  >
                    <TechIcon
                      name={stack?.name ?? `#${conversation.tech_stack_id}`}
                      icon={stack?.icon}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {conversation.title || "未命名对话"}
                      </p>
                      {conversation.preview ? (
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {conversation.preview}
                        </p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Chip icon={Layers}>{stackName(conversation.tech_stack_id)}</Chip>
                        <Badge
                          tone={practicing ? "info" : "warning"}
                          className="gap-1 px-2.5 py-1"
                        >
                          {practicing ? (
                            <Activity className="h-3.5 w-3.5" />
                          ) : (
                            <CircleHelp className="h-3.5 w-3.5" />
                          )}
                          {practicing ? "练习中" : "待确认范围"}
                        </Badge>
                      </div>
                    </div>
                  </Link>
                  <button
                    type="button"
                    aria-label="删除对话记录"
                    title="删除对话记录"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    onClick={() => {
                      setDeleteError(null);
                      setPendingDelete({ kind: "conversation", target: conversation });
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <Link
                    to={`/records/${conversation.id}`}
                    aria-label="查看记录"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-400 transition group-hover:bg-slate-900 group-hover:text-white"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <SectionTitle
          icon={ClipboardCheck}
          title="评估记录"
          count={loading ? undefined : evaluations.length}
        />
        {evaluations.length === 0 ? (
          <EmptyState title="还没有评估" hint="对话中点「评估一下」生成第一份评估" />
        ) : (
          evaluations.map((evaluation) => {
            const stack = stackOf(evaluation.tech_stack_id);
            const scopeText = scopeTextOf(evaluation);
            const tone =
              LABEL_TONES.find((item) => evaluation.total >= item.min) ?? LABEL_TONES[2];
            return (
              <Card key={evaluation.id} className="group overflow-hidden p-0">
                <div className="flex items-start gap-4 p-5">
                  <TechIcon
                    name={stack?.name ?? `#${evaluation.tech_stack_id}`}
                    icon={stack?.icon}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[15px] font-semibold text-slate-900">
                        {stackName(evaluation.tech_stack_id)}
                      </p>
                      <Chip icon={BookOpen}>{scopeText}</Chip>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Chip icon={CalendarDays}>{formatWhen(evaluation.created_at)}</Chip>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="删除评估记录"
                    title="删除评估记录"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-300 transition hover:bg-rose-50 hover:text-rose-600 group-hover:text-slate-400"
                    onClick={() => {
                      setDeleteError(null);
                      setPendingDelete({ kind: "evaluation", target: evaluation });
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                  <div className="shrink-0 text-right">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ring-1",
                        tone.text,
                        tone.ring,
                      )}
                    >
                      {evaluation.label}
                    </span>
                    <p className="mt-1 text-xs text-slate-400">综合表现</p>
                  </div>
                </div>

                {evaluation.advice.weak_points || evaluation.advice.review ? (
                  <div className="space-y-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                    {evaluation.advice.weak_points ? (
                      <div className="flex gap-2.5">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-500 ring-1 ring-rose-100">
                          <AlertTriangle className="h-3.5 w-3.5" />
                        </span>
                        <p className="text-sm leading-relaxed text-slate-600">
                          <span className="font-medium text-slate-800">薄弱点：</span>
                          {evaluation.advice.weak_points}
                        </p>
                      </div>
                    ) : null}
                    {evaluation.advice.review ? (
                      <div className="flex gap-2.5">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                          <Lightbulb className="h-3.5 w-3.5" />
                        </span>
                        <p className="text-sm leading-relaxed text-slate-600">
                          <span className="font-medium text-slate-800">复习建议：</span>
                          {evaluation.advice.review}
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </Card>
            );
          })
        )}
      </section>

      {pendingDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-record-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                <Trash2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-record-title" className="text-base font-semibold">
                  {pendingDelete.kind === "conversation" ? "删除这条对话记录？" : "删除这份评估记录？"}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">
                  {pendingDelete.kind === "conversation"
                    ? `「${pendingDelete.target.preview || pendingDelete.target.title || "未命名对话"}」的对话内容、题目和作答会一并删除，且无法恢复。`
                    : `「${stackName(pendingDelete.target.tech_stack_id)} · ${scopeTextOf(pendingDelete.target)}」的评估结论与建议会一并删除，且无法恢复。`}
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
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                删除
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
