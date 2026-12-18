import { ArrowLeft, ArrowUp, Lightbulb, Loader2, Mic, PanelLeftClose, RefreshCw, SkipForward, Sparkles, Square, TrendingDown, TrendingUp } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { EvaluationCard } from "../components/evaluation-card";
import { CallStage } from "../components/call-stage";
import { ChatText } from "../components/chat-text";
import { UserAvatar } from "../components/user-avatar";
import { VoiceBars } from "../components/voice-bars";
import { Badge, Button } from "../components/ui";
import { cn } from "../lib/cn";
import {
  api,
  currentUser,
  extractPartialField,
  streamEvents,
  type Answer,
  type ConversationDetail,
  type CurrentUser,
  type Evaluation,
  type Message,
  type QuestionDetail,
} from "../lib/api";
import {
  SentenceStreamer,
  VoicePlayer,
  levelBus,
  listVoices,
  transcribe,
  type PlayState,
  type Voice,
} from "../lib/speech";
import { LiveListener } from "../lib/live-mic";

const VERDICT_TONES: Record<string, "success" | "warning" | "danger"> = {
  基本正确: "success",
  部分正确: "warning",
  有误: "danger",
};

const LEVELS = ["基础", "中等", "进阶"];

const NOT_COVERED = "【资料未覆盖】";

const SCOPE_CONFIRM_TEXT =
  /^(确认|确定|对的?|是的?|没错|没问题|可以|好的?|行|嗯|ok|okay|yes|就这样|开始(出题|吧)?|出题|确认范围)[呀啊吧啦。.!！～~]*$/i;

function isScopeConfirm(text: string) {
  return SCOPE_CONFIRM_TEXT.test(text.replace(/\s+/g, ""));
}

const CHIP_CLASS =
  "inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1 py-1.5" aria-label="正在思考">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400"
          style={{ animationDelay: `${index * 0.15}s` }}
        />
      ))}
    </span>
  );
}

function AssistantBlock({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600 ring-1 ring-sky-100">
        <Sparkles className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-2 text-[15px] leading-7 text-slate-800">{children}</div>
    </div>
  );
}

function UserBubble({ children, user }: { children: ReactNode; user: CurrentUser | null }) {
  return (
    <div className="flex items-start justify-end gap-3">
      <div className="max-w-[80%] rounded-2xl rounded-br-md bg-[#e3eefc] px-4 py-2.5 text-[15px] leading-6 whitespace-pre-wrap text-slate-800">
        {children}
      </div>
      <UserAvatar user={user} className="mt-0.5 h-7 w-7 text-[11px]" />
    </div>
  );
}

function shift(difficulty: string, delta: number): string {
  const index = LEVELS.indexOf(difficulty);
  return LEVELS[Math.min(LEVELS.length - 1, Math.max(0, (index < 0 ? 1 : index) + delta))];
}

export function ConversationPage() {
  const { conversationId } = useParams();
  const id = Number(conversationId);
  const location = useLocation();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [mode, setMode] = useState<"考察" | "答疑">("考察");
  const [input, setInput] = useState("");
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [streamText, setStreamText] = useState("");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);

  const [voices, setVoices] = useState<Voice[]>([]);
  const [voice, setVoice] = useState(() => localStorage.getItem("yaya.voice") ?? "vivian");
  const [playState, setPlayState] = useState<PlayState>("idle");
  const [micOn, setMicOn] = useState(false);
  const [liveText, setLiveText] = useState("");
  const [recorderState, setRecorderState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [dictationState, setDictationState] = useState<
    "idle" | "starting" | "recording" | "transcribing"
  >("idle");
  const [callMode, setCallMode] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [callSeconds, setCallSeconds] = useState(0);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraBlocked, setCameraBlocked] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const playerRef = useRef<VoicePlayer | null>(null);
  const listenerRef = useRef<LiveListener | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef("");
  const voiceRef = useRef(voice);
  const speechEnabledRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef<string | null>(busy);
  const playStateRef = useRef<PlayState>(playState);
  const recorderStateRef = useRef(recorderState);
  const transcribingRef = useRef(false);
  const queuedUtteranceRef = useRef<Blob | null>(null);
  const partialBusyRef = useRef(false);
  const lastPartialRef = useRef(0);
  const autoCallRef = useRef(false);
  const voiceSendRef = useRef<(text: string) => Promise<void>>(async () => {});
  const stackHintRef = useRef("");
  const callModeRef = useRef(callMode);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const dictationListenerRef = useRef<LiveListener | null>(null);
  const dictationActiveRef = useRef(false);
  const dictationSeqRef = useRef(0);
  const dictationPartialBusyRef = useRef(false);
  const dictationPendingPartialRef = useRef<{ blob: Blob; seq: number } | null>(null);
  const dictationChainRef = useRef<Promise<void>>(Promise.resolve());
  const dictationGotTextRef = useRef(false);
  const dictationErrorRef = useRef(false);
  const mountedRef = useRef(true);
  voiceRef.current = voice;
  busyRef.current = busy;
  playStateRef.current = playState;
  recorderStateRef.current = recorderState;
  callModeRef.current = callMode;

  useEffect(() => {
    mountedRef.current = true;
    const player = new VoicePlayer();
    player.onStateChange = setPlayState;
    player.onLevel = (value) => levelBus.emit(value);
    playerRef.current = player;
    const listener = new LiveListener({
      onState: (state) => {
        setRecorderState((current) =>
          current === "transcribing" ? current : state === "speech" ? "recording" : "idle",
        );
      },
      onSpeechStart: () => {
        // 仅通话模式允许开口插话；文字页的语音输入只是转写进输入框，不打断回复。
        if (!callModeRef.current) return;
        speechEnabledRef.current = false;
        player.stop();
        if (busyRef.current) abortRef.current?.abort();
      },
      onPartial: (blob) => void handlePartial(blob),
      onUtterance: (blob) => void handleUtterance(blob),
    });
    listenerRef.current = listener;
    void listVoices().then(setVoices).catch(() => {});
    return () => {
      mountedRef.current = false;
      dictationActiveRef.current = false;
      dictationListenerRef.current?.stop();
      dictationListenerRef.current = null;
      player.stop();
      listener.stop();
      abortRef.current?.abort();
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    };
  }, []);

  useEffect(() => {
    listenerRef.current?.setSpeaking(playState === "speaking");
  }, [playState]);

  useEffect(() => {
    localStorage.setItem("yaya.voice", voice);
  }, [voice]);

  useEffect(() => {
    if (!callMode) return;
    const timer = setInterval(() => setCallSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [callMode]);

  useEffect(() => {
    if (!callMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") endCall();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [callMode]);

  const speak = useCallback((text: string | null | undefined) => {
    if (!text || !callModeRef.current) return;
    void playerRef.current?.speak(text, voiceRef.current);
  }, []);

  const onDelta = useCallback((delta: string) => {
    streamRef.current += delta;
    setStreamText((text) => text + delta);
  }, []);

  const load = useCallback(async () => {
    try {
      setDetail(await api.getConversation(id));
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "加载失败");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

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
    endRef.current?.scrollIntoView({ block: "end" });
  }, [detail?.messages.length, detail?.questions.length, streamText, busy, pendingUser]);

  // 从工种页选「会话式」进入时直接拉起通话；只清 autoCall，保留返回来源。
  useEffect(() => {
    const state = location.state as { autoCall?: boolean; from?: string } | null;
    if (!state?.autoCall || !detail || autoCallRef.current) return;
    autoCallRef.current = true;
    navigate(location.pathname, {
      replace: true,
      state: state.from ? { from: state.from } : null,
    });
    startCall({ auto: true });
  }, [detail, location.pathname, location.state, navigate]);

  async function run(label: string, action: () => Promise<unknown>) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(label);
    setStreamText("");
    streamRef.current = "";
    setError(null);
    try {
      await action();
      if (controller.signal.aborted) return;
      await load();
    } catch (exc) {
      if (controller.signal.aborted) return;
      const message = exc instanceof Error ? exc.message : "操作失败";
      setError(`${message}，请稍后再试`);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(null);
        setStreamText("");
        setPendingUser(null);
      }
    }
  }

  /** 发请求前清空输入框，失败时把内容放回去，避免网络抖动丢掉用户写好的作答。 */
  async function sendWithRestore<T>(
    clear: (value: string | ((current: string) => string)) => void,
    text: string,
    action: () => Promise<T>,
  ): Promise<T> {
    clear("");
    try {
      return await action();
    } catch (exc) {
      clear((current) => (current.trim() ? current : text));
      throw exc;
    }
  }

  async function ask(difficulty?: string) {
    return streamEvents(
      `/api/conversations/${id}/questions`,
      difficulty ? { difficulty } : {},
      onDelta,
      abortRef.current?.signal,
    );
  }

  function speakQuestion(final: Record<string, unknown>) {
    const question = final.question as { stem?: string } | undefined;
    speak(question?.stem);
  }

  const current: QuestionDetail | null = detail?.questions.at(-1) ?? null;
  const currentAnswer: Answer | null = current?.answers.at(-1) ?? null;
  const unlockMessages: Message[] =
    detail?.messages.filter((message) => message.kind === "unlock" && message.question_id === current?.id) ??
    [];
  const scoping = detail?.conversation.status === "scoping";
  const scopeReady = Boolean(detail?.conversation.scope_chapter_ids?.length);

  const streamingStem = extractPartialField(streamText, "stem");
  const streamingComment = extractPartialField(streamText, "comment");
  const streamingUnlock = extractPartialField(streamText, "content");

  const stackHint = detail?.conversation.title ?? "";
  stackHintRef.current = stackHint;

  function startSpeech(): void {
    if (!callModeRef.current) return;
    speechEnabledRef.current = true;
    playerRef.current?.stop();
  }

  async function messageAction(content: string): Promise<string> {
    setPendingUser(content);
    startSpeech();
    let captured = "";
    let prefixed = false;
    const streamer = new SentenceStreamer((sentence) => {
      if (!speechEnabledRef.current || !callModeRef.current) return;
      const uncovered = !prefixed && captured.startsWith(NOT_COVERED);
      prefixed = true;
      playerRef.current?.enqueue(
        `${uncovered ? "资料里没有涉及这个问题。" : ""}${sentence}`,
        voiceRef.current,
      );
    });
    await streamEvents(`/api/conversations/${id}/messages`, { content }, (delta) => {
      captured += delta;
      onDelta(delta);
      streamer.push(delta);
    }, abortRef.current?.signal);
    streamer.flush();
    return captured;
  }

  async function chatAction(content: string) {
    setPendingUser(content);
    await streamEvents(
      `/api/conversations/${id}/chat`,
      { content },
      onDelta,
      abortRef.current?.signal,
    );
  }

  async function confirmScope() {
    const final = await streamEvents(
      `/api/conversations/${id}/scope/confirm`,
      undefined,
      onDelta,
      abortRef.current?.signal,
    );
    speakQuestion(final);
  }

  async function voiceMessage(content: string) {
    if (scoping && scopeReady && isScopeConfirm(content)) {
      await run("question", async () => {
        await confirmScope();
      });
      return;
    }
    await run("message", async () => {
      await messageAction(content);
    });
  }

  async function answerAction(question: QuestionDetail, content: string) {
    setPendingUser(content);
    startSpeech();
    let parsed = "";
    let verdict = "";
    let heard = 0;
    let verdictEmitted = false;
    const streamer = new SentenceStreamer((sentence) => {
      if (!speechEnabledRef.current || !callModeRef.current) return;
      const head = !verdictEmitted && verdict ? `你的回答${verdict}。` : "";
      if (head) verdictEmitted = true;
      playerRef.current?.enqueue(head + sentence, voiceRef.current);
    });
    const final = await streamEvents(`/api/questions/${question.id}/answers`, { content }, (delta) => {
      parsed += delta;
      onDelta(delta);
      verdict = extractPartialField(parsed, "verdict") ?? verdict;
      const comment = extractPartialField(parsed, "comment");
      if (comment && comment.length > heard) {
        streamer.push(comment.slice(heard));
        heard = comment.length;
      }
    }, abortRef.current?.signal);
    streamer.flush();
    const answer = final.answer as { verdict?: string; comment?: string } | undefined;
    if (answer?.verdict && !verdictEmitted && callModeRef.current) {
      playerRef.current?.enqueue(`你的回答${answer.verdict}。`, voiceRef.current);
    }
  }

  async function voiceAnswer(question: QuestionDetail, content: string) {
    await run("answer", async () => {
      await answerAction(question, content);
    });
  }

  async function voiceSend(text: string) {
    if (scoping || mode === "答疑" || !current || currentAnswer?.verdict || current.skipped) {
      await voiceMessage(text);
      return;
    }
    await voiceAnswer(current, text);
  }
  voiceSendRef.current = voiceSend;

  async function handleUtterance(blob: Blob) {
    if (transcribingRef.current) {
      queuedUtteranceRef.current = blob;
      return;
    }
    transcribingRef.current = true;
    setLiveText("");
    setRecorderState("transcribing");
    try {
      let pending: Blob | null = blob;
      while (pending) {
        const text = (await transcribe(pending, stackHintRef.current)).trim();
        if (text) await voiceSendRef.current(text);
        else setError("没有听清，请再说一次");
        pending = queuedUtteranceRef.current;
        queuedUtteranceRef.current = null;
      }
    } catch (exc) {
      if (!(exc instanceof DOMException && exc.name === "AbortError")) {
        setError(exc instanceof Error ? exc.message : "语音识别失败，请重试");
      }
    } finally {
      transcribingRef.current = false;
      setRecorderState("idle");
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

  async function handlePartial(blob: Blob) {
    if (!callModeRef.current || partialBusyRef.current) return;
    if (playStateRef.current !== "idle" || busyRef.current) return;
    const now = performance.now();
    if (now - lastPartialRef.current < 1500) return;
    lastPartialRef.current = now;
    partialBusyRef.current = true;
    try {
      const text = (await transcribe(blob, stackHintRef.current)).trim();
      if (text && recorderStateRef.current === "recording") setLiveText(text);
    } catch {
      // 临时识别失败不影响正式结果。
    } finally {
      partialBusyRef.current = false;
    }
  }

  async function startListening() {
    try {
      await listenerRef.current?.start();
      setMicOn(true);
      setError(null);
    } catch (exc) {
      setMicOn(false);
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

  function toggleMic() {
    if (micOn) {
      listenerRef.current?.stop();
      setMicOn(false);
      setLiveText("");
      setRecorderState("idle");
      return;
    }
    void startListening();
  }

  async function runDictationPartial(blob: Blob, seq: number) {
    dictationPartialBusyRef.current = true;
    try {
      const text = (await transcribe(blob, stackHintRef.current)).trim();
      if (text && dictationActiveRef.current && seq === dictationSeqRef.current) {
        setLiveText(text);
      }
    } catch {
      // 临时识别失败不影响正式结果。
    } finally {
      dictationPartialBusyRef.current = false;
      const pending = dictationPendingPartialRef.current;
      dictationPendingPartialRef.current = null;
      if (pending && dictationActiveRef.current) {
        void runDictationPartial(pending.blob, pending.seq);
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
        const text = (await transcribe(blob, stackHintRef.current)).trim();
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

  async function enableCamera(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraBlocked(true);
      setCameraOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraOn(true);
      setCameraBlocked(false);
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch {
      setCameraBlocked(true);
      setCameraOn(false);
    }
  }

  /** 只切换界面，麦克风始终由用户点按钮开启；摄像头仅在显式点击「视频对话」时打开。 */
  function startCall({ auto = false }: { auto?: boolean } = {}) {
    if (dictationState !== "idle") {
      dictationActiveRef.current = false;
      dictationListenerRef.current?.stop();
      dictationListenerRef.current = null;
      setDictationState("idle");
      setLiveText("");
    }
    setCallMode(true);
    setPanelOpen(true);
    setCallSeconds(0);
    setSheetOpen(false);
    if (!auto) void enableCamera();
  }

  function endCall() {
    playerRef.current?.stop();
    listenerRef.current?.stop();
    setMicOn(false);
    setLiveText("");
    setRecorderState("idle");
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    setCameraOn(false);
    setCallMode(false);
    setSheetOpen(false);
  }

  function toggleCamera() {
    if (cameraOn) {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
      setCameraOn(false);
      return;
    }
    void enableCamera();
  }

  useEffect(() => {
    if (callMode && cameraOn && videoRef.current && cameraStreamRef.current) {
      videoRef.current.srcObject = cameraStreamRef.current;
    }
  }, [callMode, cameraOn]);

  const statusHint = !detail
    ? "正在加载页面…"
    : scoping
      ? "直接说出你这次学了什么"
      : mode === "答疑"
        ? "直接说出你的问题"
        : current && !currentAnswer?.verdict && !current.skipped
          ? "直接说出你的理解"
          : "这题已完成，可以换一题或问问题";
  const lastAssistant =
    detail?.messages.filter((message) => message.role === "assistant" && message.kind === "text").at(-1)
      ?.content ?? "";
  const cleanCaption = (busy === "message" || busy === "answer" || busy === "unlock" ? streamText : lastAssistant)
    .replace(NOT_COVERED, "")
    .replace(/```[\s\S]*?```/g, "代码见屏幕。")
    .replace(/\s+/g, " ")
    .trim();
  const caption =
    cleanCaption.length > 120 ? `…${cleanCaption.slice(-119)}` : cleanCaption;

  const modeSwitch = !scoping ? (
    <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
      {(["考察", "答疑"] as const).map((item) => (
        <button
          key={item}
          type="button"
          aria-pressed={mode === item}
          className={cn(
            "rounded-md px-3 py-1 text-sm font-medium transition",
            mode === item ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
          )}
          onClick={() => setMode(item)}
        >
          {item}
        </button>
      ))}
    </div>
  ) : null;

  const evaluateButton = (
    <Button
      variant="secondary"
      size="sm"
      disabled={!detail || busy !== null}
      onClick={() =>
        void run("evaluate", async () => {
          const result = await api.createEvaluation(detail!.conversation.tech_stack_id);
          setEvaluation(result);
          speak(`${result.label}。${result.advice.review ?? ""}`);
        })
      }
    >
      <Sparkles className="h-4 w-4" />
      评估一下
    </Button>
  );

  function submitInput() {
    const content = input.trim();
    if (!content || busy !== null || !detail) return;
    if (!callMode) {
      void run("message", async () => {
        await sendWithRestore(setInput, content, () => chatAction(content));
      });
      return;
    }
    if (scoping) {
      if (scopeReady && isScopeConfirm(content)) {
        void run("question", async () => {
          await sendWithRestore(setInput, content, () => confirmScope());
        });
        return;
      }
      void run("message", async () => {
        await sendWithRestore(setInput, content, () => messageAction(content));
      });
      return;
    }
    if (mode === "答疑" || !current || currentAnswer?.verdict || current.skipped) {
      void run("message", async () => {
        await sendWithRestore(setInput, content, () => messageAction(content));
      });
      return;
    }
    void run("answer", async () => {
      await sendWithRestore(setInput, content, () => answerAction(current, content));
    });
  }

  function askNext(difficulty?: string) {
    void run("question", async () => {
      if (current && !currentAnswer?.verdict) await api.skipQuestion(current.id);
      speakQuestion(await ask(difficulty));
    });
  }

  function startUnlock() {
    if (!current) return;
    void run("unlock", async () => {
      startSpeech();
      let parsed = "";
      let heard = 0;
      const streamer = new SentenceStreamer((sentence) => {
        if (!speechEnabledRef.current || !callModeRef.current) return;
        playerRef.current?.enqueue(sentence, voiceRef.current);
      });
      await streamEvents(
        `/api/questions/${current.id}/unlock`,
        undefined,
        (delta) => {
          parsed += delta;
          onDelta(delta);
          const content = extractPartialField(parsed, "content");
          if (content && content.length > heard) {
            streamer.push(content.slice(heard));
            heard = content.length;
          }
        },
        abortRef.current?.signal,
      );
      streamer.flush();
    });
  }

  type TimelineEntry =
    | { type: "message"; at: string; message: Message }
    | { type: "question"; at: string; question: QuestionDetail; index: number };

  const timeline: TimelineEntry[] = detail
    ? [
        ...detail.messages
          .filter((message) => message.kind === "text")
          .map((message) => ({ type: "message" as const, at: message.created_at, message })),
        ...detail.questions.map((question, index) => ({
          type: "question" as const,
          at: question.created_at,
          question,
          index,
        })),
      ].sort((left, right) => left.at.localeCompare(right.at))
    : [];

  function renderTextMessage(message: Message) {
    if (message.role === "user") {
      return (
        <UserBubble key={`m-${message.id}`} user={user}>
          {message.content}
        </UserBubble>
      );
    }
    const uncovered = message.content.startsWith(NOT_COVERED);
    const body = uncovered ? message.content.slice(NOT_COVERED.length).trimStart() : message.content;
    return (
      <AssistantBlock key={`m-${message.id}`}>
        {uncovered ? <p className="text-xs font-medium text-amber-600">此回答未基于你的资料</p> : null}
        <ChatText text={body} />
      </AssistantBlock>
    );
  }

  function renderQuestion(question: QuestionDetail, index: number) {
    const answer = question.answers.at(-1) ?? null;
    const unlocks =
      detail?.messages.filter(
        (message) => message.kind === "unlock" && message.question_id === question.id,
      ) ?? [];
    const isCurrent = question.id === current?.id;
    return (
      <Fragment key={`q-${question.id}`}>
        <AssistantBlock>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-slate-600">第 {index + 1} 题</span>
            <Badge tone="info">{question.difficulty}</Badge>
            {question.chapter_title ? <span>章节：{question.chapter_title}</span> : null}
            {question.skipped ? <Badge tone="warning">已跳过，不计分</Badge> : null}
          </div>
          <ChatText text={question.stem} className="text-[15px] text-slate-900" />
          <p className="text-xs leading-5 text-slate-500">考察点：{question.points.join("；")}</p>
          {unlocks.map((message, unlockIndex) => (
            <div
              key={message.id}
              className="rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-3"
            >
              <p className="text-xs font-medium text-amber-700">
                第 {unlockIndex + 1} 级 {["提示", "思路", "完整答案"][unlockIndex]}
              </p>
              <ChatText text={message.content} className="mt-1 text-sm leading-6 text-amber-900" />
            </div>
          ))}
          {isCurrent && busy === "unlock" ? (
            <div className="rounded-2xl border border-amber-100 bg-amber-50/70 px-4 py-3">
              <p className="text-xs font-medium text-amber-700">
                第 {unlocks.length + 1} 级 {["提示", "思路", "完整答案"][unlocks.length]}
              </p>
              {streamingUnlock ? (
                <ChatText text={streamingUnlock} className="mt-1 text-sm leading-6 text-amber-900" />
              ) : (
                <TypingDots />
              )}
            </div>
          ) : null}
        </AssistantBlock>
        {answer ? (
          <>
            <UserBubble user={user}>{answer.content}</UserBubble>
            <AssistantBlock>
              {answer.verdict ? (
                <div className="flex items-center gap-2">
                  <Badge tone={VERDICT_TONES[answer.verdict] ?? "neutral"}>{answer.verdict}</Badge>
                </div>
              ) : null}
              {answer.comment ? <ChatText text={answer.comment} /> : null}
              {answer.reference_answer ? (
                <div className="rounded-2xl border border-slate-200 bg-white/80 px-4 py-3">
                  <p className="text-xs font-medium text-slate-500">参考答案</p>
                  <ChatText text={answer.reference_answer} className="mt-1" />
                </div>
              ) : null}
              {answer.citation_sources.length > 0 ? (
                <details className="text-xs text-slate-500">
                  <summary className="cursor-pointer select-none hover:text-slate-700">
                    引用 {answer.citation_sources.length} 处原文
                  </summary>
                  <div className="mt-2 space-y-2">
                    {answer.citation_sources.map((source) => (
                      <div key={source.label} className="rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                        <p className="text-slate-500">
                          {source.material_title}
                          {source.page ? ` · 第 ${source.page} 页` : ""}
                          {source.heading_path ? ` · ${source.heading_path}` : ""}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-slate-700">{source.text}</p>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </AssistantBlock>
          </>
        ) : null}
      </Fragment>
    );
  }

  const streamingFile = (text: string) =>
    text.startsWith(NOT_COVERED) ? text.slice(NOT_COVERED.length).trimStart() : text;

  const chatLog = (
    <>
      {!detail && !error ? (
        <AssistantBlock>
          <TypingDots />
        </AssistantBlock>
      ) : null}
      {scoping ? (
        <AssistantBlock>
          <p>说说你这次学了什么，我会从资料里找到对应章节。</p>
        </AssistantBlock>
      ) : null}
      {timeline.map((entry) =>
        entry.type === "message"
          ? renderTextMessage(entry.message)
          : mode === "考察"
            ? renderQuestion(entry.question, entry.index)
            : null,
      )}
      {pendingUser ? <UserBubble user={user}>{pendingUser}</UserBubble> : null}
      {busy === "question" ? (
        <AssistantBlock>
          <p className="text-xs text-slate-400">正在出题…</p>
          {streamingStem ? <ChatText text={streamingStem} className="text-slate-900" /> : <TypingDots />}
        </AssistantBlock>
      ) : null}
      {busy === "answer" ? (
        <AssistantBlock>
          <p className="text-xs text-slate-400">正在评阅…</p>
          {streamingComment ? <ChatText text={streamingComment} /> : <TypingDots />}
        </AssistantBlock>
      ) : null}
      {busy === "message" ? (
        <AssistantBlock>
          {streamText.startsWith(NOT_COVERED) ? (
            <p className="text-xs font-medium text-amber-600">此回答未基于你的资料</p>
          ) : null}
          {streamText ? <ChatText text={streamingFile(streamText)} /> : <TypingDots />}
        </AssistantBlock>
      ) : null}
      {busy === "evaluate" ? (
        <AssistantBlock>
          <p className="text-xs text-slate-400">正在生成评估…</p>
          <TypingDots />
        </AssistantBlock>
      ) : null}
      {evaluation ? <EvaluationCard evaluation={evaluation} /> : null}
      <div ref={endRef} />
    </>
  );

  const composerPlaceholder = !callMode
    ? "和鸭鸭老师聊聊你学到的内容…"
    : scoping
      ? "说说你这次学了什么，例如：今天学了 Go 的函数和 defer"
      : mode === "答疑"
        ? "有什么不懂的直接问…"
        : current && !currentAnswer?.verdict && !current.skipped
          ? "输入你的理解…"
          : current
            ? "针对这道题继续追问…"
            : "输入你的问题…";

  const busyHint =
    busy === "question"
      ? "正在出题…"
      : busy === "answer"
        ? "正在评阅…"
        : busy === "message"
          ? "鸭鸭老师正在回复…"
          : busy === "unlock"
            ? "正在生成提示…"
            : busy === "evaluate"
              ? "正在生成评估…"
              : !callMode && dictationState !== "idle"
                ? dictationState === "starting"
                  ? "正在打开麦克风…"
                  : dictationState === "recording"
                    ? "正在实时转文字，说完点停止结束"
                    : "正在识别语音…"
                : "Enter 发送 · Shift+Enter 换行";

  const composer = (
    <div className="rounded-[26px] border border-slate-200 bg-white px-4 py-3 shadow-[0_18px_40px_-28px_rgba(64,84,150,0.55)]">
      <textarea
        ref={composerRef}
        rows={1}
        value={input}
        placeholder={composerPlaceholder}
        disabled={!detail}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submitInput();
          }
        }}
        className="max-h-[180px] w-full resize-none bg-transparent text-[15px] leading-6 text-slate-800 outline-none placeholder:text-slate-400"
      />
      {!callMode && dictationState === "recording" && liveText ? (
        <p className="mt-1 line-clamp-2 text-[15px] leading-6 text-slate-400">{liveText}</p>
      ) : null}
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-slate-400">
          {!callMode && dictationState === "recording" ? (
            <VoiceBars className="shrink-0" />
          ) : null}
          <span className="truncate">{busyHint}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!callMode ? (
            <button
              type="button"
              aria-label={dictationState === "recording" ? "结束录音并转文字" : "语音转文字"}
              title={dictationState === "recording" ? "结束录音并转文字" : "语音转文字"}
              disabled={
                !detail ||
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
          ) : null}
          <button
            type="button"
            aria-label="发送"
            title="发送"
            disabled={!input.trim() || busy !== null || !detail}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-700 disabled:bg-slate-200 disabled:text-slate-400"
            onClick={submitInput}
          >
            {busy === "question" || busy === "answer" || busy === "message" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowUp className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  const suggestions =
    scoping && scopeReady ? (
      <div className="flex flex-wrap gap-2 pb-2">
        <button
          type="button"
          className={CHIP_CLASS}
          disabled={busy !== null}
          onClick={() =>
            void run("question", async () => {
              await confirmScope();
            })
          }
        >
          <Sparkles className="h-3.5 w-3.5" />
          确认范围，开始出题
        </button>
      </div>
    ) : !scoping && mode === "考察" && current ? (
      <div className="flex flex-wrap gap-2 pb-2">
        {unlockMessages.length < 3 ? (
          <button type="button" className={CHIP_CLASS} disabled={busy !== null} onClick={startUnlock}>
            <Lightbulb className="h-3.5 w-3.5" />
            {["提示", "思路", "完整答案"][unlockMessages.length]}
          </button>
        ) : null}
        <button type="button" className={CHIP_CLASS} disabled={busy !== null} onClick={() => askNext()}>
          <RefreshCw className="h-3.5 w-3.5" />
          换一题
        </button>
        <button
          type="button"
          className={CHIP_CLASS}
          disabled={busy !== null}
          onClick={() => askNext(shift(current.difficulty, -1))}
        >
          <TrendingDown className="h-3.5 w-3.5" />
          太难
        </button>
        <button
          type="button"
          className={CHIP_CLASS}
          disabled={busy !== null}
          onClick={() => askNext(shift(current.difficulty, 1))}
        >
          <TrendingUp className="h-3.5 w-3.5" />
          太简单
        </button>
        {!currentAnswer?.verdict && !current.skipped ? (
          <button
            type="button"
            className={CHIP_CLASS}
            disabled={busy !== null}
            onClick={() => void run("skip", () => api.skipQuestion(current.id))}
          >
            <SkipForward className="h-3.5 w-3.5" />
            跳过
          </button>
        ) : null}
      </div>
    ) : null;

  const inputArea = (
    <>
      {error ? <p className="mb-2 text-sm text-rose-600">{error}</p> : null}
      {suggestions}
      {composer}
    </>
  );

  const reviewMessages = detail?.messages.filter((message) => message.kind === "text") ?? [];
  const reviewLog = (
    <>
      {!detail && !error ? (
        <AssistantBlock>
          <TypingDots />
        </AssistantBlock>
      ) : null}
      {detail && reviewMessages.length === 0 && !pendingUser ? (
        <AssistantBlock>
          <p>
            我们来聊聊你学过的内容吧。可以直接问我概念、说说你学到了哪儿，我也会时不时出个小测帮你检验。
          </p>
        </AssistantBlock>
      ) : null}
      {reviewMessages.map((message) => renderTextMessage(message))}
      {pendingUser ? <UserBubble user={user}>{pendingUser}</UserBubble> : null}
      {busy === "message" ? (
        <AssistantBlock>
          {streamText.startsWith(NOT_COVERED) ? (
            <p className="text-xs font-medium text-amber-600">此回答未基于你的资料</p>
          ) : null}
          {streamText ? <ChatText text={streamingFile(streamText)} /> : <TypingDots />}
        </AssistantBlock>
      ) : null}
      <div ref={endRef} />
    </>
  );

  if (callMode) {
    return (
      <div className="liquid-glass-scene fixed inset-0 z-50 flex h-[100dvh] overflow-hidden">
        {panelOpen ? (
          <aside className="glass-panel m-3 mr-0 hidden w-[400px] shrink-0 flex-col overflow-hidden rounded-3xl lg:flex">
            <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">
                  {detail?.conversation.title || "对话"}
                </p>
                <p className="text-xs text-slate-400">题目、评阅与聊天记录</p>
              </div>
              <button
                type="button"
                aria-label="收起对话栏"
                title="收起对话栏"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/60 hover:text-slate-900"
                onClick={() => setPanelOpen(false)}
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-1">
              {modeSwitch}
              {evaluateButton}
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-3 pb-2 pt-1">{chatLog}</div>
            <div className="shrink-0 px-3 pb-3 pt-1">{inputArea}</div>
          </aside>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <CallStage
            voices={voices}
            voice={voice}
            onVoiceChange={(next) => {
              setVoice(next);
              playerRef.current?.stop();
            }}
            playState={playState}
            recorderState={recorderState}
            micOn={micOn}
            liveText={liveText}
            statusHint={statusHint}
            caption={caption}
            seconds={callSeconds}
            cameraOn={cameraOn}
            cameraBlocked={cameraBlocked}
            videoRef={videoRef}
            panelOpen={panelOpen}
            onTogglePanel={() => setPanelOpen((value) => !value)}
            onToggleCamera={toggleCamera}
            onToggleMic={toggleMic}
            onStopSpeaking={() => {
              speechEnabledRef.current = false;
              playerRef.current?.stop();
            }}
            onExit={endCall}
          />
          <div className="shrink-0 rounded-t-2xl bg-slate-50 shadow-[0_-10px_30px_rgba(0,0,0,0.35)] lg:hidden">
          <button
            type="button"
            aria-expanded={sheetOpen}
            className="flex w-full flex-col items-center gap-1 px-3 pb-2 pt-2"
            onClick={() => setSheetOpen((value) => !value)}
          >
            <span className="h-1 w-10 rounded-full bg-slate-300" />
            <span className="flex w-full max-w-3xl items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold text-slate-700">
                {detail?.conversation.title || "对话"}
              </span>
              <span className="shrink-0 text-xs text-slate-400">
                {sheetOpen ? "收起面板" : "展开面板"}
              </span>
            </span>
          </button>
          {sheetOpen ? (
            <div className="max-h-[42dvh] overflow-y-auto px-3 pb-6 pt-1 sm:px-4">
              <div className="mx-auto flex max-w-3xl flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {modeSwitch}
                  {evaluateButton}
                </div>
                {chatLog}
                {inputArea}
              </div>
            </div>
          ) : (
            <p className="mx-auto max-w-3xl truncate px-4 pb-3 text-xs text-slate-500">
              {current?.stem ?? statusHint}
            </p>
          )}
          </div>
        </div>
      </div>
    );
  }

  /** 优先回到进入对话前的页面（工种页等，刷新后仍保留）；直接打开链接时退到所属技术栈。 */
  function goBack() {
    const from = (location.state as { from?: string } | null)?.from;
    if (from) {
      navigate(from);
      return;
    }
    if (location.key !== "default") {
      navigate(-1);
      return;
    }
    navigate(detail ? `/stacks/${detail.conversation.tech_stack_id}` : "/stacks");
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-3xl flex-col">
      <header className="flex items-center gap-3 pb-2">
        <button
          type="button"
          aria-label="返回上一级"
          title="返回上一级"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-slate-500 ring-1 ring-slate-200 transition hover:bg-white hover:text-slate-900"
          onClick={goBack}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{detail?.conversation.title || "对话"}</h1>
          <p className="truncate text-xs text-slate-500">鸭鸭老师 · 对话式复习</p>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-1 py-4">{reviewLog}</div>

      <div className="shrink-0 pt-1">
        {error ? <p className="mb-2 text-sm text-rose-600">{error}</p> : null}
        {composer}
      </div>
    </div>
  );
}
