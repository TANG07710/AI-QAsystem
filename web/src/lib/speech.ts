export type Voice = { id: string; name: string; gender: "female" | "male" };

export type PlayState = "idle" | "loading" | "speaking";

const TTS_MAX_CHARS = 280;

function authRedirect(response: Response): void {
  if (response.status === 401) {
    window.location.href = "/api/auth/login";
    throw new Error("未登录");
  }
}

export async function listVoices(): Promise<Voice[]> {
  const response = await fetch("/api/speech/voices");
  authRedirect(response);
  if (!response.ok) throw new Error(`加载音色失败（${response.status}）`);
  return response.json();
}

/** 按句切分，避免一次性合成整段回复导致首句等待过久。 */
export function splitSentences(text: string): string[] {
  const stripped = text
    .replace(/```[\s\S]*?```/g, "。代码见屏幕。")
    .replace(/【资料未覆盖】/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return [];
  const pieces = stripped
    .split(/(?<=[。！？!?；;])/)
    .map((piece) => piece.trim())
    .filter((piece) => /[\u4e00-\u9fa5A-Za-z0-9]/.test(piece));
  const merged: string[] = [];
  for (const piece of pieces) {
    const last = merged.at(-1);
    if (last !== undefined && (last.length < 12 || piece.length < 6) && last.length + piece.length <= TTS_MAX_CHARS) {
      merged[merged.length - 1] = last + piece;
    } else {
      merged.push(piece);
    }
  }
  return merged.flatMap((segment) =>
    segment.length <= TTS_MAX_CHARS
      ? [segment]
      : (segment.match(new RegExp(`.{1,${TTS_MAX_CHARS}}`, "gs")) ?? []),
  );
}

export class VoicePlayer {
  private queue: string[] = [];
  private voice = "vivian";
  private audio: HTMLAudioElement | null = null;
  private context: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private frame = 0;
  private generation = 0;

  onStateChange: (state: PlayState) => void = () => {};
  onLevel: (level: number) => void = () => {};

  get busy(): boolean {
    return this.queue.length > 0 || this.audio !== null;
  }

  async speak(text: string, voice: string): Promise<void> {
    this.stop();
    const sentences = splitSentences(text);
    if (sentences.length === 0) return;
    this.queue = sentences;
    this.voice = voice;
    this.generation += 1;
    const mine = this.generation;
    this.onStateChange("loading");

    let upcoming: Promise<Blob | null> | null = this.fetchSentence(this.queue.shift()!);

    while (upcoming) {
      if (mine !== this.generation) return;
      const blob = await upcoming;
      if (mine !== this.generation) return;
      upcoming = this.queue.length > 0 ? this.fetchSentence(this.queue.shift()!) : null;
      if (!blob) break;
      await this.play(blob, mine);
    }
    if (mine === this.generation) {
      this.onStateChange("idle");
      this.onLevel(0);
    }
  }

  private async fetchSentence(sentence: string): Promise<Blob | null> {
    try {
      const response = await fetch("/api/speech/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: sentence, voice: this.voice }),
      });
      if (response.status === 401) {
        window.location.href = "/api/auth/login";
        return null;
      }
      if (!response.ok) return null;
      return await response.blob();
    } catch {
      return null;
    }
  }

  private play(blob: Blob, mine: number): Promise<void> {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      this.audio = audio;
      this.onStateChange("speaking");
      this.attachAnalyser(audio);
      const done = () => {
        URL.revokeObjectURL(url);
        if (this.audio === audio) this.audio = null;
        resolve();
      };
      audio.onended = done;
      audio.onerror = done;
      void audio.play().catch(done);
      if (mine !== this.generation) done();
    });
  }

  private attachAnalyser(audio: HTMLAudioElement): void {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.analyser = this.context.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.connect(this.context.destination);
      }
      if (this.context.state === "suspended") void this.context.resume();
      const source = this.context.createMediaElementSource(audio);
      source.connect(this.analyser!);
      audio.volume = 1;
      cancelAnimationFrame(this.frame);
      const data = new Uint8Array(this.analyser!.frequencyBinCount);
      const tick = () => {
        if (this.audio !== audio || !this.analyser) return;
        this.analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) sum += (value - 128) ** 2;
        this.onLevel(Math.min(1, Math.sqrt(sum / data.length) / 40));
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    } catch {
      // 分析器不可用时静音播放也要继续，不影响朗读。
    }
  }

  stop(): void {
    this.generation += 1;
    this.queue = [];
    if (this.audio) {
      this.audio.pause();
      this.audio.src = "";
      this.audio = null;
    }
    cancelAnimationFrame(this.frame);
    this.onLevel(0);
    this.onStateChange("idle");
  }
}

export class VoiceRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];

  get recording(): boolean {
    return this.recorder?.state === "recording";
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.chunks = [];
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.start();
  }

  stop(): Promise<Blob> {
    return new Promise((resolve, reject) => {
      const recorder = this.recorder;
      if (!recorder) {
        reject(new Error("没有正在进行的录音"));
        return;
      }
      recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: recorder.mimeType || "audio/webm" });
        this.release();
        resolve(blob);
      };
      recorder.stop();
    });
  }

  release(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
  }
}

export async function transcribe(blob: Blob, hint: string): Promise<string> {
  const form = new FormData();
  form.append("file", blob, "recording.webm");
  form.append("hint", hint);
  const response = await fetch("/api/speech/asr", { method: "POST", body: form });
  authRedirect(response);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? `识别失败（${response.status}）`);
  }
  const data = (await response.json()) as { text: string };
  return data.text;
}
