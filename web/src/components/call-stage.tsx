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
  level: number;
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
  level,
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
    <div className="relative min-h-0 flex-1 overflow-hidden bg-slate-950">
      <img
        src="/tutor/tutor-idle.jpg"
        alt=""
        aria-hidden
        className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl"
      />
      <DuckAvatar
        speaking={speaking}
        level={level}
        fit="contain"
        ring={false}
        objectPosition="50% 50%"
        className="absolute inset-0"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-950/10 to-slate-950/70" />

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

      <div className="absolute bottom-3 right-3 aspect-[3/4] w-24 overflow-hidden rounded-xl bg-slate-900/80 shadow-xl ring-1 ring-white/30 sm:w-32">
        {cameraOn ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1 px-1 text-center">
            {cameraBlocked ? (
              <CameraOff className="h-5 w-5 text-white/50" />
            ) : (
              <Video className="h-5 w-5 text-white/50" />
            )}
            <span className="text-[10px] leading-tight text-white/60">
              {cameraBlocked ? "摄像头不可用" : "摄像头已关"}
            </span>
          </div>
        )}
        <button
          type="button"
          aria-label={cameraOn ? "关闭摄像头" : "开启摄像头"}
          className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/70"
          onClick={onToggleCamera}
        >
          {cameraOn ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className="absolute inset-x-0 bottom-4 flex flex-col items-center gap-1.5">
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
  );
}
