import {
  Camera,
  CameraOff,
  Loader2,
  Mic,
  MicOff,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneOff,
  VolumeX,
} from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { cn } from "../lib/cn";
import type { PlayState, Voice } from "../lib/speech";
import { OrbAvatar } from "./orb-avatar";
import { VoiceBars } from "./voice-bars";

type RecorderState = "idle" | "recording" | "transcribing";

export interface CaptionEntry {
  id: string;
  role: "assistant" | "user";
  text: string;
  live?: boolean;
}

interface CallStageProps {
  voices: Voice[];
  voice: string;
  onVoiceChange: (voice: string) => void;
  playState: PlayState;
  recorderState: RecorderState;
  micOn: boolean;
  liveText: string;
  statusHint: string;
  captions: CaptionEntry[];
  seconds: number;
  cameraOn: boolean;
  cameraBlocked: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onToggleCamera: () => void;
  onToggleMic: () => void;
  onStopSpeaking: () => void;
  onExit: () => void;
}

const CAPTION_INTERVAL_MS = 6000;

function CaptionCarousel({ items }: { items: CaptionEntry[] }) {
  const last = items.at(-1);
  const lastId = last?.id ?? "";
  const live = last?.live ?? false;
  const [index, setIndex] = useState(Math.max(0, items.length - 1));

  useEffect(() => {
    setIndex(Math.max(0, items.length - 1));
  }, [lastId, items.length]);

  useEffect(() => {
    if (items.length <= 1 || live) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % items.length);
    }, CAPTION_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [items.length, lastId, live]);

  if (items.length === 0) return null;
  const item = items[Math.min(index, items.length - 1)];

  return (
    <div className="glass-panel relative mx-auto mb-2 max-w-2xl rounded-2xl px-5 py-2.5 text-center text-sm leading-relaxed text-slate-700">
      <p key={item.id} className="caption-swap line-clamp-3">
        <span
          className={cn(
            "font-medium",
            item.role === "assistant" ? "text-orange-500" : "text-sky-600",
          )}
        >
          {item.role === "assistant" ? "猫猫老师：" : "我："}
        </span>
        {item.text}
      </p>
      {items.length > 1 ? (
        <div className="mt-1 flex justify-center gap-1">
          {items.map((entry, dotIndex) => (
            <span
              key={entry.id}
              className={cn(
                "h-1 w-1 rounded-full transition",
                dotIndex === index ? "bg-slate-500" : "bg-slate-300/70",
              )}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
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
  captions,
  seconds,
  cameraOn,
  cameraBlocked,
  videoRef,
  panelOpen,
  onTogglePanel,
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
        : playState === "speaking"
          ? "说话"
          : playState === "loading"
            ? "思考中"
            : statusHint;
  const active = (micOn && recorderState !== "idle") || playState !== "idle";

  return (
    <div className="liquid-glass-scene relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -left-[12%] top-[-14%] h-[46vw] w-[46vw] animate-[glass-drift-a_46s_ease-in-out_infinite] rounded-full blur-[80px]"
          style={{ background: "rgba(255,202,214,0.55)" }}
        />
        <div
          className="absolute -right-[10%] top-[-8%] h-[42vw] w-[42vw] animate-[glass-drift-b_54s_ease-in-out_infinite] rounded-full blur-[80px]"
          style={{ background: "rgba(206,215,255,0.6)" }}
        />
        <div
          className="absolute -bottom-[18%] left-[6%] h-[40vw] w-[40vw] animate-[glass-drift-b_62s_ease-in-out_infinite] rounded-full blur-[80px]"
          style={{ background: "rgba(210,244,232,0.55)" }}
        />
        <div
          className="absolute bottom-[-10%] right-[2%] h-[34vw] w-[34vw] animate-[glass-drift-a_58s_ease-in-out_infinite] rounded-full blur-[80px]"
          style={{ background: "rgba(226,216,255,0.5)" }}
        />
        <div className="liquid-glass-grain absolute inset-0" />
      </div>

      <div className="relative flex items-start justify-between gap-3 px-4 pb-2 pt-4">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-slate-900">猫猫老师</p>
          <p className="truncate text-xs text-slate-500">猫猫学习助手 · 技术导师</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label={panelOpen ? "收起对话栏" : "展开对话栏"}
            title={panelOpen ? "收起对话栏" : "展开对话栏"}
            className="glass-panel hidden h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:text-slate-900 lg:flex"
            onClick={onTogglePanel}
          >
            {panelOpen ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
          <span className="glass-panel rounded-full px-2.5 py-1 text-xs font-medium tabular-nums text-slate-600">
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
        <OrbAvatar speaking={speaking} reflection className="h-40 w-40 shrink-0 sm:h-56 sm:w-56" />
        <p className="mt-4 text-lg font-semibold text-slate-900">猫猫老师</p>
        <p className="mt-0.5 text-xs text-slate-500">技术导师</p>
        <p className={cn("mt-2 text-sm font-medium", active ? "text-orange-500" : "text-slate-400")}>
          {status}
        </p>
        {micOn ? <VoiceBars count={32} className="mt-3" /> : null}
        {recorderState === "recording" && liveText ? (
          <p className="mt-1 line-clamp-2 max-w-md px-6 text-center text-xs text-slate-500">
            {liveText}
          </p>
        ) : null}

        <div className="absolute bottom-1 right-3 w-40 overflow-hidden rounded-2xl bg-white/40 shadow-xl ring-1 ring-white/70 backdrop-blur-md sm:bottom-3 sm:right-5 sm:w-72">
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
                  <CameraOff className="h-4 w-4 text-slate-400 sm:h-5 sm:w-5" />
                ) : (
                  <Camera className="h-4 w-4 text-slate-400 sm:h-5 sm:w-5" />
                )}
                <span className="text-[10px] leading-tight text-slate-500">
                  {cameraBlocked ? "摄像头不可用" : "开启摄像头"}
                </span>
              </button>
            )}
            {cameraOn ? (
              <button
                type="button"
                aria-label="关闭摄像头"
                className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/50 text-white transition hover:bg-black/70"
                onClick={onToggleCamera}
              >
                <CameraOff className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <CaptionCarousel items={captions} />

      <div className="relative flex items-center justify-center gap-3 px-3 pb-4 pt-1">
        <div className="glass-panel flex items-center gap-0.5 rounded-full p-1">
          {voices.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={voice === item.id}
              className={cn(
                "rounded-full px-2 py-1 text-xs font-medium transition",
                voice === item.id
                  ? "bg-slate-900/85 text-white shadow-sm"
                  : "text-slate-500 hover:text-slate-900",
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
                : "glass-panel text-slate-500 hover:text-slate-900",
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
            "glass-panel inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-900",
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
