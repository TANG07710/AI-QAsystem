import {
  ArrowLeft,
  ChevronRight,
  Layers,
  Loader2,
  Mic,
  Pin,
  Search,
  Send,
  Sparkles,
  Square,
  Video,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { UserAvatar } from "../components/user-avatar";
import { VoiceBars } from "../components/voice-bars";
import { Badge } from "../components/ui";
import {
  api,
  currentUser,
  streamEvents,
  type Conversation,
  type ConversationDetail,
  type CurrentUser,
  type TechStack,
} from "../lib/api";
import { cn } from "../lib/cn";
import { LiveListener } from "../lib/live-mic";
import { transcribe } from "../lib/speech";

const NOT_COVERED = "【资料未覆盖】";
const COLLAPSED_KEY = "yaya.recordFoldersCollapsed";

function readCollapsed(): Set<number> {
  try {
    const raw = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
    if (!Array.isArray(raw)) return new Set();
    return new Set(raw.filter((item): item is number => typeof item === "number"));
  } catch {
    return new Set();
  }
}

function MessageBubble({
  role,
  content,
  user,
}: {
  role: string;
  content: string;
  user: CurrentUser | null;
}) {
  const assistant = role === "assistant";
  const uncovered = assistant && content.startsWith(NOT_COVERED);
  const text = uncovered ? content.slice(NOT_COVERED.length).trimStart() : content;
  return (
    <div className={cn("flex items-start gap-2.5", assistant ? "justify-start" : "justify-end")}>
      {assistant ? (
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-100 to-violet-100 text-sky-600 ring-1 ring-slate-200/70">
          <Sparkles className="h-4 w-4" />
        </span>
      ) : null}
      <div
        className={cn(
          "max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
          assistant
            ? "rounded-bl-md bg-white text-slate-700 ring-1 ring-slate-200"
            : "rounded-br-md bg-slate-900 text-white",
        )}
      >
        {uncovered ? (
          <p className="mb-1 text-xs font-medium text-amber-600">此回答未基于你的资料</p>
        ) : null}
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </div>
      {assistant ? null : <UserAvatar user={user} className="mt-0.5 h-7 w-7 text-[11px]" />}
    </div>
  );
}

function ConversationRow({
  conversation,
  stack,
  active,
  pinning,
  showStackIcon,
  onTogglePin,
}: {
  conversation: Conversation;
  stack: TechStack | undefined;
  active: boolean;
  pinning: boolean;
  showStackIcon?: boolean;
  onTogglePin: (conversation: Conversation) => void;
}) {
  const title = conversation.title || `${stack?.name ?? "未命名"} 对话`;
  return (
    <div
      className={cn(
        "group relative flex items-center rounded-xl transition",
        active
          ? "bg-sky-50/90 text-slate-900 ring-1 ring-sky-100 shadow-[0_8px_18px_-16px_rgba(56,127,185,0.55)]"
          : "text-slate-600 hover:bg-white hover:text-slate-900",
      )}
    >
      <Link
        to={`/records/${conversation.id}`}
        title={conversation.preview || title}
        aria-current={active ? "page" : undefined}
        className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2.5 pr-9 text-[13px] font-medium"
      >
        {showStackIcon && stack ? (
          <TechIcon name={stack.name} icon={stack.icon} size="xs" />
        ) : null}
        <span className="truncate">{title}</span>
      </Link>
      <button
        type="button"
        aria-label={conversation.pinned ? "取消置顶" : "置顶对话"}
        title={conversation.pinned ? "取消置顶" : "置顶对话"}
        disabled={pinning}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onTogglePin(conversation);
        }}
        className={cn(
          "absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-lg transition disabled:opacity-50",
          active
            ? "text-sky-600/80 hover:bg-white hover:text-sky-700"
            : "text-slate-400 hover:bg-slate-100 hover:text-slate-700",
          conversation.pinned
            ? "opacity-100"
            : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        )}
      >
        {pinning ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Pin className={cn("h-3.5 w-3.5", conversation.pinned && "fill-current")} />
        )}
      </button>
    </div>
  );
}

export function RecordDetailPage() {
  const { conversationId } = useParams();
  const id = Number(conversationId);
  const location = useLocation();
  const navigate = useNavigate();

  const [stacks, setStacks] = useState<TechStack[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [sidebarLoading, setSidebarLoading] = useState(true);
  const [sidebarError, setSidebarError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState("");
  const [streamText, setStreamText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Conversation[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<number>>(readCollapsed);
  const [pinningId, setPinningId] = useState<number | null>(null);
  const [dictationState, setDictationState] = useState<
    "idle" | "starting" | "recording" | "transcribing"
  >("idle");
  const [liveText, setLiveText] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const pageMountedRef = useRef(true);
  const detailSeqRef = useRef(0);
  const hintRef = useRef("");
  const dictationListenerRef = useRef<LiveListener | null>(null);
  const dictationActiveRef = useRef(false);
  const dictationSeqRef = useRef(0);
  const dictationPartialBusyRef = useRef(false);
  const dictationPendingPartialRef = useRef<{ blob: Blob; seq: number } | null>(null);
  const dictationChainRef = useRef<Promise<void>>(Promise.resolve());
  const dictationGotTextRef = useRef(false);
  const dictationErrorRef = useRef(false);

  const loadSidebar = useCallback(async () => {
    try {
      const [stackList, conversationList] = await Promise.all([
        api.listStacks(),
        api.listConversations(),
      ]);
      setStacks(stackList);
      setConversations(conversationList);
      setSidebarError(null);
    } catch (exc) {
      setSidebarError(exc instanceof Error ? exc.message : "加载对话历史失败");
    } finally {
      setSidebarLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async () => {
    const seq = detailSeqRef.current;
    try {
      const data = await api.getConversation(id);
      if (seq !== detailSeqRef.current) return;
      setDetail(data);
      setError(null);
    } catch (exc) {
      if (seq !== detailSeqRef.current) return;
      setError(exc instanceof Error ? exc.message : "加载失败");
    } finally {
      if (seq === detailSeqRef.current) setDetailLoading(false);
    }
  }, [id]);

  useEffect(() => {
    pageMountedRef.current = true;
    return () => {
      pageMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    void loadSidebar();
  }, [loadSidebar]);

  useEffect(() => {
    const seq = ++detailSeqRef.current;
    setDetail(null);
    setDetailLoading(true);
    setError(null);
    setInput("");
    setPending("");
    setStreamText("");
    setBusy(false);
    setDictationState("idle");
    setLiveText("");
    if (Number.isFinite(id) && id > 0) {
      void loadDetail();
    } else {
      setDetailLoading(false);
      setError("对话不存在");
    }
    return () => {
      if (seq === detailSeqRef.current) detailSeqRef.current += 1;
      dictationActiveRef.current = false;
      dictationListenerRef.current?.stop();
      dictationListenerRef.current = null;
      abortRef.current?.abort();
    };
  }, [id, loadDetail]);

  useEffect(() => {
    void currentUser().then(setUser).catch(() => {});
  }, []);

  useEffect(() => {
    const element = composerRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`;
  }, [input]);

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
        if (!cancelled) {
          setSearchResults(list);
          setSidebarError(null);
        }
      } catch (exc) {
        if (!cancelled) {
          setSearchResults([]);
          setSidebarError(exc instanceof Error ? exc.message : "搜索失败");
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

  const messages = detail?.messages.filter((message) => message.kind === "text") ?? [];
  const currentConversation = conversations.find((item) => item.id === id);
  const currentStackId = detail?.conversation.tech_stack_id ?? currentConversation?.tech_stack_id;
  const currentStack = stacks.find((stack) => stack.id === currentStackId);
  const headerTitle = detail?.conversation.title || currentConversation?.title || "对话记录";
  hintRef.current = currentStack?.name ?? detail?.conversation.title ?? "";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamText, pending, id]);

  function goBack() {
    if (location.key && location.key !== "default") navigate(-1);
    else navigate("/records");
  }

  function toggleFolder(stackId: number) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(stackId)) next.delete(stackId);
      else next.add(stackId);
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // 本地存储不可用时仅影响折叠状态记忆。
      }
      return next;
    });
  }

  async function togglePin(conversation: Conversation) {
    if (pinningId !== null) return;
    setPinningId(conversation.id);
    try {
      const updated = await api.setConversationPinned(conversation.id, !conversation.pinned);
      const apply = (items: Conversation[]) =>
        items.map((item) =>
          item.id === updated.id ? { ...item, pinned: updated.pinned } : item,
        );
      setConversations(apply);
      setSearchResults((items) => (items ? apply(items) : items));
      setDetail((current) =>
        current && current.conversation.id === updated.id
          ? {
              ...current,
              conversation: { ...current.conversation, pinned: updated.pinned },
            }
          : current,
      );
      setSidebarError(null);
    } catch (exc) {
      setSidebarError(exc instanceof Error ? exc.message : "置顶失败");
    } finally {
      setPinningId(null);
    }
  }

  function refreshListsAfterReply() {
    window.setTimeout(() => {
      if (!pageMountedRef.current) return;
      void loadDetail();
      void loadSidebar();
    }, 1400);
    window.setTimeout(() => {
      if (!pageMountedRef.current) return;
      void loadSidebar();
    }, 3600);
  }

  async function send() {
    const content = input.trim();
    if (!content || busy || dictationState !== "idle" || !detail) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setInput("");
    setPending(content);
    setStreamText("");
    setBusy(true);
    setError(null);
    try {
      await streamEvents(
        `/api/conversations/${id}/chat`,
        { content },
        (delta) => setStreamText((text) => text + delta),
        controller.signal,
      );
      await loadDetail();
      refreshListsAfterReply();
    } catch (exc) {
      if (controller.signal.aborted) return;
      setInput((current) => current || content);
      setError(exc instanceof Error ? `${exc.message}，请稍后再试` : "发送失败，请稍后再试");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setPending("");
        setStreamText("");
        setBusy(false);
      }
    }
  }

  function appendDictation(text: string) {
    setInput((current) => {
      const trimmed = current.replace(/\s+$/, "");
      if (!trimmed) return text;
      const needsSpace = /[A-Za-z0-9]$/.test(trimmed) && /^[A-Za-z0-9]/.test(text);
      return `${trimmed}${needsSpace ? " " : ""}${text}`;
    });
  }

  async function runDictationPartial(blob: Blob, seq: number) {
    dictationPartialBusyRef.current = true;
    try {
      const text = (await transcribe(blob, hintRef.current)).trim();
      if (text && dictationActiveRef.current && seq === dictationSeqRef.current) {
        setLiveText(text);
      }
    } catch {
      // 临时识别失败不影响正式结果。
    } finally {
      dictationPartialBusyRef.current = false;
      const pendingPartial = dictationPendingPartialRef.current;
      dictationPendingPartialRef.current = null;
      if (pendingPartial && dictationActiveRef.current) {
        void runDictationPartial(pendingPartial.blob, pendingPartial.seq);
      }
    }
  }

  function handleDictationPartial(blob: Blob) {
    if (!dictationActiveRef.current) return;
    const seq = dictationSeqRef.current;
    if (dictationPartialBusyRef.current) {
      dictationPendingPartialRef.current = { blob, seq };
      return;
    }
    void runDictationPartial(blob, seq);
  }

  function handleDictationUtterance(blob: Blob) {
    const seq = dictationSeqRef.current;
    dictationChainRef.current = dictationChainRef.current.then(async () => {
      try {
        const text = (await transcribe(blob, hintRef.current)).trim();
        if (!text || !pageMountedRef.current) return;
        dictationGotTextRef.current = true;
        appendDictation(text);
        if (seq === dictationSeqRef.current) setLiveText("");
      } catch (exc) {
        if (pageMountedRef.current && !(exc instanceof DOMException && exc.name === "AbortError")) {
          dictationErrorRef.current = true;
          setError(exc instanceof Error ? exc.message : "语音识别失败，请重试");
        }
      }
    });
  }

  async function startDictationStream() {
    if (dictationState !== "idle") return;
    setDictationState("starting");
    setError(null);
    setLiveText("");
    dictationActiveRef.current = false;
    dictationSeqRef.current += 1;
    dictationPendingPartialRef.current = null;
    dictationGotTextRef.current = false;
    dictationErrorRef.current = false;
    dictationChainRef.current = Promise.resolve();
    const listener = new LiveListener({
      onSpeechStart: () => {
        dictationSeqRef.current += 1;
        dictationPendingPartialRef.current = null;
        setLiveText("");
      },
      onPartial: (blob) => handleDictationPartial(blob),
      onUtterance: (blob) => handleDictationUtterance(blob),
    });
    try {
      await listener.start();
      if (!pageMountedRef.current) {
        listener.stop();
        return;
      }
      dictationListenerRef.current = listener;
      dictationActiveRef.current = true;
      setDictationState("recording");
    } catch (exc) {
      listener.stop();
      if (!pageMountedRef.current) return;
      dictationListenerRef.current = null;
      setDictationState("idle");
      const denied = exc instanceof DOMException && exc.name === "NotAllowedError";
      setError(
        denied
          ? "麦克风未授权，请在地址栏允许麦克风后重试"
          : exc instanceof Error
            ? exc.message
            : "麦克风不可用，可以继续用文字输入",
      );
    }
  }

  async function stopDictationStream() {
    const listener = dictationListenerRef.current;
    dictationListenerRef.current = null;
    dictationActiveRef.current = false;
    dictationPendingPartialRef.current = null;
    setDictationState("transcribing");
    listener?.flush();
    listener?.stop();
    setLiveText("");
    await dictationChainRef.current;
    if (!pageMountedRef.current) return;
    if (!dictationGotTextRef.current && !dictationErrorRef.current) {
      setError("没有听清，请再说一次");
    }
    setDictationState("idle");
  }

  async function toggleDictation() {
    if (dictationState === "recording") {
      await stopDictationStream();
      return;
    }
    if (dictationState !== "idle") return;
    await startDictationStream();
  }

  const keyword = search.trim();
  const visibleConversations = keyword ? (searchResults ?? []) : conversations;
  const stackMap = new Map(stacks.map((stack) => [stack.id, stack]));
  const pinnedConversations = visibleConversations.filter((conversation) => conversation.pinned);
  const unpinnedConversations = visibleConversations.filter((conversation) => !conversation.pinned);
  const folderGroups: { stackId: number; stack: TechStack | undefined; items: Conversation[] }[] = [];
  const groupIndex = new Map<number, number>();
  for (const conversation of unpinnedConversations) {
    const existing = groupIndex.get(conversation.tech_stack_id);
    if (existing !== undefined) {
      folderGroups[existing].items.push(conversation);
    } else {
      groupIndex.set(conversation.tech_stack_id, folderGroups.length);
      folderGroups.push({
        stackId: conversation.tech_stack_id,
        stack: stackMap.get(conversation.tech_stack_id),
        items: [conversation],
      });
    }
  }
  const stackOrder = new Map(stacks.map((stack, index) => [stack.id, index]));
  folderGroups.sort(
    (a, b) => (stackOrder.get(a.stackId) ?? Number.MAX_SAFE_INTEGER) - (stackOrder.get(b.stackId) ?? Number.MAX_SAFE_INTEGER),
  );

  const busyHint = busy
    ? "猫猫老师正在回复…"
    : dictationState === "starting"
      ? "正在打开麦克风…"
      : dictationState === "recording"
        ? "正在实时转文字，说完点停止结束"
        : dictationState === "transcribing"
          ? "正在识别语音…"
          : "";

  return (
    <div className="flex h-screen overflow-hidden text-slate-900">
      <aside className="flex w-[310px] shrink-0 flex-col border-r border-slate-200/70 bg-white/75 backdrop-blur-xl max-lg:w-[270px] max-sm:w-[230px]">
        <div className="flex items-center gap-2 px-3 pb-2 pt-4">
          <button
            type="button"
            aria-label="返回上一页"
            title="返回上一页"
            onClick={goBack}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-white hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">对话历史</p>
          </div>
        </div>

        <div className="px-3 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索对话"
              aria-label="搜索对话"
              className="h-9 w-full rounded-xl border border-slate-200/80 bg-white/80 pl-8 pr-8 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-slate-300 focus:bg-white"
            />
            {search ? (
              <button
                type="button"
                aria-label="清空搜索"
                title="清空搜索"
                className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                onClick={() => setSearch("")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 pb-4">
          {sidebarError ? <p className="px-2 pb-2 text-xs text-rose-600">{sidebarError}</p> : null}
          {sidebarLoading ? (
            <p className="px-2 py-3 text-xs text-slate-400">加载中…</p>
          ) : keyword && searching && searchResults === null ? (
            <p className="px-2 py-3 text-xs text-slate-400">搜索中…</p>
          ) : visibleConversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-400">
              {keyword ? `没有找到与「${keyword}」相关的对话` : "还没有对话"}
            </p>
          ) : (
            <div className="space-y-3">
              {pinnedConversations.length > 0 ? (
                <section>
                  <p className="px-2 pb-1 pt-1 text-[11px] font-medium text-slate-400">置顶</p>
                  <div className="space-y-0.5">
                    {pinnedConversations.map((conversation) => (
                      <ConversationRow
                        key={conversation.id}
                        conversation={conversation}
                        stack={stackMap.get(conversation.tech_stack_id)}
                        active={conversation.id === id}
                        pinning={pinningId === conversation.id}
                        showStackIcon
                        onTogglePin={(item) => void togglePin(item)}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {folderGroups.length > 0 ? (
                <div className="space-y-1">
                  {folderGroups.map((group) => {
                    const isCollapsed = collapsed.has(group.stackId);
                    const stackName = group.stack?.name ?? `技术栈 #${group.stackId}`;
                    return (
                      <section key={group.stackId}>
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleFolder(group.stackId)}
                          className="flex w-full items-center gap-1.5 rounded-xl px-2 py-2 text-left text-[13px] font-medium text-slate-500 transition hover:bg-white/80 hover:text-slate-900"
                        >
                          <ChevronRight
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform",
                              !isCollapsed && "rotate-90",
                            )}
                          />
                          <TechIcon
                            name={stackName}
                            icon={group.stack?.icon}
                            size="xs"
                          />
                          <span className="min-w-0 flex-1 truncate">{stackName}</span>
                          <span className="text-[11px] font-normal tabular-nums text-slate-400">
                            {group.items.length}
                          </span>
                        </button>
                        {!isCollapsed ? (
                          <div className="space-y-0.5 pl-3">
                            {group.items.map((conversation) => (
                              <ConversationRow
                                key={conversation.id}
                                conversation={conversation}
                                stack={group.stack}
                                active={conversation.id === id}
                                pinning={pinningId === conversation.id}
                                onTogglePin={(item) => void togglePin(item)}
                              />
                            ))}
                          </div>
                        ) : null}
                      </section>
                    );
                  })}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col bg-[#f7f9fd]/60">
        <header className="flex items-center gap-3 border-b border-slate-200/60 bg-white/55 px-5 py-4 backdrop-blur lg:px-8">
          <TechIcon name={currentStack?.name ?? "?"} icon={currentStack?.icon} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold text-slate-900">{headerTitle}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3.5 w-3.5" />
                {currentStack?.name ?? "技术栈"}
              </span>
              <span>·</span>
              <span>{messages.length} 条文字消息</span>
              {detail?.conversation.status === "scoping" ? (
                <Badge tone="warning" className="px-2 py-0 text-[10px]">
                  待确认
                </Badge>
              ) : detail ? (
                <Badge tone="info" className="gap-1 px-2 py-0 text-[10px]">
                  <Sparkles className="h-3 w-3" />
                  对话复习
                </Badge>
              ) : null}
            </div>
          </div>
        </header>

        {error ? <p className="px-5 pt-3 text-sm text-rose-600 lg:px-8">{error}</p> : null}

        <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 lg:px-8">
          {detailLoading ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载对话…
            </div>
          ) : detail ? (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
              {messages.length === 0 && !pending && !busy ? (
                <p className="py-10 text-center text-sm text-slate-400">这段记录还没有文字对话</p>
              ) : null}
              {messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  role={message.role}
                  content={message.content}
                  user={user}
                />
              ))}
              {pending ? <MessageBubble role="user" content={pending} user={user} /> : null}
              {busy ? (
                <div className="flex gap-2.5">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-100 to-violet-100 text-sky-600 ring-1 ring-slate-200/70">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="max-w-[82%] rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-sm leading-relaxed text-slate-700 ring-1 ring-slate-200">
                    {streamText ? (
                      <p className="whitespace-pre-wrap break-words">{streamText}</p>
                    ) : (
                      <p className="flex items-center gap-1.5 text-slate-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        正在组织回答…
                      </p>
                    )}
                  </div>
                </div>
              ) : null}
              <div ref={bottomRef} />
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-slate-400">对话不存在或已被删除</p>
          )}
        </div>

        <div className="border-t border-slate-200/60 bg-white/55 px-4 py-3 backdrop-blur sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-3xl rounded-[24px] border border-slate-200 bg-white px-4 py-3 shadow-[0_18px_40px_-28px_rgba(64,84,150,0.55)]">
            <textarea
              ref={composerRef}
              rows={1}
              value={input}
              placeholder="继续和猫猫老师聊聊…"
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }}
              className="max-h-[180px] w-full resize-none bg-transparent text-[15px] leading-6 text-slate-800 outline-none placeholder:text-slate-400"
            />
            {dictationState === "recording" && liveText ? (
              <p className="mt-1 line-clamp-2 text-[15px] leading-6 text-slate-400">{liveText}</p>
            ) : null}
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-xs text-slate-400">
                {dictationState === "recording" ? <VoiceBars className="shrink-0" /> : null}
                {busyHint ? <span className="truncate">{busyHint}</span> : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  aria-label={dictationState === "recording" ? "结束录音并转文字" : "语音转文字"}
                  title={dictationState === "recording" ? "结束录音并转文字" : "语音转文字"}
                  disabled={
                    !detail ||
                    busy ||
                    dictationState === "starting" ||
                    dictationState === "transcribing"
                  }
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-60",
                    dictationState === "recording"
                      ? "bg-rose-500 text-white shadow-sm shadow-rose-500/30 hover:bg-rose-600"
                      : dictationState !== "idle"
                        ? "bg-sky-50 text-sky-600 ring-1 ring-sky-200"
                        : "text-slate-400 hover:bg-slate-100 hover:text-slate-700",
                  )}
                  onClick={() => void toggleDictation()}
                >
                  {dictationState === "starting" || dictationState === "transcribing" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : dictationState === "recording" ? (
                    <Square className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label="进入视频通话"
                  title="视频通话"
                  disabled={!detail || busy || dictationState !== "idle"}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60"
                  onClick={() =>
                    navigate(`/conversations/${id}`, {
                      state: { autoCall: true, camera: true, from: location.pathname },
                    })
                  }
                >
                  <Video className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="发送"
                  title="发送"
                  disabled={!input.trim() || busy || dictationState !== "idle" || !detail}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-700 disabled:bg-slate-200 disabled:text-slate-400"
                  onClick={() => void send()}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
