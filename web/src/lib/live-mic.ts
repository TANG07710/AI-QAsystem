export type MicState = "off" | "listening" | "speech";

/** 麦克风实时输入电平（0~1），录音跳动条直接订阅它，不走 React 状态避免整页重渲染。 */
export const inputLevel = { value: 0 };

interface LiveCallbacks {
  onState?: (state: MicState) => void;
  onSpeechStart?: () => void;
  onPartial?: (blob: Blob) => void;
  onUtterance?: (blob: Blob) => void;
}

const FRAME = 2048;
const SILENCE_FRAMES = 5;
const PREROLL_FRAMES = 2;
const MAX_FRAMES = 160;
const PARTIAL_EVERY = 12;

/** 把任意采样率的浮点帧重采样到 16k 并编码成 WAV。 */
function encodeWav(chunks: Float32Array[], sourceRate: number): Blob {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  const ratio = sourceRate / 16000;
  const count = Math.max(1, Math.floor(merged.length / ratio));
  const pcm = new Int16Array(count);
  for (let index = 0; index < count; index += 1) {
    const sample = ratio === 1 ? merged[index] : merged[Math.floor(index * ratio)];
    pcm[index] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
  }
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const write = (at: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(at + index, text.charCodeAt(index));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  new Int16Array(buffer, 44).set(pcm);
  return new Blob([buffer], { type: "audio/wav" });
}

/**
 * 实时采集 + 能量 VAD：一直听，检测到停顿自动切出一句交给识别。
 * 说话时提高阈值并延长起音判定，降低外放被识别成插话的概率。
 */
export class LiveListener {
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private gain: GainNode | null = null;
  private active = false;
  private starting = false;
  private state: MicState = "off";
  private speaking = false;
  private preroll: Float32Array[] = [];
  private frames: Float32Array[] = [];
  private silenceFrames = 0;
  private speechFrames = 0;
  private voicedFrames = 0;
  private onsetStreak = 0;
  private partialCountdown = PARTIAL_EVERY;
  private cooldownUntil = 0;

  constructor(private readonly callbacks: LiveCallbacks) {}

  get micState(): MicState {
    return this.state;
  }

  get started(): boolean {
    return this.active;
  }

  setSpeaking(value: boolean): void {
    this.speaking = value;
  }

  async start(): Promise<void> {
    if (this.active || this.starting) return;
    this.starting = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("当前浏览器不支持麦克风采集");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!window.isSecureContext) {
        stream.getTracks().forEach((track) => track.stop());
        throw new Error("麦克风需要 HTTPS 或 localhost 才能使用");
      }
      const context = new AudioContext({ sampleRate: 16000 });
      const source = context.createMediaStreamSource(stream);
      const processor = context.createScriptProcessor(FRAME, 1, 1);
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(processor);
      processor.connect(gain);
      gain.connect(context.destination);
      processor.onaudioprocess = (event) => {
        if (!this.active) return;
        this.handleFrame(new Float32Array(event.inputBuffer.getChannelData(0)));
      };
      if (context.state === "suspended") void context.resume();
      this.stream = stream;
      this.context = context;
      this.processor = processor;
      this.gain = gain;
      this.active = true;
      this.setState("listening");
    } finally {
      this.starting = false;
    }
  }

  stop(): void {
    this.active = false;
    this.frames = [];
    this.preroll = [];
    this.silenceFrames = 0;
    this.speechFrames = 0;
    this.voicedFrames = 0;
    this.onsetStreak = 0;
    this.processor?.disconnect();
    if (this.processor) this.processor.onaudioprocess = null;
    this.gain?.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.context?.close().catch(() => {});
    this.context = null;
    this.processor = null;
    this.gain = null;
    inputLevel.value = 0;
    this.setState("off");
  }

  private setState(state: MicState): void {
    if (this.state === state) return;
    this.state = state;
    this.callbacks.onState?.(state);
  }

  private handleFrame(frame: Float32Array): void {
    let sum = 0;
    for (let index = 0; index < frame.length; index += 1) sum += frame[index] * frame[index];
    const rms = Math.sqrt(sum / frame.length);
    inputLevel.value = Math.min(1, rms / 0.12);
    const onset = this.speaking ? 0.03 : 0.018;
    const release = this.speaking ? 0.02 : 0.009;

    if (this.state !== "speech") {
      this.preroll.push(frame);
      if (this.preroll.length > PREROLL_FRAMES) this.preroll.shift();
      const inCooldown = performance.now() < this.cooldownUntil;
      this.onsetStreak = !inCooldown && rms >= onset ? this.onsetStreak + 1 : 0;
      const needed = this.speaking ? 3 : 2;
      if (this.onsetStreak >= needed) {
        this.frames = [...this.preroll, frame];
        this.preroll = [];
        this.silenceFrames = 0;
        this.speechFrames = this.frames.length;
        this.voicedFrames = this.frames.length;
        this.onsetStreak = 0;
        this.partialCountdown = PARTIAL_EVERY;
        this.setState("speech");
        this.callbacks.onSpeechStart?.();
      }
      return;
    }

    this.frames.push(frame);
    this.speechFrames += 1;
    if (rms >= release) this.voicedFrames += 1;
    this.silenceFrames = rms < release ? this.silenceFrames + 1 : 0;
    this.partialCountdown -= 1;
    if (this.partialCountdown <= 0 && this.speechFrames >= 10) {
      this.partialCountdown = PARTIAL_EVERY;
      this.callbacks.onPartial?.(this.wav(this.frames));
    }
    if (this.silenceFrames >= SILENCE_FRAMES || this.speechFrames >= MAX_FRAMES) {
      this.finish();
    }
  }

  /** 手动结束时把当前还没说完的一段立即切出来交给识别。 */
  flush(): void {
    if (!this.active) return;
    if (this.state === "speech") this.finish();
    else this.preroll = [];
  }

  private resetUtterance(): void {
    this.frames = [];
    this.preroll = [];
    this.silenceFrames = 0;
    this.speechFrames = 0;
    this.voicedFrames = 0;
    this.onsetStreak = 0;
  }

  private wav(frames: Float32Array[]): Blob {
    return encodeWav(frames, this.context?.sampleRate ?? 16000);
  }

  private finish(): void {
    const frames = this.frames;
    const voiced = this.voicedFrames;
    const frameCount = this.frames.length;
    this.resetUtterance();
    this.cooldownUntil = performance.now() + 400;
    this.setState("listening");
    if (frameCount >= 6 && voiced >= 4) {
      this.callbacks.onUtterance?.(this.wav(frames));
    }
  }
}
