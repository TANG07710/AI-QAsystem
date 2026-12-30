import {
  ArrowLeft,
  ChevronRight,
  Layers,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  Mic,
  MoreHorizontal,
  Pencil,
  Pin,
  Search,
  Send,
  Share2,
  Sparkles,
  Square,
  Trash2,
  Video,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { QuizCard, splitQuiz, type ParsedQuiz } from "../components/quiz-card";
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
  quiz = null,
  interactive = false,
  busy = false,
  onAnswer,
}: {
  role: string;
  content: string;
  user: CurrentUser | null;
  quiz?: ParsedQuiz | null;
  interactive?: boolean;
  busy?: boolean;
  onAnswer?: (text: string) => void;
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
        {text ? <p className="whitespace-pre-wrap break-words">{text}</p> : null}
        {quiz && onAnswer ? (
          <div className={cn(text && "mt-2")}>
            <QuizCard quiz={quiz} interactive={interactive} busy={busy} onAnswer={onAnswer} />
          </div>
        ) : null}
      </div>
      {assistant ? null : <UserAvatar user={user} className="mt-0.5 h-7 w-7 text-[11px]" />}
    </div>
  );
}

function MenuItem({
  icon: Icon,
  label,
  danger,
  muted,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  danger?: boolean;
  muted?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition",
        danger
          ? "text-rose-600 hover:bg-rose-50"
          : muted
            ? "text-slate-400 hover:bg-slate-50"
            : "text-slate-700 hover:bg-slate-100",
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </button>
  );
}

function ConversationRow({
  conversation,
  stack,
  active,
  busy,
  showStackIcon,
  editing,
  editTitle,
  onEditTitleChange,
  onFinishEdit,
  onOpenMenu,
}: {
  conversation: Conversation;
  stack: TechStack | undefined;
  active: boolean;
  busy: boolean;
  showStackIcon?: boolean;
  editing: boolean;
  editTitle: string;
  onEditTitleChange: (value: string) => void;
  onFinishEdit: (save: boolean) => void;
  onOpenMenu: (event: ReactMouseEvent<HTMLButtonElement>, conversation: Conversation) => void;
}) {
  const title = conversation.title || `${stack?.name ?? "未命名"} 对话`;
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  return (
    <div
      className={cn(
        "group relative flex items-center rounded-xl transition",
        active
          ? "bg-sky-50/90 text-slate-900 ring-1 ring-sky-100 shadow-[0_8px_18px_-16px_rgba(56,127,185,0.55)]"
          : "text-slate-600 hover:bg-white hover:text-slate-900",
      )}
    >
      {editing ? (
        <input
          ref={inputRef}
          value={editTitle}
          aria-label="重命名对话"
          onChange={(event) => onEditTitleChange(event.target.value)}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onFinishEdit(true);
            } else if (event.key === "Escape") {
              event.preventDefault();
              onFinishEdit(false);
            }
          }}
          onBlur={() => onFinishEdit(true)}
          className="m-1 min-w-0 flex-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[13px] font-medium text-slate-900 outline-none ring-2 ring-sky-100"
        />
      ) : (
        <Link
          to={`/records/${conversation.id}`}
          title={conversation.preview || title}
          aria-current={active ? "page" : undefined}
          className="flex min-w-0 flex-1 items-center gap-2 py-2 pl-2.5 pr-16 text-[13px] font-medium"
        >
          {showStackIcon && stack ? (
            <TechIcon name={stack.name} icon={stack.icon} size="xs" />
          ) : null}
          <span className="truncate">{title}</span>
        </Link>
      )}
      {!editing ? (
        <div
          className={cn(
            "absolute right-1 flex items-center gap-0.5 transition",
            active ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 max-sm:opacity-100",
          )}
        >
          {conversation.pinned ? (
            <Pin
              className={cn(
                "h-3.5 w-3.5",
                active ? "fill-current text-sky-600/80" : "text-slate-400",
              )}
            />
          ) : null}
          {conversation.locked ? (
            <Lock
              className={cn("h-3.5 w-3.5", active ? "text-sky-600/80" : "text-slate-400")}
            />
          ) : null}
          <button
            type="button"
            aria-label="更多操作"
            title="更多操作"
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onOpenMenu(event, conversation);
            }}
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-lg transition disabled:opacity-50",
              active
                ? "text-slate-500 hover:bg-white hover:text-slate-900"
                : "text-slate-400 hover:bg-slate-100 hover:text-slate-700",
            )}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <MoreHorizontal className="h-4 w-4" />
            )}
          </button>
        </div>
      ) : null}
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
  const [lockingId, setLockingId] = useState<number | null>(null);
  const [menu, setMenu] = useState<{
    conversation: Conversation;
    top: number;
    left: number;
  } | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [dictationState, setDictationState] = useState<
    "idle" | "starting" | "recording" | "transcribing"
  >("idle");
  const [liveText, setLiveText] = useState("");

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const pageMountedRef = useRef(true);
  const detailSeqRef = useRef(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const renameDoneRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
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
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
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
    setMenu(null);
    setRenamingId(null);
    setPendingDelete(null);
    setDeleteError(null);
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

  useEffect(() => {
    if (!menu) return;
    const handlePointer = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    const close = () => setMenu(null);
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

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

  function showToast(message: string) {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1800);
  }

  function openConversationMenu(
    event: ReactMouseEvent<HTMLButtonElement>,
    conversation: Conversation,
  ) {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const menuWidth = 196;
    const menuHeight = 286;
    let left = rect.right - menuWidth;
    left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));
    let top = rect.bottom + 6;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuHeight - 6);
    }
    setMenu({ conversation, top, left });
  }

  function startRename(conversation: Conversation) {
    setMenu(null);
    if (conversation.locked) {
      showToast("对话已锁定，请先解锁");
      return;
    }
    renameDoneRef.current = false;
    setRenamingId(conversation.id);
    setRenameTitle(conversation.title || "");
  }

  function finishRename(conversation: Conversation, save: boolean) {
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    setRenamingId((current) => (current === conversation.id ? null : current));
    const title = renameTitle.trim();
    if (!save || !title || title === conversation.title) return;
    void renameConversation(conversation, title);
  }

  async function renameConversation(conversation: Conversation, title: string) {
    try {
      const updated = await api.renameConversation(conversation.id, title);
      const apply = (items: Conversation[]) =>
        items.map((item) =>
          item.id === updated.id ? { ...item, title: updated.title } : item,
        );
      setConversations(apply);
      setSearchResults((items) => (items ? apply(items) : items));
      setDetail((current) =>
        current && current.conversation.id === updated.id
          ? {
              ...current,
              conversation: { ...current.conversation, title: updated.title },
            }
          : current,
      );
      setSidebarError(null);
      showToast("已重命名");
    } catch (exc) {
      showToast(exc instanceof Error ? exc.message : "重命名失败");
    }
  }

  async function toggleLock(conversation: Conversation) {
    if (lockingId !== null) return;
    setMenu(null);
    setLockingId(conversation.id);
    try {
      const updated = await api.setConversationLocked(conversation.id, !conversation.locked);
      const apply = (items: Conversation[]) =>
        items.map((item) =>
          item.id === updated.id ? { ...item, locked: updated.locked } : item,
        );
      setConversations(apply);
      setSearchResults((items) => (items ? apply(items) : items));
      setDetail((current) =>
        current && current.conversation.id === updated.id
          ? {
              ...current,
              conversation: { ...current.conversation, locked: updated.locked },
            }
          : current,
      );
      setSidebarError(null);
      showToast(updated.locked ? "对话已锁定" : "已取消锁定");
    } catch (exc) {
      showToast(exc instanceof Error ? exc.message : "锁定失败");
    } finally {
      setLockingId(null);
    }
  }

  async function copyConversationLink(conversation: Conversation) {
    setMenu(null);
    const url = `${window.location.origin}/records/${conversation.id}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("链接已复制");
    } catch {
      showToast("复制失败");
    }
  }

  async function shareConversation(conversation: Conversation) {
    setMenu(null);
    const url = `${window.location.origin}/records/${conversation.id}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: conversation.title || "对话记录", url });
        return;
      } catch (exc) {
        if (exc instanceof DOMException && exc.name === "AbortError") return;
      }
    }
    await copyConversationLink(conversation);
  }

  function requestDelete(conversation: Conversation) {
    setMenu(null);
    if (conversation.locked) {
      showToast("对话已锁定，请先解锁后再删除");
      return;
    }
    setDeleteError(null);
    setPendingDelete(conversation);
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const targetId = pendingDelete.id;
      await api.deleteConversation(targetId);
      const remaining = conversations.filter((item) => item.id !== targetId);
      setConversations(remaining);
      setSearchResults((items) =>
        items ? items.filter((item) => item.id !== targetId) : items,
      );
      setPendingDelete(null);
      if (id === targetId) {
        const next = remaining[0];
        if (next) navigate(`/records/${next.id}`, { replace: true });
        else navigate("/records", { replace: true });
      }
    } catch (exc) {
      setDeleteError(exc instanceof Error ? exc.message : "删除失败");
    } finally {
      setDeleting(false);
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

  async function send(override?: string) {
    const content = (override ?? input).trim();
    if (!content || busy || dictationState !== "idle" || !detail) return;
    const controller = new AbortController();
    abortRef.current = controller;
    if (override === undefined) setInput("");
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
      if (override === undefined) setInput((current) => current || content);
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
                        busy={
                          pinningId === conversation.id || lockingId === conversation.id
                        }
                        showStackIcon
                        editing={renamingId === conversation.id}
                        editTitle={renameTitle}
                        onEditTitleChange={setRenameTitle}
                        onFinishEdit={(save) => finishRename(conversation, save)}
                        onOpenMenu={openConversationMenu}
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
                                busy={
                                  pinningId === conversation.id ||
                                  lockingId === conversation.id
                                }
                                editing={renamingId === conversation.id}
                                editTitle={renameTitle}
                                onEditTitleChange={setRenameTitle}
                                onFinishEdit={(save) => finishRename(conversation, save)}
                                onOpenMenu={openConversationMenu}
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
              {detail?.conversation.locked ? (
                <span className="inline-flex items-center gap-1">
                  <Lock className="h-3 w-3" />
                  已锁定
                </span>
              ) : null}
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
              {messages.map((message, index) => {
                const parsed =
                  message.role === "assistant"
                    ? splitQuiz(message.content)
                    : { body: message.content, quiz: null };
                const interactive =
                  message.role === "assistant" &&
                  index === messages.length - 1 &&
                  !busy &&
                  !pending;
                return (
                  <MessageBubble
                    key={message.id}
                    role={message.role}
                    content={parsed.body}
                    quiz={parsed.quiz}
                    interactive={interactive}
                    busy={busy}
                    onAnswer={(text) => void send(text)}
                    user={user}
                  />
                );
              })}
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

      {menu
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              className="fixed z-[70] w-[196px] rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-[0_20px_45px_-18px_rgba(64,84,150,0.45)]"
              style={{ top: menu.top, left: menu.left }}
            >
              <MenuItem
                icon={Pin}
                label={menu.conversation.pinned ? "取消置顶" : "置顶"}
                onClick={() => {
                  setMenu(null);
                  void togglePin(menu.conversation);
                }}
              />
              <MenuItem
                icon={Pencil}
                label="重命名"
                muted={menu.conversation.locked}
                onClick={() => startRename(menu.conversation)}
              />
              <MenuItem
                icon={Share2}
                label="分享"
                onClick={() => void shareConversation(menu.conversation)}
              />
              <MenuItem
                icon={Link2}
                label="复制链接"
                onClick={() => void copyConversationLink(menu.conversation)}
              />
              <div className="my-1 h-px bg-slate-100" />
              <MenuItem
                icon={menu.conversation.locked ? LockOpen : Lock}
                label={menu.conversation.locked ? "取消锁定" : "锁定"}
                onClick={() => void toggleLock(menu.conversation)}
              />
              <div className="my-1 h-px bg-slate-100" />
              <MenuItem
                icon={Trash2}
                label="删除"
                danger
                muted={menu.conversation.locked}
                onClick={() => requestDelete(menu.conversation)}
              />
            </div>,
            document.body,
          )
        : null}

      {toast ? (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-full border border-slate-200/80 bg-white/95 px-4 py-2 text-xs font-medium text-slate-700 shadow-[0_14px_30px_-16px_rgba(64,84,150,0.55)] backdrop-blur"
        >
          {toast}
        </div>
      ) : null}

      {pendingDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-conversation-title"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/80 bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                <Trash2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-conversation-title" className="text-base font-semibold">
                  删除这条对话记录？
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">
                  「{pendingDelete.title || "未命名对话"}」的对话内容、题目和作答会一并删除，且无法恢复。
                </p>
              </div>
            </div>
            {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition hover:border-slate-300 disabled:opacity-60"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="inline-flex h-8 items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-3 text-sm font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-60"
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
