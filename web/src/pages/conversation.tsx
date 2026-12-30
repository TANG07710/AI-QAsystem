import { ArrowLeft, ArrowUp, Loader2, Mic, PanelLeftClose, Sparkles, Square, Video } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { CallStage, type CaptionEntry } from "../components/call-stage";
import { ChatText } from "../components/chat-text";
import { QuizCard, splitQuiz } from "../components/quiz-card";
import { UserAvatar } from "../components/user-avatar";
import { VoiceBars } from "../components/voice-bars";
import { Button } from "../components/ui";
import { cn } from "../lib/cn";
import {
  api,
  currentUser,
  streamEvents,
  type ConversationDetail,
  type CurrentUser,
  type Message,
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

const NOT_COVERED = "【资料未覆盖】";
const CALL_GREETING =
  "说说你今天学了什么吧，比如看了哪些内容、哪里还不太明白。猫猫老师会顺着你的话像面试一样追问，帮你把知识点讲清楚，合适的时候也会出个小测帮你检验。";
const TEXT_GREETING =
  "先说说你今天学了什么吧，刚看过的内容或还不太明白的地方都可以。我会顺着你的话帮你理清，合适的时候也会出个小测帮你检验。";
const CALL_RESUME = "好，我们接着刚才的继续聊。";

function cleanCaptionText(text: string): string {
  return text
    .replace(NOT_COVERED, "")
    .replace(/```[\s\S]*?```/g, "代码见屏幕。")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/【小测】/g, "")
    .replace(/\[(选择题|单选题|判断题)\]/g, "$1")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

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

function OpeningStream({ text }: { text: string }) {
  const [count, setCount] = useState(0);
  const done = count >= text.length;

  useEffect(() => {
    setCount(0);
    const started = performance.now();
    let timer = 0;
    const tick = () => {
      const chars = Math.min(text.length, Math.ceil((performance.now() - started) / 26));
      setCount(chars);
      if (chars < text.length) timer = window.setTimeout(tick, 26);
    };
    timer = window.setTimeout(tick, 26);
    return () => window.clearTimeout(timer);
  }, [text]);

  return (
    <p>
      {text.slice(0, count)}
      {!done ? (
        <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] animate-pulse rounded bg-slate-400" />
      ) : null}
    </p>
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

export function ConversationPage() {
  const { conversationId } = useParams();
  const id = Number(conversationId);
  const location = useLocation();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [input, setInput] = useState("");
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [streamText, setStreamText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluateError, setEvaluateError] = useState<string | null>(null);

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
  const [voiceCaptions, setVoiceCaptions] = useState<CaptionEntry[]>([]);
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
    player.onCaption = (caption) => {
      const id = `voice-${caption.id}`;
      setVoiceCaptions((current) => {
        const last = current.at(-1);
        if (last?.id === id) {
          return [...current.slice(0, -1), { ...last, text: caption.text }];
        }
        return [...current.slice(-2), { id, role: "assistant", text: caption.text }];
      });
    };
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
      if (event.key === "Escape" && !evaluating) setExitOpen((open) => !open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [callMode, evaluating]);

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
    setVoiceCaptions([]);
  }, [id]);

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

  // 从工种页选「会话式」或学习记录点「视频通话」进入时直接拉起通话；只清 autoCall，保留返回来源。
  useEffect(() => {
    const state = location.state as { autoCall?: boolean; from?: string; camera?: boolean } | null;
    if (!state?.autoCall || !detail || autoCallRef.current) return;
    autoCallRef.current = true;
    navigate(location.pathname, {
      replace: true,
      state: state.from ? { from: state.from } : null,
    });
    startCall({ auto: true, camera: state.camera });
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

  const stackHint = detail?.conversation.title ?? "";
  stackHintRef.current = stackHint;

  function startSpeech(): void {
    if (!callModeRef.current) return;
    speechEnabledRef.current = true;
    playerRef.current?.stop();
  }

  async function chatAction(content: string, withSpeech: boolean) {
    setPendingUser(content);
    if (!withSpeech) {
      await streamEvents(
        `/api/conversations/${id}/chat`,
        { content },
        onDelta,
        abortRef.current?.signal,
      );
      return;
    }
    startSpeech();
    const streamer = new SentenceStreamer((sentence) => {
      if (!speechEnabledRef.current || !callModeRef.current) return;
      const spoken = sentence
        .replace(/【小测】/g, "小测题，")
        .replace(/\[(选择题|单选题|判断题)\]/g, "$1，")
        .replace(/\*\*/g, "");
      if (spoken.trim()) {
        const display = cleanCaptionText(sentence);
        playerRef.current?.enqueue(spoken, voiceRef.current, display || undefined);
      }
    });
    await streamEvents(
      `/api/conversations/${id}/chat`,
      { content },
      (delta) => {
        onDelta(delta);
        streamer.push(delta);
      },
      abortRef.current?.signal,
    );
    streamer.flush();
  }

  async function voiceSend(text: string) {
    await run("message", async () => {
      await chatAction(text, true);
    });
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
  function startCall({ auto = false, camera }: { auto?: boolean; camera?: boolean } = {}) {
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
    const hasMessages = detail?.messages.some((message) => message.kind === "text") ?? false;
    speechEnabledRef.current = true;
    playerRef.current?.enqueue(hasMessages ? CALL_RESUME : CALL_GREETING, voiceRef.current);
    if (camera ?? !auto) void enableCamera();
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

  function requestExit() {
    if (evaluating) return;
    setEvaluateError(null);
    setExitOpen(true);
  }

  function continueConversation() {
    if (evaluating) return;
    setEvaluateError(null);
    setExitOpen(false);
  }

  function exitWithoutEvaluation() {
    if (evaluating) return;
    setEvaluateError(null);
    setExitOpen(false);
    if (callMode) endCall();
    else goBack();
  }

  async function evaluateAndExit() {
    if (evaluating || !detail) return;
    const stackId = detail.conversation.tech_stack_id;
    setEvaluating(true);
    setEvaluateError(null);
    abortRef.current?.abort();
    playerRef.current?.stop();
    listenerRef.current?.stop();
    setMicOn(false);
    setLiveText("");
    setRecorderState("idle");
    try {
      const result = await api.createEvaluation(stackId);
      setExitOpen(false);
      if (callMode) endCall();
      navigate(`/stacks/${stackId}`, { state: { evaluation: result }, replace: true });
    } catch (exc) {
      setEvaluateError(exc instanceof Error ? exc.message : "评估失败，请稍后再试");
    } finally {
      setEvaluating(false);
    }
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

  const textMessages = detail?.messages.filter((message) => message.kind === "text") ?? [];
  const hasTextMessages = textMessages.length > 0;
  const statusHint = !detail
    ? "正在加载页面…"
    : busy
      ? "猫猫老师正在思考…"
      : callMode && playState === "idle" && !hasTextMessages
        ? micOn
          ? "轮到你了，直接说吧"
          : "轮到你了，点麦克风开始"
        : micOn
          ? "说说你今天学了什么"
          : "已暂停聆听";
  // 底部语音字幕只放猫猫老师正在说的话，跟随朗读进度逐字出现，不提前显示整段文本。
  const captionItems: CaptionEntry[] = [];
  if (callMode) {
    let base: CaptionEntry | null = null;
    if (!hasTextMessages) {
      base = { id: "greeting", role: "assistant", text: CALL_GREETING };
    } else {
      const lastAssistant = [...textMessages]
        .reverse()
        .find((message) => message.role === "assistant");
      const baseText = lastAssistant ? cleanCaptionText(lastAssistant.content) : "";
      if (lastAssistant && baseText) {
        base = { id: `last-${lastAssistant.id}`, role: "assistant", text: baseText };
      }
    }
    if (base) captionItems.push(base);
    captionItems.push(...voiceCaptions);
  }

  function submitInput() {
    const content = input.trim();
    if (!content || busy !== null || !detail) return;
    void run("message", async () => {
      await sendWithRestore(setInput, content, () => chatAction(content, callMode));
    });
  }

  function answerQuiz(text: string) {
    if (busyRef.current) return;
    void run("message", async () => {
      await chatAction(text, callMode);
    });
  }

  function renderTextMessage(message: Message, interactive = false) {
    if (message.role === "user") {
      return (
        <UserBubble key={`m-${message.id}`} user={user}>
          {message.content}
        </UserBubble>
      );
    }
    const body = message.content.startsWith(NOT_COVERED)
      ? message.content.slice(NOT_COVERED.length).trimStart()
      : message.content;
    const parsed = splitQuiz(body);
    return (
      <AssistantBlock key={`m-${message.id}`}>
        {parsed.body ? <ChatText text={parsed.body} /> : null}
        {parsed.quiz ? (
          <QuizCard
            quiz={parsed.quiz}
            interactive={interactive}
            busy={busy !== null}
            onAnswer={answerQuiz}
          />
        ) : null}
      </AssistantBlock>
    );
  }

  const streamingFile = (text: string) =>
    text.startsWith(NOT_COVERED) ? text.slice(NOT_COVERED.length).trimStart() : text;

  const composerPlaceholder = callMode
    ? "说说你今天学了什么…"
    : "聊聊你今天学了什么…";

  const busyHint =
    busy === "message"
      ? "猫猫老师正在回复…"
      : !callMode && dictationState !== "idle"
        ? dictationState === "starting"
          ? "正在打开麦克风…"
          : dictationState === "recording"
            ? "正在实时转文字，说完点停止结束"
            : "正在识别语音…"
        : "";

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
          {busyHint ? <span className="truncate">{busyHint}</span> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!callMode ? (
            <button
              type="button"
              aria-label="进入视频通话"
              title="进入视频通话"
              disabled={!detail || busy !== null}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60"
              onClick={() => startCall()}
            >
              <Video className="h-4 w-4" />
            </button>
          ) : null}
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
            {busy === "message" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowUp className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  const inputArea = (
    <>
      {error ? <p className="mb-2 text-sm text-rose-600">{error}</p> : null}
      {composer}
    </>
  );

  let quizAnswered = 0;
  let quizPending = false;
  textMessages.forEach((message, index) => {
    if (message.role !== "assistant" || !message.content.includes("【小测】")) return;
    const next = textMessages[index + 1];
    if (next && next.role === "user") quizAnswered += 1;
    else quizPending = true;
  });

  const reviewMessages = textMessages;
  const reviewLog = (
    <>
      {!detail && !error ? (
        <AssistantBlock>
          <TypingDots />
        </AssistantBlock>
      ) : null}
      {detail && reviewMessages.length === 0 && !pendingUser ? (
        <AssistantBlock>
          <OpeningStream text={callMode ? CALL_GREETING : TEXT_GREETING} />
        </AssistantBlock>
      ) : null}
      {reviewMessages.map((message, index) =>
        renderTextMessage(
          message,
          message.role === "assistant" &&
            index === reviewMessages.length - 1 &&
            busy === null &&
            !pendingUser,
        ),
      )}
      {pendingUser ? <UserBubble user={user}>{pendingUser}</UserBubble> : null}
      {busy === "message" ? (
        <AssistantBlock>
          {streamText ? <ChatText text={streamingFile(streamText)} /> : <TypingDots />}
        </AssistantBlock>
      ) : null}
      <div ref={endRef} />
    </>
  );

  const exitDialog = exitOpen ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exit-conversation-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4"
      onClick={() => continueConversation()}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600 ring-1 ring-sky-100">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="exit-conversation-title" className="text-base font-semibold">
              结束这次对话？
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
              对话内容会自动保存。可以让猫猫老师根据这次的学习和答题情况，评估你的学习成果。
            </p>
          </div>
        </div>
        {!evaluateError && (quizAnswered === 0 || quizPending) ? (
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            {quizPending
              ? "还有一道小测没回答，建议先作答再评估；也可以直接评估。"
              : "建议先回答一道小测再评估，结果会更准确；也可以直接评估。"}
          </p>
        ) : null}
        {evaluateError ? <p className="mt-3 text-sm text-rose-600">{evaluateError}</p> : null}
        <div className="mt-5 flex flex-col gap-2">
          <Button
            size="sm"
            disabled={evaluating || !detail}
            onClick={() => void evaluateAndExit()}
          >
            {evaluating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {evaluating ? "正在评估本次学习成果…" : "评估本次学习成果并保存对话"}
          </Button>
          <Button variant="secondary" size="sm" disabled={evaluating} onClick={continueConversation}>
            继续对话
          </Button>
          <button
            type="button"
            disabled={evaluating}
            className="text-xs text-slate-400 transition hover:text-slate-700 disabled:opacity-50"
            onClick={exitWithoutEvaluation}
          >
            不评估，直接结束
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (callMode) {
    return (
      <>
      <div className="liquid-glass-scene fixed inset-0 z-50 flex h-[100dvh] overflow-hidden">
        {panelOpen ? (
          <aside className="glass-panel m-3 mr-0 hidden w-[400px] shrink-0 flex-col overflow-hidden rounded-3xl lg:flex">
            <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">
                  {detail?.conversation.title || "对话"}
                </p>
                <p className="text-xs text-slate-400">猫猫老师 · 对话式复习</p>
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
            <div className="flex-1 space-y-4 overflow-y-auto px-3 pb-2 pt-2">{reviewLog}</div>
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
            captions={captionItems}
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
            onExit={requestExit}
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
                {reviewLog}
                {inputArea}
              </div>
            </div>
          ) : (
            <p className="mx-auto max-w-3xl truncate px-4 pb-3 text-xs text-slate-500">
              {statusHint}
            </p>
          )}
          </div>
        </div>
      </div>
      {exitDialog}
      </>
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
          onClick={requestExit}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold">{detail?.conversation.title || "对话"}</h1>
          <p className="truncate text-xs text-slate-500">猫猫老师 · 对话式复习</p>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-1 py-4">{reviewLog}</div>

      <div className="shrink-0 pt-1">
        {error ? <p className="mb-2 text-sm text-rose-600">{error}</p> : null}
        {composer}
      </div>
      {exitDialog}
    </div>
  );
}
