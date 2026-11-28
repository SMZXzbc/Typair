export function pcmWav(chunks, rate) {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const source = new Float32Array(length); let cursor = 0;
  for (const chunk of chunks) { source.set(chunk, cursor); cursor += chunk.length; }
  const count = Math.min(960000, Math.floor(length * 16000 / rate));
  const bytes = new ArrayBuffer(44 + count * 2), view = new DataView(bytes);
  const str = (offset, value) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  str(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, count * 2, true);
  // Average each input interval before decimation; keep recording native rate independent.
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * rate / 16000), to = Math.min(length, Math.max(from + 1, Math.floor((i + 1) * rate / 16000)));
    let sum = 0; for (let j = from; j < to; j++) sum += source[j];
    const sample = Math.max(-1, Math.min(1, sum / (to - from)));
    view.setInt16(44 + i * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
  }
  return new Blob([bytes], { type: 'audio/wav' });
}

export class VoiceRecorder {
  constructor(onTick, onLimit) { this.onTick = onTick; this.onLimit = onLimit; this.version = 0; }
  async start() {
    if (!isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error('录音需要 HTTPS 或本机 localhost。可在本机打开项目，或通过 HTTPS 访问。');
    const version = ++this.version;
    let stream, context;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
      if (version !== this.version) { stream.getTracks().forEach(t => t.stop()); return false; }
      context = new AudioContext();
      this.stream = stream; this.context = context; this.chunks = []; this.samples = 0;
      await context.audioWorklet.addModule('/voice-processor.js');
      if (version !== this.version) { stream.getTracks().forEach(t => t.stop()); await context.close(); return false; }
      const source = context.createMediaStreamSource(stream), node = new AudioWorkletNode(context, 'typair-voice');
      this.node = node; this.source = source;
      const mute = context.createGain(); mute.gain.value = 0;
      node.connect(mute).connect(context.destination); source.connect(node);
      node.port.onmessage = ({ data }) => {
        if (version !== this.version || !(data instanceof Float32Array)) return;
        const remaining = Math.ceil(context.sampleRate * 60) - this.samples;
        if (remaining <= 0) return;
        const chunk = data.length <= remaining ? data : data.slice(0, remaining);
        this.chunks.push(chunk); this.samples += chunk.length;
        if (this.samples >= context.sampleRate * 60) this.onLimit?.();
      };
      await context.resume(); this.startedAt = Date.now();
      this.timer = setInterval(() => this.onTick?.(Math.min(60, Math.floor((Date.now() - this.startedAt) / 1000))), 250);
      return true;
    } catch (error) {
      stream?.getTracks().forEach(t => t.stop()); if (context?.state !== 'closed') await context?.close().catch(() => {});
      if (version !== this.version) return false;
      this.cancel();
      if (error.name === 'NotAllowedError') throw new Error('麦克风权限未开启。请在浏览器地址栏允许麦克风后重试。');
      if (error.name === 'NotFoundError') throw new Error('未找到可用麦克风。');
      throw error;
    }
  }
  async stop() {
    const chunks = this.chunks || [], rate = this.context?.sampleRate || 16000;
    const durationMs = Math.round((this.samples || 0) * 1000 / rate);
    this.cancel();
    if (durationMs < 200) throw new Error('录音太短，请至少说半秒再结束。');
    return { blob: pcmWav(chunks, rate), durationMs };
  }
  cancel() {
    this.version++; clearInterval(this.timer); this.node?.disconnect(); this.source?.disconnect();
    this.stream?.getTracks().forEach(t => t.stop());
    this.context?.close().catch(() => {}); this.context = null; this.stream = null; this.node = null; this.source = null; this.chunks = []; this.samples = 0;
  }
}
