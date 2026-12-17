import { Loader2, Mic, MicOff, Video, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "../lib/cn";
import { levelBus, type PlayState, type Voice } from "../lib/speech";
import { OrbAvatar } from "./orb-avatar";

type RecorderState = "idle" | "recording" | "transcribing";

interface TutorStageProps {
  voices: Voice[];
  voice: string;
  onVoiceChange: (voice: string) => void;
  playState: PlayState;
  recorderState: RecorderState;
  micOn: boolean;
  liveText: string;
  statusHint: string;
  onToggleMic: () => void;
  onStopSpeaking: () => void;
  onStartCall: () => void;
}

export function TutorStage({
  voices,
  voice,
  onVoiceChange,
  playState,
  recorderState,
  micOn,
  liveText,
  statusHint,
  onToggleMic,
  onStopSpeaking,
  onStartCall,
}: TutorStageProps) {
  const speaking = playState === "speaking";
  const [wave, setWave] = useState(0);

  useEffect(() => {
    let last = 0;
    return levelBus.subscribe((value) => {
      const now = performance.now();
      if (now - last < 80) return;
      last = now;
      setWave(value);
    });
  }, []);

  const status =
    recorderState === "recording"
      ? liveText || "正在听你说…（停顿后自动发送）"
      : recorderState === "transcribing"
        ? "识别中…"
        : playState === "speaking"
          ? "老师正在讲解"
          : playState === "loading"
            ? "正在组织声音…"
            : !micOn
              ? "已暂停聆听，点麦克风继续"
              : statusHint;

  return (
    <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-stretch">
        <div
          className="flex h-56 w-full shrink-0 items-center justify-center rounded-xl sm:w-52"
          style={{
            background:
              "radial-gradient(ellipse at 50% 42%, #f2effb 0%, #eef3f7 70%, #f7f5fc 100%)",
          }}
        >
          <OrbAvatar speaking={speaking} className="h-36 w-36" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div>
            <p className="text-base font-semibold">鸭鸭老师</p>
            <p className="text-xs text-slate-500">鸭鸭学习助手 · 技术导师</p>
          </div>

          <p className="min-h-5 text-sm text-slate-600">{status}</p>

          <div className="flex items-center gap-1.5" aria-label="波形">
            {[0.35, 0.7, 1, 0.55, 0.8, 0.4].map((weight, index) => (
              <span
                key={index}
                className={cn(
                  "w-1 rounded-full transition-[height]",
                  speaking ? "bg-sky-500" : recorderState === "recording" ? "bg-rose-400" : "bg-slate-200",
                )}
                style={{
                  height: `${6 + ((speaking || recorderState === "recording") ? wave * weight * 26 : 2)}px`,
                }}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {voices.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={voice === item.id}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition",
                  voice === item.id
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 text-slate-600 hover:border-slate-400",
                )}
                onClick={() => onVoiceChange(item.id)}
              >
                {item.name}
                <span className="ml-1 opacity-60">{item.gender === "male" ? "男" : "女"}</span>
              </button>
            ))}
          </div>

          <div className="mt-auto flex items-center gap-3 pt-1">
            <button
              type="button"
              aria-label={micOn ? "暂停聆听" : "开始聆听"}
              className={cn(
                "flex h-14 w-14 items-center justify-center rounded-full transition",
                recorderState === "recording"
                  ? "bg-rose-500 text-white shadow-lg shadow-rose-200"
                  : micOn
                    ? "bg-slate-900 text-white hover:bg-slate-700"
                    : "bg-white text-slate-500 ring-1 ring-slate-300 hover:text-slate-900",
              )}
              onClick={onToggleMic}
            >
              {recorderState === "transcribing" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : micOn ? (
                <Mic className={cn("h-5 w-5", recorderState === "recording" && "animate-pulse")} />
              ) : (
                <MicOff className="h-5 w-5" />
              )}
            </button>
            <div className="flex flex-col">
              <span className="text-xs text-slate-500">
                {recorderState === "recording"
                  ? "正在听你说"
                  : micOn
                    ? "我在听，直接说"
                    : "已暂停聆听"}
              </span>
              {playState !== "idle" ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-600"
                  onClick={onStopSpeaking}
                >
                  <VolumeX className="h-3.5 w-3.5" />
                  停止朗读
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-sky-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-sky-500"
              onClick={onStartCall}
            >
              <Video className="h-4 w-4" />
              视频对话
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
