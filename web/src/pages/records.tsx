import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge, Card, EmptyState } from "../components/ui";
import { api, type Conversation, type Evaluation, type TechStack } from "../lib/api";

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

  const stackName = (id: number) => stacks.find((stack) => stack.id === id)?.name ?? `#${id}`;

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header>
        <h1 className="text-xl font-semibold">学习记录</h1>
        <p className="text-sm text-slate-500">对话历史与评估记录</p>
      </header>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">对话历史</h2>
        {loading ? (
          <p className="text-sm text-slate-500">加载中…</p>
        ) : conversations.length === 0 ? (
          <EmptyState title="还没有对话" hint="从技术栈页面点「开始对话」" />
        ) : (
          <Card className="divide-y divide-slate-100 p-0">
            {conversations.map((conversation) => (
              <Link
                key={conversation.id}
                to={`/conversations/${conversation.id}`}
                className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50"
              >
                <span className="flex-1 text-sm font-medium">{conversation.title || "未命名对话"}</span>
                <span className="text-xs text-slate-500">{stackName(conversation.tech_stack_id)}</span>
                <Badge tone={conversation.status === "practicing" ? "info" : "neutral"}>
                  {conversation.status === "practicing" ? "练习中" : "待确认范围"}
                </Badge>
              </Link>
            ))}
          </Card>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">评估记录</h2>
        {evaluations.length === 0 ? (
          <EmptyState title="还没有评估" hint="对话中点「评估一下」生成第一份评估" />
        ) : (
          evaluations.map((evaluation) => (
            <Card key={evaluation.id} className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="text-base font-semibold text-sky-700">{evaluation.label}</span>
                <span className="flex-1 text-sm text-slate-500">
                  {stackName(evaluation.tech_stack_id)} ·{" "}
                  {evaluation.scope === "chapter"
                    ? `章节：${chapterTitles[evaluation.chapter_id ?? -1] ?? `#${evaluation.chapter_id}`}`
                    : "技术栈级"}
                </span>
                <span className="text-xs text-slate-400">
                  {new Date(evaluation.created_at).toLocaleString("zh-CN")}
                </span>
              </div>
              {evaluation.advice.weak_points ? (
                <p className="text-sm text-slate-700">薄弱点：{evaluation.advice.weak_points}</p>
              ) : null}
              {evaluation.advice.review ? (
                <p className="text-sm text-slate-600">复习建议：{evaluation.advice.review}</p>
              ) : null}
            </Card>
          ))
        )}
      </section>
    </div>
  );
}
