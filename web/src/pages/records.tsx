import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Lightbulb,
  Loader2,
  MessagesSquare,
  Search,
  Trash2,
  Video,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Chip } from "../components/chip";
import { HistorySolid, NavIconTile } from "../components/nav-icons";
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

function localDayKey(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function dayKey(value: string) {
  return localDayKey(new Date(value));
}

function isYesterday(key: string) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return key === localDayKey(yesterday);
}

function formatListTime(value: string) {
  const date = new Date(value);
  const key = localDayKey(date);
  if (key === localDayKey(new Date())) {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  if (isYesterday(key)) return "昨天";
  if (date.getFullYear() === new Date().getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

function dayLabel(key: string) {
  if (key === localDayKey(new Date())) return "今天";
  if (isYesterday(key)) return "昨天";
  const [year, month, day] = key.split("-").map(Number);
  if (year === new Date().getFullYear()) return `${month}月${day}日`;
  return `${year}年${month}月${day}日`;
}

const LABEL_TONES: { min: number; text: string; ring: string }[] = [
  { min: 75, text: "text-emerald-600", ring: "bg-emerald-50 ring-emerald-100" },
  { min: 40, text: "text-amber-600", ring: "bg-amber-50 ring-amber-100" },
  { min: 0, text: "text-rose-500", ring: "bg-rose-50 ring-rose-100" },
];

type PendingDelete =
  | { kind: "conversation"; target: Conversation }
  | { kind: "evaluation"; target: Evaluation }
  | { kind: "selected"; conversationIds: number[]; evaluationIds: number[] }
  | { kind: "all"; conversationIds: number[]; evaluationIds: number[] };

export function RecordsPage() {
  const navigate = useNavigate();
  const [stacks, setStacks] = useState<TechStack[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [chapterTitles, setChapterTitles] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState(() => localDayKey(new Date()));
  const dateInputRef = useRef<HTMLInputElement>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedConversations, setSelectedConversations] = useState<Set<number>>(new Set());
  const [selectedEvaluations, setSelectedEvaluations] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Conversation[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(20);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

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

  useEffect(() => {
    const keyword = search.trim();
    if (!keyword) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const list = await api.listConversations(undefined, keyword);
        if (!cancelled) setSearchResults(list);
      } catch (exc) {
        if (!cancelled) {
          setSearchResults([]);
          setError(exc instanceof Error ? exc.message : "搜索失败");
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search]);

  useEffect(() => {
    setVisibleLimit(20);
    setExpandedGroups(new Set());
  }, [dateFilter, search]);

  const stackOf = (id: number) => stacks.find((stack) => stack.id === id);
  const stackName = (id: number) => stackOf(id)?.name ?? `#${id}`;
  const scopeTextOf = (evaluation: Evaluation) =>
    evaluation.scope === "chapter"
      ? chapterTitles[evaluation.chapter_id ?? -1] ?? `章节 #${evaluation.chapter_id}`
      : "技术栈级";

  const keyword = search.trim();
  // 搜索时直接看全部日期里命中的对话，不再叠加日期筛选。
  const searchedConversations = keyword ? (searchResults ?? []) : conversations;
  const filteredConversations = keyword
    ? searchedConversations
    : dateFilter
      ? searchedConversations.filter((conversation) => dayKey(conversation.created_at) === dateFilter)
      : searchedConversations;
  const filteredEvaluations = dateFilter
    ? evaluations.filter((evaluation) => dayKey(evaluation.created_at) === dateFilter)
    : evaluations;

  // 按天分组，每批最多渲染 20 条，长列表不用一次翻到底。
  const pagedConversations = filteredConversations.slice(0, visibleLimit);
  const conversationGroups: { key: string; items: Conversation[] }[] = [];
  for (const conversation of pagedConversations) {
    const key = dayKey(conversation.created_at);
    const last = conversationGroups.at(-1);
    if (last && last.key === key) last.items.push(conversation);
    else conversationGroups.push({ key, items: [conversation] });
  }
  const groupTotals = new Map<string, number>();
  for (const conversation of filteredConversations) {
    const key = dayKey(conversation.created_at);
    groupTotals.set(key, (groupTotals.get(key) ?? 0) + 1);
  }
  const remainingConversations = filteredConversations.length - pagedConversations.length;

  const selectedConversationIds = pagedConversations
    .filter((conversation) => selectedConversations.has(conversation.id))
    .map((conversation) => conversation.id);
  const selectedEvaluationIds = filteredEvaluations
    .filter((evaluation) => selectedEvaluations.has(evaluation.id))
    .map((evaluation) => evaluation.id);
  const selectedCount = selectedConversationIds.length + selectedEvaluationIds.length;
  const visibleCount = pagedConversations.length + filteredEvaluations.length;
  const allSelected = visibleCount > 0 && selectedCount === visibleCount;
  const totalCount = conversations.length + evaluations.length;

  function clearSelection() {
    setSelectedConversations(new Set());
    setSelectedEvaluations(new Set());
  }

  function exitSelection() {
    clearSelection();
    setSelecting(false);
  }

  function toggleConversation(id: number) {
    setSelectedConversations((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleEvaluation(id: number) {
    setSelectedEvaluations((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelected) {
      clearSelection();
      return;
    }
    setSelectedConversations(new Set(pagedConversations.map((conversation) => conversation.id)));
    setSelectedEvaluations(new Set(filteredEvaluations.map((evaluation) => evaluation.id)));
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (pendingDelete.kind === "conversation") {
        const id = pendingDelete.target.id;
        await api.deleteConversation(id);
        setConversations((items) => items.filter((item) => item.id !== id));
        setSelectedConversations((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      } else if (pendingDelete.kind === "evaluation") {
        const id = pendingDelete.target.id;
        await api.deleteEvaluation(id);
        setEvaluations((items) => items.filter((item) => item.id !== id));
        setSelectedEvaluations((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      } else {
        const { conversationIds, evaluationIds } = pendingDelete;
        if (conversationIds.length > 0 || evaluationIds.length > 0) {
          await api.deleteRecords(conversationIds, evaluationIds);
        }
        const conversationSet = new Set(conversationIds);
        const evaluationSet = new Set(evaluationIds);
        setConversations((items) => items.filter((item) => !conversationSet.has(item.id)));
        setEvaluations((items) => items.filter((item) => !evaluationSet.has(item.id)));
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
  if (pendingDelete) {
    if (pendingDelete.kind === "conversation") {
      pendingTitle = "删除这条对话记录？";
      pendingDescription = `「${pendingDelete.target.preview || pendingDelete.target.title || "未命名对话"}」的对话内容、题目和作答会一并删除，且无法恢复。`;
    } else if (pendingDelete.kind === "evaluation") {
      pendingTitle = "删除这份评估记录？";
      pendingDescription = `「${stackName(pendingDelete.target.tech_stack_id)} · ${scopeTextOf(pendingDelete.target)}」的评估结论与建议会一并删除，且无法恢复。`;
    } else {
      const conversationTotal = pendingDelete.conversationIds.length;
      const evaluationTotal = pendingDelete.evaluationIds.length;
      const total = conversationTotal + evaluationTotal;
      pendingTitle = pendingDelete.kind === "all" ? "清空全部学习记录？" : `删除选中的 ${total} 条记录？`;
      pendingDescription =
        pendingDelete.kind === "all"
          ? `将清空全部 ${total} 条学习记录（对话 ${conversationTotal} 条、评估 ${evaluationTotal} 条），删除后无法恢复。`
          : `将删除选中的 ${total} 条记录（对话 ${conversationTotal} 条、评估 ${evaluationTotal} 条），删除后无法恢复。`;
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-center gap-3">
        <NavIconTile icon={HistorySolid} tone="#0d9488" />
        <h1 className="text-xl font-semibold">学习记录</h1>
      </header>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <SectionTitle
              icon={MessagesSquare}
              title="对话历史"
              count={loading ? undefined : filteredConversations.length}
            />
            {keyword ? null : (
              <div className="relative flex items-center gap-1 text-xs text-slate-400">
              <button
                type="button"
                aria-label="按日期筛选学习记录"
                title="按日期筛选学习记录"
                className="flex h-7 items-center gap-1.5 rounded-lg px-1.5 transition hover:bg-white hover:text-slate-600"
                onClick={() => {
                  const input = dateInputRef.current;
                  if (!input) return;
                  if (typeof input.showPicker === "function") {
                    try {
                      input.showPicker();
                      return;
                    } catch {
                      // 某些环境不支持 showPicker，回退到点击输入框
                    }
                  }
                  input.focus();
                  input.click();
                }}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                <span className="tabular-nums">{dateFilter ? dateFilter.replace(/-/g, "/") : "选择日期"}</span>
              </button>
              <input
                ref={dateInputRef}
                type="date"
                value={dateFilter}
                aria-label="选择筛选日期"
                title="选择筛选日期"
                onChange={(event) => {
                  if (!event.target.value) return;
                  setDateFilter(event.target.value);
                  exitSelection();
                }}
                className="pointer-events-none absolute left-0 top-full h-px w-px opacity-0"
                tabIndex={-1}
              />
              {dateFilter ? (
                <button
                  type="button"
                  className="text-xs text-slate-400 hover:text-slate-700 hover:underline"
                  onClick={() => {
                    setDateFilter("");
                    exitSelection();
                  }}
                >
                  显示全部
                </button>
              ) : null}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  exitSelection();
                }}
                placeholder="搜索对话"
                aria-label="搜索对话"
                className="h-8 w-44 rounded-lg border border-slate-200 bg-white/80 pl-7 pr-7 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-slate-300"
              />
              {search ? (
                <button
                  type="button"
                  aria-label="清空搜索"
                  title="清空搜索"
                  className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  onClick={() => setSearch("")}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
            {!loading && totalCount > 0 && visibleCount > 0 ? (
            selecting ? (
              <div className="flex flex-wrap items-center gap-2">
                {visibleCount > 0 ? (
                  <Button variant="secondary" size="sm" onClick={toggleSelectAll}>
                    {allSelected ? "取消全选" : `全选（${visibleCount}）`}
                  </Button>
                ) : null}
                {selectedCount > 0 ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setDeleteError(null);
                      setPendingDelete({
                        kind: "selected",
                        conversationIds: selectedConversationIds,
                        evaluationIds: selectedEvaluationIds,
                      });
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
                      conversationIds: conversations.map((conversation) => conversation.id),
                      evaluationIds: evaluations.map((evaluation) => evaluation.id),
                    });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                  清空全部
                </Button>
                <Button variant="secondary" size="sm" onClick={exitSelection}>
                  完成
                </Button>
              </div>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setSelecting(true)}>
                选择
              </Button>
            )
          ) : null}
          </div>
        </div>
        {loading ? (
          <p className="text-sm text-slate-500">加载中…</p>
        ) : keyword && searching && searchResults === null ? (
          <p className="text-sm text-slate-500">搜索中…</p>
        ) : filteredConversations.length === 0 ? (
          keyword ? (
            <EmptyState title={`没有找到与「${keyword}」相关的对话`} />
          ) : conversations.length === 0 ? (
            <EmptyState title="还没有对话" />
          ) : (
            <EmptyState title={`${dateFilter} 没有对话记录`} />
          )
        ) : (
          <div className="space-y-4">
            {conversationGroups.map((group) => {
              const expanded = expandedGroups.has(group.key);
              const shown = expanded ? group.items : group.items.slice(0, 5);
              const hiddenCount = group.items.length - shown.length;
              return (
                <div key={group.key} className="space-y-1.5">
                  <div className="sticky top-0 z-10 flex items-center gap-2 bg-[#f3f6fd]/85 px-1 py-1.5 text-xs font-medium text-slate-500 backdrop-blur">
                    {dayLabel(group.key)}
                    <span className="font-normal text-slate-400">
                      {groupTotals.get(group.key) ?? group.items.length} 条
                    </span>
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-white/90 bg-white/85 shadow-[0_18px_36px_-30px_rgba(64,84,150,0.55)] backdrop-blur-[2px]">
                    {shown.map((conversation, index) => {
                      const stack = stackOf(conversation.tech_stack_id);
                      const practicing = conversation.status === "practicing";
                      const checked = selectedConversations.has(conversation.id);
                      return (
                        <div
                          key={conversation.id}
                          className={cn(
                            "group flex items-center gap-2.5 px-3.5 py-3 transition",
                            index > 0 && "border-t border-slate-100",
                            checked ? "bg-slate-50" : "hover:bg-slate-50/80",
                          )}
                        >
                          {selecting ? (
                            <input
                              type="checkbox"
                              checked={checked}
                              aria-label={`选择对话：${conversation.title || "未命名对话"}`}
                              className="h-4 w-4 shrink-0 cursor-pointer accent-slate-900"
                              onChange={() => toggleConversation(conversation.id)}
                            />
                          ) : null}
                          <Link
                            to={`/records/${conversation.id}`}
                            className="flex min-w-0 flex-1 items-center gap-3"
                          >
                            <TechIcon
                              name={stack?.name ?? `#${conversation.tech_stack_id}`}
                              icon={stack?.icon}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-2">
                                <p className="truncate text-sm font-semibold text-slate-900">
                                  {conversation.title || "未命名对话"}
                                </p>
                                <span className="ml-auto shrink-0 text-[11px] tabular-nums text-slate-400">
                                  {formatListTime(conversation.created_at)}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-2">
                                <p className="min-w-0 flex-1 truncate text-xs text-slate-500">
                                  {conversation.preview || "还没有对话内容"}
                                </p>
                                <Badge
                                  tone={practicing ? "info" : "warning"}
                                  className="shrink-0 px-2 py-0 text-[10px]"
                                >
                                  {practicing ? "练习中" : "待确认"}
                                </Badge>
                              </div>
                            </div>
                          </Link>
                          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 max-sm:opacity-100">
                            <button
                              type="button"
                              aria-label="进入视频通话"
                              title="视频通话"
                              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-sky-50 hover:text-sky-600"
                              onClick={() =>
                                navigate(`/conversations/${conversation.id}`, {
                                  state: { autoCall: true, camera: true, from: "/records" },
                                })
                              }
                            >
                              <Video className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label="删除对话记录"
                              title="删除对话记录"
                              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                              onClick={() => {
                                setDeleteError(null);
                                setPendingDelete({ kind: "conversation", target: conversation });
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          <Link
                            to={`/records/${conversation.id}`}
                            aria-label="查看记录"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-300 transition group-hover:bg-slate-900 group-hover:text-white"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </Link>
                        </div>
                      );
                    })}
                    {hiddenCount > 0 ? (
                      <button
                        type="button"
                        className="w-full border-t border-slate-100 py-2 text-center text-xs text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
                        onClick={() =>
                          setExpandedGroups((current) => {
                            const next = new Set(current);
                            next.add(group.key);
                            return next;
                          })
                        }
                      >
                        展开本组其余 {hiddenCount} 条
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
            {remainingConversations > 0 ? (
              <button
                type="button"
                className="mx-auto block rounded-full border border-slate-200 bg-white/80 px-4 py-1.5 text-xs text-slate-600 transition hover:bg-white hover:text-slate-900"
                onClick={() => setVisibleLimit((value) => value + 20)}
              >
                加载更多（还有 {remainingConversations} 条）
              </button>
            ) : null}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <SectionTitle
          icon={ClipboardCheck}
          title="评估记录"
          count={loading ? undefined : filteredEvaluations.length}
        />
        {loading ? (
          <p className="text-sm text-slate-500">加载中…</p>
        ) : filteredEvaluations.length === 0 ? (
          evaluations.length === 0 ? (
            <EmptyState title="还没有评估" />
          ) : (
            <EmptyState title={`${dateFilter} 没有评估记录`} />
          )
        ) : (
          filteredEvaluations.map((evaluation) => {
            const stack = stackOf(evaluation.tech_stack_id);
            const scopeText = scopeTextOf(evaluation);
            const tone =
              LABEL_TONES.find((item) => evaluation.total >= item.min) ?? LABEL_TONES[2];
            const checked = selectedEvaluations.has(evaluation.id);
            return (
              <Card
                key={evaluation.id}
                className={cn(
                  "group overflow-hidden p-0",
                  checked && "ring-2 ring-slate-900/10",
                )}
              >
                <div className="flex items-start gap-4 p-5">
                  {selecting ? (
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`选择评估：${stackName(evaluation.tech_stack_id)} · ${scopeText}`}
                      className="mt-2 h-4 w-4 shrink-0 cursor-pointer accent-slate-900"
                      onChange={() => toggleEvaluation(evaluation.id)}
                    />
                  ) : null}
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
                  {pendingTitle}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">{pendingDescription}</p>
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
                {pendingDelete.kind === "all" ? "清空" : "删除"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
