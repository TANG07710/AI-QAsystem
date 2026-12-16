import { Loader2, Mic, Square, VolumeX } from "lucide-react";
import { cn } from "../lib/cn";
import type { PlayState, Voice } from "../lib/speech";

type RecorderState = "idle" | "recording" | "transcribing";

interface TutorStageProps {
  voices: Voice[];
  voice: string;
  onVoiceChange: (voice: string) => void;
  level: number;
  playState: PlayState;
  recorderState: RecorderState;
  micDisabled: boolean;
  statusHint: string;
  onToggleMic: () => void;
  onStopSpeaking: () => void;
}

export function TutorStage({
  voices,
  voice,
  onVoiceChange,
  level,
  playState,
  recorderState,
  micDisabled,
  statusHint,
  onToggleMic,
  onStopSpeaking,
}: TutorStageProps) {
  const speaking = playState === "speaking";
  const status =
    recorderState === "recording"
      ? "正在录音，点一下结束"
      : recorderState === "transcribing"
        ? "识别中…"
        : playState === "speaking"
          ? "老师正在讲解"
          : playState === "loading"
            ? "正在组织声音…"
            : statusHint;

  return (
    <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-stretch">
        <div className="relative mx-auto h-56 w-44 shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:mx-0">
          <img
            src="/tutor/tutor-idle.jpg"
            alt="鸭鸭老师"
            className={cn(
              "absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-100",
              speaking ? "animate-[speak-bob_1.6s_ease-in-out_infinite]" : "animate-[breathe_5s_ease-in-out_infinite]",
              speaking && level > 0.08 ? "opacity-0" : "opacity-100",
            )}
          />
          <img
            src="/tutor/tutor-talk.jpg"
            alt=""
            aria-hidden
            className={cn(
              "absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-100",
              speaking ? "animate-[speak-bob_1.6s_ease-in-out_infinite]" : "animate-[breathe_5s_ease-in-out_infinite]",
              speaking && level > 0.08 ? "opacity-100" : "opacity-0",
            )}
          />
          <div
            className={cn(
              "pointer-events-none absolute inset-0 rounded-xl ring-2 ring-sky-400/70 transition-opacity duration-150",
              speaking && "animate-[ring-pulse_1.2s_ease-in-out_infinite]",
            )}
            style={{ opacity: speaking ? 0.25 + level * 0.75 : 0 }}
          />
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
                className={cn("w-1 rounded-full transition-[height]", speaking ? "bg-sky-500" : "bg-slate-200")}
                style={{ height: `${6 + (speaking ? level * weight * 26 : 2)}px` }}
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
              aria-label={recorderState === "recording" ? "结束录音" : "开始录音"}
              disabled={micDisabled}
              className={cn(
                "flex h-14 w-14 items-center justify-center rounded-full transition",
                recorderState === "recording"
                  ? "bg-rose-600 text-white shadow-lg shadow-rose-200"
                  : "bg-slate-900 text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300",
              )}
              onClick={onToggleMic}
            >
              {recorderState === "recording" ? (
                <Square className="h-5 w-5 animate-pulse" />
              ) : recorderState === "transcribing" ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Mic className="h-5 w-5" />
              )}
            </button>
            <div className="flex flex-col">
              <span className="text-xs text-slate-500">
                {recorderState === "recording" ? "正在录音" : "点一下说话"}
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
          </div>
        </div>
      </div>
    </section>
  );
}
