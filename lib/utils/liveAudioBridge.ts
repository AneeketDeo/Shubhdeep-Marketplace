export function float32ToInt16Pcm(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    output[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return output;
}

export function int16PcmToFloat32(input: Int16Array): Float32Array {
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) {
    output[i] = input[i] / (input[i] < 0 ? 0x8000 : 0x7fff);
  }
  return output;
}

export function downsampleFloat32(
  samples: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16_000
): Float32Array {
  if (!Number.isFinite(inputSampleRate) || inputSampleRate <= targetSampleRate) {
    return samples;
  }
  const ratio = inputSampleRate / targetSampleRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(
      samples.length,
      Math.round((offsetResult + 1) * ratio)
    );
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += samples[i];
      count += 1;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = (base64 || '').trim();
  if (!clean) return new Uint8Array(0);
  if (typeof atob === 'function') {
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

const WORKLET_PROCESSOR_CODE = `
class Pcm16CaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs && inputs[0] && inputs[0][0];
    if (input && input.length > 0) {
      this.port.postMessage(new Float32Array(input));
    }
    return true;
  }
}
registerProcessor('pcm16-capture-processor', Pcm16CaptureProcessor);
`;

export class GeminiLiveAudioBridge {
  private captureCtx: AudioContext | null = null;
  private playbackCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private sinkGainNode: GainNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private fallbackScriptNode: ScriptProcessorNode | null = null;
  private workletBlobUrl: string | null = null;
  private nextPlaybackTime = 0;
  private activePlaybackSources: AudioBufferSourceNode[] = [];
  private speakerMuted = false;
  private micRunning = false;

  setSpeakerMuted(muted: boolean) {
    this.speakerMuted = muted;
    if (muted) {
      this.clearPlaybackQueue();
    }
  }

  /**
   * Call directly inside a user click handler before async network fetches so browsers
   * preserve user-gesture permission and AudioContext activation.
   */
  async prepareMicrophoneStream(): Promise<MediaStream> {
    if (this.mediaStream && this.mediaStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      return this.mediaStream;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new Error('Microphone capture is not supported in this browser.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.mediaStream = stream;
    return stream;
  }

  async startMicrophone(
    onPcm16Base64: (base64Pcm: string, rmsLevel: number) => void
  ): Promise<void> {
    if (this.micRunning) return;
    const stream = await this.prepareMicrophoneStream();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    let ctx: AudioContext;
    try {
      ctx = new AudioCtx({ sampleRate: 16_000 });
    } catch {
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const source = ctx.createMediaStreamSource(stream);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    silentGain.connect(ctx.destination);

    this.captureCtx = ctx;
    this.sourceNode = source;
    this.sinkGainNode = silentGain;
    this.micRunning = true;

    const emitSamples = (samples: Float32Array) => {
      if (!this.micRunning) return;
      const downsampled = downsampleFloat32(samples, ctx.sampleRate, 16_000);
      let sumSquares = 0;
      for (let i = 0; i < downsampled.length; i++) {
        sumSquares += downsampled[i] * downsampled[i];
      }
      const rms = downsampled.length > 0 ? Math.sqrt(sumSquares / downsampled.length) : 0;
      const int16 = float32ToInt16Pcm(downsampled);
      const b64 = arrayBufferToBase64(int16.buffer as ArrayBuffer);
      if (b64) onPcm16Base64(b64, Math.min(1, rms * 4));
    };

    try {
      if (ctx.audioWorklet) {
        const blob = new Blob([WORKLET_PROCESSOR_CODE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        this.workletBlobUrl = url;
        await ctx.audioWorklet.addModule(url);
        const worklet = new AudioWorkletNode(ctx, 'pcm16-capture-processor');
        worklet.port.onmessage = (ev: MessageEvent<Float32Array>) => {
          if (ev.data) emitSamples(ev.data);
        };
        source.connect(worklet);
        worklet.connect(silentGain);
        this.workletNode = worklet;
      } else {
        throw new Error('No AudioWorklet support');
      }
    } catch {
      // Fallback for browsers without Blob AudioWorklet support
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = (ev) => {
        emitSamples(ev.inputBuffer.getChannelData(0));
      };
      source.connect(processor);
      processor.connect(silentGain);
      this.fallbackScriptNode = processor;
    }
  }

  stopMicrophone() {
    this.micRunning = false;
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {}
      this.workletNode = null;
    }
    if (this.fallbackScriptNode) {
      try {
        this.fallbackScriptNode.disconnect();
      } catch {}
      this.fallbackScriptNode = null;
    }
    if (this.sinkGainNode) {
      try {
        this.sinkGainNode.disconnect();
      } catch {}
      this.sinkGainNode = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {}
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.captureCtx) {
      this.captureCtx.close().catch(() => {});
      this.captureCtx = null;
    }
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
  }

  enqueueOutputPcm24k(base64Pcm: string) {
    if (this.speakerMuted || typeof window === 'undefined') return;
    const rawBytes = base64ToUint8Array(base64Pcm);
    if (rawBytes.byteLength < 2) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.playbackCtx) {
      this.playbackCtx = new AudioCtx({ sampleRate: 24_000 });
    }
    const ctx = this.playbackCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const int16 = new Int16Array(
      rawBytes.buffer,
      rawBytes.byteOffset,
      Math.floor(rawBytes.byteLength / 2)
    );
    const float32 = int16PcmToFloat32(int16);
    const audioBuffer = ctx.createBuffer(1, float32.length, 24_000);
    audioBuffer.copyToChannel(float32 as Float32Array<ArrayBuffer>, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    if (this.nextPlaybackTime < now) {
      this.nextPlaybackTime = now;
    }
    source.start(this.nextPlaybackTime);
    this.nextPlaybackTime += audioBuffer.duration;
    this.activePlaybackSources.push(source);
    source.onended = () => {
      this.activePlaybackSources = this.activePlaybackSources.filter((s) => s !== source);
    };
  }

  clearPlaybackQueue() {
    for (const src of this.activePlaybackSources) {
      try {
        src.stop();
      } catch {}
    }
    this.activePlaybackSources = [];
    this.nextPlaybackTime = 0;
  }

  dispose() {
    this.stopMicrophone();
    this.clearPlaybackQueue();
    if (this.playbackCtx) {
      this.playbackCtx.close().catch(() => {});
      this.playbackCtx = null;
    }
  }
}
