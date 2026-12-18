import { ArrowLeft, Lightbulb, Loader2, PanelLeftClose, RefreshCw, Send, SkipForward, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { EvaluationCard } from "../components/evaluation-card";
import { CallStage } from "../components/call-stage";
import { TutorStage } from "../components/tutor-stage";
import { Badge, Button, Card, Textarea } from "../components/ui";
import { cn } from "../lib/cn";
import {
  api,
  extractPartialField,
  streamEvents,
  type Answer,
  type ConversationDetail,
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
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [streamText, setStreamText] = useState("");
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [voices, setVoices] = useState<Voice[]>([]);
  const [voice, setVoice] = useState(() => localStorage.getItem("yaya.voice") ?? "vivian");
  const [playState, setPlayState] = useState<PlayState>("idle");
  const [micOn, setMicOn] = useState(false);
  const [liveText, setLiveText] = useState("");
  const [recorderState, setRecorderState] = useState<"idle" | "recording" | "transcribing">("idle");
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
  voiceRef.current = voice;
  busyRef.current = busy;
  playStateRef.current = playState;
  recorderStateRef.current = recorderState;

  useEffect(() => {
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
        // 用户一开口就打断当前朗读与请求，实现随时插话。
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
    if (!text) return;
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
  const previous: QuestionDetail[] = detail?.questions.slice(0, -1) ?? [];
  const currentAnswer: Answer | null = current?.answers.at(-1) ?? null;
  const unlockMessages: Message[] =
    detail?.messages.filter((message) => message.kind === "unlock" && message.question_id === current?.id) ??
    [];
  const scoping = detail?.conversation.status === "scoping";
  const scopeReady = Boolean(detail?.conversation.scope_chapter_ids?.length);

  const streamingStem = extractPartialField(streamText, "stem");
  const streamingComment = extractPartialField(streamText, "comment");

  const stackHint = detail?.conversation.title ?? "";
  stackHintRef.current = stackHint;

  function startSpeech(): void {
    speechEnabledRef.current = true;
    playerRef.current?.stop();
  }

  async function messageAction(content: string): Promise<string> {
    startSpeech();
    let captured = "";
    let prefixed = false;
    const streamer = new SentenceStreamer((sentence) => {
      if (!speechEnabledRef.current) return;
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
    startSpeech();
    let parsed = "";
    let verdict = "";
    let heard = 0;
    let verdictEmitted = false;
    const streamer = new SentenceStreamer((sentence) => {
      if (!speechEnabledRef.current) return;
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
    if (answer?.verdict && !verdictEmitted) {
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

  async function handlePartial(blob: Blob) {
    if (partialBusyRef.current) return;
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
    setCallMode(true);
    setPanelOpen(true);
    setCallSeconds(0);
    setSheetOpen(false);
    if (!auto) void enableCamera();
  }

  function endCall() {
    playerRef.current?.stop();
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

  const body = (
    <>
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      {callMode ? null : (
        <TutorStage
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
          onToggleMic={toggleMic}
          onStopSpeaking={() => {
            speechEnabledRef.current = false;
            playerRef.current?.stop();
          }}
          onStartCall={() => startCall()}
        />
      )}

      {scoping || mode === "答疑" ? (
        <section className="space-y-3">
          {detail?.messages
            .filter((message) => message.kind === "text")
            .map((message) => {
              const text = message.content;
              const uncovered =
                message.role === "assistant" && text.startsWith(NOT_COVERED);
              return (
                <div
                  key={message.id}
                  className={
                    message.role === "user"
                      ? "ml-auto max-w-[80%] rounded-xl bg-slate-900 px-4 py-2 text-sm text-white"
                      : "max-w-[80%] rounded-xl bg-white px-4 py-2 text-sm text-slate-700 ring-1 ring-slate-200"
                  }
                >
                  {uncovered ? (
                    <p className="text-xs font-medium text-amber-600">此回答未基于你的资料</p>
                  ) : null}
                  <p className="whitespace-pre-wrap">
                    {uncovered ? text.slice(NOT_COVERED.length).trimStart() : text}
                  </p>
                </div>
              );
            })}
          {busy === "message" && streamText ? (
            <div className="max-w-[80%] rounded-xl bg-white px-4 py-2 text-sm text-slate-700 ring-1 ring-slate-200">
              {streamText.startsWith(NOT_COVERED) ? (
                <p className="text-xs font-medium text-amber-600">此回答未基于你的资料</p>
              ) : null}
              <p className="whitespace-pre-wrap">
                {streamText.startsWith(NOT_COVERED)
                  ? streamText.slice(NOT_COVERED.length).trimStart()
                  : streamText}
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      {scoping ? (
        <Card className="space-y-3">
          <p className="text-sm text-slate-600">说说你这次学了什么，我会从资料里找出对应章节。</p>
          <Textarea
            rows={3}
            placeholder="例如：我今天学了 Go 的函数和 defer"
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          <div className="flex gap-2">
            <Button
              disabled={!input.trim() || busy !== null}
              onClick={() => {
                const content = input.trim();
                if (scopeReady && isScopeConfirm(content)) {
                  void run("question", async () => {
                    await sendWithRestore(setInput, content, () => confirmScope());
                  });
                  return;
                }
                void run("message", async () => {
                  await sendWithRestore(setInput, content, () => messageAction(content));
                });
              }}
            >
              {busy === "message" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              发送
            </Button>
            {scopeReady ? (
              <Button
                variant="secondary"
                disabled={busy !== null}
                onClick={() =>
                  void run("question", async () => {
                    await confirmScope();
                  })
                }
              >
                确认范围，开始出题
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}

      {busy === "question" && streamingStem ? (
        <Card>
          <p className="text-xs text-slate-400">正在出题…</p>
          <p className="mt-2 text-sm">{streamingStem}</p>
        </Card>
      ) : null}

      {mode === "考察" && current ? (
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <Badge tone="info">{current.difficulty}</Badge>
            {current.chapter_title ? (
              <span className="text-xs text-slate-500">章节：{current.chapter_title}</span>
            ) : null}
            {current.skipped ? <Badge tone="warning">已跳过，不计分</Badge> : null}
            <span className="text-xs text-slate-400">第 {detail?.questions.length} 题</span>
          </div>
          <p className="text-base font-medium">{current.stem}</p>
          <p className="text-xs text-slate-500">考察点：{current.points.join("；")}</p>

          {unlockMessages.map((message, index) => (
            <div key={message.id} className="rounded-lg bg-amber-50 p-3">
              <p className="text-xs font-medium text-amber-700">
                第 {index + 1} 级 {["提示", "思路", "完整答案"][index]}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-amber-900">{message.content}</p>
            </div>
          ))}

          {currentAnswer?.verdict ? (
            <div className="space-y-2 rounded-lg bg-slate-50 p-4">
              <div className="flex items-center gap-2">
                <Badge tone={VERDICT_TONES[currentAnswer.verdict] ?? "neutral"}>
                  {currentAnswer.verdict}
                </Badge>
                <span className="text-xs text-slate-400">你的作答：{currentAnswer.content}</span>
              </div>
              <p className="text-sm text-slate-700">
                {busy === "answer" && streamingComment ? streamingComment : currentAnswer.comment}
              </p>
              <p className="text-sm text-slate-600">参考答案：{currentAnswer.reference_answer}</p>
              {currentAnswer.citation_sources.length > 0 ? (
                <details className="text-xs">
                  <summary className="cursor-pointer text-slate-500">
                    引用 {currentAnswer.citation_sources.length} 处原文
                  </summary>
                  <div className="mt-2 space-y-2">
                    {currentAnswer.citation_sources.map((source) => (
                      <div key={source.label} className="rounded-lg bg-white p-2 ring-1 ring-slate-200">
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
            </div>
          ) : (
            <div className="space-y-2">
              <Textarea
                rows={4}
                placeholder="写下你的理解，答不上来可以先点提示"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              {busy === "answer" && streamingComment ? (
                <p className="text-sm text-slate-500">{streamingComment}</p>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {!currentAnswer?.verdict ? (
              <Button
                disabled={!draft.trim() || busy !== null || current.skipped}
                onClick={() =>
                  void run("answer", async () => {
                    const content = draft.trim();
                    await sendWithRestore(setDraft, content, () => answerAction(current, content));
                  })
                }
              >
                {busy === "answer" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                提交作答
              </Button>
            ) : null}

            {unlockMessages.length < 3 ? (
              <Button
                variant="secondary"
                disabled={busy !== null}
                onClick={() =>
                  void run("unlock", async () => {
                    startSpeech();
                    let parsed = "";
                    let heard = 0;
                    const streamer = new SentenceStreamer((sentence) => {
                      if (!speechEnabledRef.current) return;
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
                  })
                }
              >
                <Lightbulb className="h-4 w-4" />
                {["提示", "思路", "完整答案"][unlockMessages.length]}
              </Button>
            ) : null}

            <Button
              variant="ghost"
              disabled={busy !== null}
              onClick={() =>
                void run("question", async () => {
                  if (!currentAnswer?.verdict) await api.skipQuestion(current.id);
                  speakQuestion(await ask());
                })
              }
            >
              <RefreshCw className="h-4 w-4" />
              换一题
            </Button>

            <Button
              variant="ghost"
              disabled={busy !== null}
              onClick={() =>
                void run("question", async () => {
                  if (!currentAnswer?.verdict) await api.skipQuestion(current.id);
                  speakQuestion(await ask(shift(current.difficulty, -1)));
                })
              }
            >
              <TrendingDown className="h-4 w-4" />
              太难
            </Button>

            <Button
              variant="ghost"
              disabled={busy !== null}
              onClick={() =>
                void run("question", async () => {
                  if (!currentAnswer?.verdict) await api.skipQuestion(current.id);
                  speakQuestion(await ask(shift(current.difficulty, 1)));
                })
              }
            >
              <TrendingUp className="h-4 w-4" />
              太简单
            </Button>

            {!currentAnswer?.verdict && !current.skipped ? (
              <Button
                variant="ghost"
                disabled={busy !== null}
                onClick={() => void run("skip", () => api.skipQuestion(current.id))}
              >
                <SkipForward className="h-4 w-4" />
                跳过
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}

      {!scoping && previous.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">此前作答（{previous.length} 题）</h2>
          {previous.map((question, index) => {
            const answer = question.answers.at(-1) ?? null;
            return (
              <details key={question.id} className="rounded-xl bg-white ring-1 ring-slate-200">
                <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm">
                  <span className="shrink-0 text-xs text-slate-400">第 {index + 1} 题</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{question.stem}</span>
                  {answer?.verdict ? (
                    <Badge tone={VERDICT_TONES[answer.verdict] ?? "neutral"}>{answer.verdict}</Badge>
                  ) : question.skipped ? (
                    <Badge tone="warning">已跳过</Badge>
                  ) : null}
                </summary>
                <div className="space-y-2 border-t border-slate-100 px-4 py-3 text-sm">
                  <p className="text-xs text-slate-500">
                    {question.chapter_title ? `章节：${question.chapter_title} · ` : ""}
                    {question.difficulty} · 考察点：{question.points.join("；")}
                  </p>
                  {answer ? (
                    <>
                      <p className="text-slate-700">你的作答：{answer.content}</p>
                      {answer.comment ? <p className="text-slate-700">{answer.comment}</p> : null}
                      {answer.reference_answer ? (
                        <p className="text-slate-600">参考答案：{answer.reference_answer}</p>
                      ) : null}
                      {answer.citation_sources.length > 0 ? (
                        <details className="text-xs">
                          <summary className="cursor-pointer text-slate-500">
                            引用 {answer.citation_sources.length} 处原文
                          </summary>
                          <div className="mt-2 space-y-2">
                            {answer.citation_sources.map((source) => (
                              <div
                                key={source.label}
                                className="rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200"
                              >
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
                    </>
                  ) : (
                    <p className="text-slate-500">这题没有作答，已跳过。</p>
                  )}
                </div>
              </details>
            );
          })}
        </section>
      ) : null}

      {!scoping && mode === "答疑" ? (
        <Card className="space-y-3">
          <p className="text-sm text-slate-600">
            有不懂的可以直接问，我会基于你的资料回答。答疑内容不计入评分。
          </p>
          <Textarea
            rows={2}
            placeholder="提问…"
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
          <Button
            disabled={!input.trim() || busy !== null}
            onClick={() =>
              void run("message", async () => {
                const content = input.trim();
                await sendWithRestore(setInput, content, () => messageAction(content));
              })
            }
          >
            {busy === "message" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            提问
          </Button>
        </Card>
      ) : null}

      {evaluation ? <EvaluationCard evaluation={evaluation} /> : null}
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
            <div className="flex-1 space-y-4 overflow-y-auto px-3 pb-4 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {modeSwitch}
                {evaluateButton}
              </div>
              {body}
            </div>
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
                {body}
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
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <button
        type="button"
        className="inline-flex w-fit items-center gap-1 text-sm text-slate-500 hover:text-slate-900"
        onClick={goBack}
      >
        <ArrowLeft className="h-4 w-4" />
        返回上一级
      </button>

      <header className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{detail?.conversation.title || "对话"}</h1>
        <div className="flex items-center gap-3">
          {modeSwitch}
          {evaluateButton}
        </div>
      </header>

      {body}
    </div>
  );
}
