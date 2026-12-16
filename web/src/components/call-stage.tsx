import { Camera, CameraOff, ChevronLeft, Loader2, Mic, Square, Video, VolumeX } from "lucide-react";
import type { RefObject } from "react";
import { cn } from "../lib/cn";
import type { PlayState, Voice } from "../lib/speech";
import { DuckAvatar } from "./duck-avatar";

type RecorderState = "idle" | "recording" | "transcribing";

interface CallStageProps {
  voices: Voice[];
  voice: string;
  onVoiceChange: (voice: string) => void;
  playState: PlayState;
  recorderState: RecorderState;
  micDisabled: boolean;
  statusHint: string;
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
  micDisabled,
  statusHint,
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
      ? "正在听你说"
      : recorderState === "transcribing"
        ? "识别中…"
        : playState === "speaking"
          ? "鸭鸭老师正在讲解"
          : playState === "loading"
            ? "正在组织声音…"
            : statusHint;

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-slate-950">
      <div className="relative h-full w-1/2 overflow-hidden">
        <DuckAvatar
          speaking={speaking}
          fit="cover"
          ring={false}
          objectPosition="50% 26%"
          className="absolute inset-0"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/5 to-slate-950/55" />

        <div className="absolute inset-x-0 bottom-4 flex flex-col items-center gap-2 px-3">
          <p className="rounded-full bg-black/45 px-3 py-0.5 text-xs text-white/80 backdrop-blur">
            {recorderState === "recording" ? "正在录音，点一下结束" : "点一下说话"}
          </p>
          <button
            type="button"
            aria-label={recorderState === "recording" ? "结束录音" : "开始录音"}
            disabled={micDisabled}
            className={cn(
              "flex h-16 w-16 items-center justify-center rounded-full shadow-lg transition",
              recorderState === "recording"
                ? "bg-rose-600 text-white shadow-rose-500/30"
                : "bg-white text-slate-900 hover:bg-white/90 disabled:cursor-not-allowed disabled:bg-white/40",
            )}
            onClick={onToggleMic}
          >
            {recorderState === "recording" ? (
              <Square className="h-5 w-5 animate-pulse" />
            ) : recorderState === "transcribing" ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Mic className="h-6 w-6" />
            )}
          </button>
          {playState !== "idle" ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs text-white/70 transition hover:text-white"
              onClick={onStopSpeaking}
            >
              <VolumeX className="h-3.5 w-3.5" />
              停止朗读
            </button>
          ) : null}
        </div>
      </div>

      <div className="relative h-full w-1/2 overflow-hidden bg-slate-900 ring-1 ring-white/10">
        {cameraOn ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            {cameraBlocked ? (
              <CameraOff className="h-7 w-7 text-white/40" />
            ) : (
              <Video className="h-7 w-7 text-white/40" />
            )}
            <p className="text-xs text-white/60">
              {cameraBlocked ? "摄像头不可用，已切换为语音通话" : "摄像头已关闭"}
            </p>
            {cameraBlocked ? null : (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-medium text-white backdrop-blur transition hover:bg-white/25"
                onClick={onToggleCamera}
              >
                <Camera className="h-3.5 w-3.5" />
                开启摄像头
              </button>
            )}
          </div>
        )}
        {cameraOn ? (
          <button
            type="button"
            aria-label="关闭摄像头"
            className="absolute bottom-4 right-4 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/70"
            onClick={onToggleCamera}
          >
            <CameraOff className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-label="退出通话"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/25"
            onClick={onExit}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">鸭鸭老师</p>
            <p className="truncate text-xs text-white/70">
              {status} · {formatDuration(seconds)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 rounded-full bg-white/15 p-1 backdrop-blur">
          {voices.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={voice === item.id}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium transition",
                voice === item.id ? "bg-white text-slate-900" : "text-white/80 hover:text-white",
              )}
              onClick={() => onVoiceChange(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
