import { Camera, CameraOff, Loader2, Mic, MicOff, PhoneOff, VolumeX } from "lucide-react";
import type { RefObject } from "react";
import { cn } from "../lib/cn";
import type { PlayState, Voice } from "../lib/speech";
import { OrbAvatar } from "./orb-avatar";

type RecorderState = "idle" | "recording" | "transcribing";

interface CallStageProps {
  voices: Voice[];
  voice: string;
  onVoiceChange: (voice: string) => void;
  playState: PlayState;
  recorderState: RecorderState;
  micOn: boolean;
  liveText: string;
  statusHint: string;
  caption: string;
  seconds: number;
  cameraOn: boolean;
  cameraBlocked: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  onToggleCamera: () => void;
  onToggleMic: () => void;
  onStopSpeaking: () => void;
  onExit: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function CallStage({
  voices,
  voice,
  onVoiceChange,
  playState,
  recorderState,
  micOn,
  liveText,
  statusHint,
  caption,
  seconds,
  cameraOn,
  cameraBlocked,
  videoRef,
  onToggleCamera,
  onToggleMic,
  onStopSpeaking,
  onExit,
}: CallStageProps) {
  const speaking = playState === "speaking";
  const status =
    recorderState === "recording"
      ? "聆听中"
      : recorderState === "transcribing"
        ? "识别中"
        : !micOn
          ? "已暂停聆听"
          : playState === "speaking"
            ? "说话"
            : playState === "loading"
              ? "思考中"
              : statusHint;
  const active = (micOn && recorderState !== "idle") || playState !== "idle";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#eeecfa]">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 60% 46% at 50% 46%, rgba(255,164,128,0.18), rgba(238,236,250,0) 70%)",
        }}
      />

      <div className="relative flex items-start justify-between gap-3 px-4 pb-2 pt-4">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-slate-900">鸭鸭老师</p>
          <p className="truncate text-xs text-slate-500">鸭鸭学习助手 · 技术导师</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full bg-white/70 px-2.5 py-1 text-xs font-medium tabular-nums text-slate-600 ring-1 ring-slate-900/5">
            {formatDuration(seconds)}
          </span>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-rose-600"
            onClick={onExit}
          >
            <PhoneOff className="h-3.5 w-3.5" />
            结束通话
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-6">
        <OrbAvatar speaking={speaking} className="h-36 w-36 shrink-0 sm:h-52 sm:w-52" />
        <p className="mt-4 text-lg font-semibold text-slate-900">鸭鸭老师</p>
        <p className="mt-0.5 text-xs text-slate-500">技术导师</p>
        <p className={cn("mt-2 text-sm font-medium", active ? "text-orange-500" : "text-slate-400")}>
          {status}
        </p>
        {recorderState === "recording" && liveText ? (
          <p className="mt-1 line-clamp-2 max-w-md px-6 text-center text-xs text-slate-500">
            {liveText}
          </p>
        ) : null}

        <div className="absolute bottom-1 right-3 w-28 overflow-hidden rounded-xl bg-slate-900/90 shadow-lg ring-1 ring-black/10 sm:bottom-2 sm:right-5 sm:w-44">
          <div className="relative aspect-[4/3]">
            {cameraOn ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full -scale-x-100 object-cover"
              />
            ) : (
              <button
                type="button"
                aria-label={cameraBlocked ? "摄像头不可用" : "开启摄像头"}
                disabled={cameraBlocked}
                className="flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-center disabled:cursor-default"
                onClick={onToggleCamera}
              >
                {cameraBlocked ? (
                  <CameraOff className="h-4 w-4 text-white/45 sm:h-5 sm:w-5" />
                ) : (
                  <Camera className="h-4 w-4 text-white/45 sm:h-5 sm:w-5" />
                )}
                <span className="text-[10px] leading-tight text-white/55">
                  {cameraBlocked ? "摄像头不可用" : "开启摄像头"}
                </span>
              </button>
            )}
            {cameraOn ? (
              <button
                type="button"
                aria-label="关闭摄像头"
                className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/70"
                onClick={onToggleCamera}
              >
                <CameraOff className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {caption ? (
        <p className="relative mx-auto line-clamp-3 max-w-2xl px-6 pb-2 text-center text-sm leading-relaxed text-slate-700">
          <span className="font-medium text-orange-500">鸭鸭老师：</span>
          {caption}
        </p>
      ) : null}

      <div className="relative flex items-center justify-center gap-3 px-3 pb-4 pt-1">
        <div className="flex items-center gap-0.5 rounded-full bg-white/80 p-1 ring-1 ring-slate-900/5">
          {voices.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={voice === item.id}
              className={cn(
                "rounded-full px-2 py-1 text-xs font-medium transition",
                voice === item.id ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-900",
              )}
              onClick={() => onVoiceChange(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label={micOn ? "暂停聆听" : "开始聆听"}
          className={cn(
            "flex h-14 w-14 shrink-0 items-center justify-center rounded-full shadow-lg transition",
            recorderState === "recording"
              ? "bg-rose-500 text-white shadow-rose-500/30"
              : micOn
                ? "bg-slate-900 text-white hover:bg-slate-700"
                : "bg-white text-slate-500 ring-1 ring-slate-900/10 hover:text-slate-900",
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
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-slate-500 ring-1 ring-slate-900/5 transition hover:text-slate-900",
            playState === "idle" && "invisible",
          )}
          onClick={onStopSpeaking}
        >
          <VolumeX className="h-3.5 w-3.5" />
          停止朗读
        </button>
      </div>
    </div>
  );
}
