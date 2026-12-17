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
  MessagesSquare,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { Badge, Card, EmptyState } from "../components/ui";
import { api, type Conversation, type Evaluation, type TechStack } from "../lib/api";
import { cn } from "../lib/cn";

function Chip({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600">
      <Icon className="h-3.5 w-3.5 text-slate-400" />
      {children}
    </span>
  );
}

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

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-100 to-violet-100 text-sky-700 ring-1 ring-slate-200/70">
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
                <Link
                  key={conversation.id}
                  to={`/conversations/${conversation.id}`}
                  className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 hover:shadow-md hover:shadow-slate-200/60"
                >
                  <TechIcon
                    name={stack?.name ?? `#${conversation.tech_stack_id}`}
                    icon={stack?.icon}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {conversation.title || "未命名对话"}
                    </p>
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
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-400 transition group-hover:bg-slate-900 group-hover:text-white">
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </Link>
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
            const scopeText =
              evaluation.scope === "chapter"
                ? chapterTitles[evaluation.chapter_id ?? -1] ?? `章节 #${evaluation.chapter_id}`
                : "技术栈级";
            const tone =
              LABEL_TONES.find((item) => evaluation.total >= item.min) ?? LABEL_TONES[2];
            return (
              <Card key={evaluation.id} className="overflow-hidden p-0">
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
    </div>
  );
}
