import { ArrowLeft, Layers, Loader2, Mic, Send, Sparkles, Square, Video } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Chip } from "../components/chip";
import { TechIcon } from "../components/tech-icon";
import { UserAvatar } from "../components/user-avatar";
import { VoiceBars } from "../components/voice-bars";
import { Badge, Card } from "../components/ui";
import {
  api,
  currentUser,
  streamEvents,
  type ConversationDetail,
  type CurrentUser,
  type TechStack,
} from "../lib/api";
import { cn } from "../lib/cn";
import { LiveListener } from "../lib/live-mic";
import { transcribe } from "../lib/speech";

const NOT_COVERED = "【资料未覆盖】";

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

export function RecordDetailPage() {
  const { conversationId } = useParams();
  const id = Number(conversationId);
  const navigate = useNavigate();
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [stack, setStack] = useState<TechStack | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState("");
  const [streamText, setStreamText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dictationState, setDictationState] = useState<
    "idle" | "starting" | "recording" | "transcribing"
  >("idle");
  const [liveText, setLiveText] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const mountedRef = useRef(true);
  const hintRef = useRef("");
  const dictationListenerRef = useRef<LiveListener | null>(null);
  const dictationActiveRef = useRef(false);
  const dictationSeqRef = useRef(0);
  const dictationPartialBusyRef = useRef(false);
  const dictationPendingPartialRef = useRef<{ blob: Blob; seq: number } | null>(null);
  const dictationChainRef = useRef<Promise<void>>(Promise.resolve());
  const dictationGotTextRef = useRef(false);
  const dictationErrorRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const data = await api.getConversation(id);
      setDetail(data);
      const stacks = await api.listStacks();
      setStack(stacks.find((item) => item.id === data.conversation.tech_stack_id) ?? null);
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "加载失败");
    }
  }, [id]);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      dictationActiveRef.current = false;
      dictationListenerRef.current?.stop();
      dictationListenerRef.current = null;
      abortRef.current?.abort();
    };
  }, [load]);

  useEffect(() => {
    const element = composerRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    void currentUser().then(setUser).catch(() => {});
  }, []);

  const messages = detail?.messages.filter((message) => message.kind === "text") ?? [];
  hintRef.current = stack?.name ?? detail?.conversation.title ?? "";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamText, pending]);

  async function send() {
    const content = input.trim();
    if (!content || busy || dictationState !== "idle") return;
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
      await load();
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
        if (!text || !mountedRef.current) return;
        dictationGotTextRef.current = true;
        appendDictation(text);
        if (seq === dictationSeqRef.current) setLiveText("");
      } catch (exc) {
        if (mountedRef.current && !(exc instanceof DOMException && exc.name === "AbortError")) {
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
      if (!mountedRef.current) {
        listener.stop();
        return;
      }
      dictationListenerRef.current = listener;
      dictationActiveRef.current = true;
      setDictationState("recording");
    } catch (exc) {
      listener.stop();
      if (!mountedRef.current) return;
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
    if (!mountedRef.current) return;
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
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link
        to="/records"
        className="inline-flex w-fit items-center gap-1 text-sm text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        返回学习记录
      </Link>

      <header className="flex items-center gap-3.5">
        <TechIcon
          name={stack?.name ?? "?"}
          icon={stack?.icon}
        />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold">
            {detail?.conversation.title || "对话记录"}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Chip icon={Layers}>{stack?.name ?? "技术栈"}</Chip>
            <Badge tone="info" className="gap-1 px-2.5 py-1">
              <Sparkles className="h-3.5 w-3.5" />
              对话复习
            </Badge>
            <span className="text-xs text-slate-400">{messages.length} 条文字消息</span>
          </div>
        </div>
      </header>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      <Card className="max-h-[60vh] space-y-3 overflow-y-auto bg-slate-50/60 p-4 sm:p-5">
        {messages.length === 0 && !pending ? (
          <p className="py-6 text-center text-sm text-slate-500">这段记录还没有文字对话</p>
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
      </Card>

      <div className="rounded-[26px] border border-slate-200 bg-white px-4 py-3 shadow-[0_18px_40px_-28px_rgba(64,84,150,0.55)]">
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
                !detail || busy || dictationState === "starting" || dictationState === "transcribing"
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
                  state: { autoCall: true, camera: true, from: "/records" },
                })
              }
            >
              <Video className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="发送"
              title="发送"
              disabled={!input.trim() || busy || dictationState !== "idle"}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-700 disabled:bg-slate-200 disabled:text-slate-400"
              onClick={() => void send()}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
