import { ArrowLeft, Layers, Loader2, Send, Sparkles, Video } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Chip } from "../components/chip";
import { TechIcon } from "../components/tech-icon";
import { UserAvatar } from "../components/user-avatar";
import { Badge, Button, Card, Textarea } from "../components/ui";
import {
  api,
  currentUser,
  streamEvents,
  type ConversationDetail,
  type CurrentUser,
  type TechStack,
} from "../lib/api";
import { cn } from "../lib/cn";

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
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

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
    void load();
    return () => abortRef.current?.abort();
  }, [load]);

  useEffect(() => {
    void currentUser().then(setUser).catch(() => {});
  }, []);

  const messages = detail?.messages.filter((message) => message.kind === "text") ?? [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamText, pending]);

  async function send() {
    const content = input.trim();
    if (!content || busy) return;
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

      <Card className="max-h-[60vh] space-y-4 overflow-y-auto bg-slate-50/60 p-4 sm:p-6">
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

      <Card className="space-y-3">
        <Textarea
          rows={2}
          placeholder="继续和猫猫老师聊聊…"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="secondary"
            aria-label="进入视频通话"
            title="进入视频通话"
            disabled={!detail || busy}
            onClick={() =>
              navigate(`/conversations/${id}`, {
                state: { autoCall: true, camera: true, from: "/records" },
              })
            }
          >
            <Video className="h-4 w-4" />
            视频通话
          </Button>
          <Button disabled={!input.trim() || busy} onClick={() => void send()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            发送
          </Button>
        </div>
      </Card>
    </div>
  );
}
