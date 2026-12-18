import { inputLevel } from "./live-mic";

export interface DictationSession {
  stop(): Promise<Blob>;
  cancel(): void;
}

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

/** 手动开始、手动结束的录音：不做静音自动截断，整段录音只在调用 stop 时返回。 */
export async function startDictation(): Promise<DictationSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("当前浏览器不支持麦克风采集");
  }
  if (!window.isSecureContext) {
    throw new Error("麦克风需要 HTTPS 或 localhost 才能使用");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const mimeType = MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type));
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  let context: AudioContext | null = null;
  let frame = 0;
  try {
    context = new AudioContext();
    if (context.state === "suspended") void context.resume();
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const tick = () => {
      if (!context) return;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const value of samples) {
        const diff = (value - 128) / 128;
        sum += diff * diff;
      }
      inputLevel.value = Math.min(1, Math.sqrt(sum / samples.length) / 0.12);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  } catch {
    // 电平分析不可用时静默录音，不影响转写。
    context = null;
  }

  const cleanup = () => {
    cancelAnimationFrame(frame);
    inputLevel.value = 0;
    stream.getTracks().forEach((track) => track.stop());
    void context?.close().catch(() => {});
    context = null;
  };

  recorder.start();

  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        const finish = () => {
          cleanup();
          resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
        };
        if (recorder.state === "inactive") {
          finish();
          return;
        }
        recorder.onstop = finish;
        recorder.stop();
      }),
    cancel: () => {
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      cleanup();
    },
  };
}
