import { audio } from '@kit.AudioKit';
import { abilityAccessCtrl, common } from '@kit.AbilityKit';

const MAX_PCM: number = 16000 * 2 * 60;

// WAV is shared by the browser and native clients. Draft samples remain in RAM.
export function pcmWave(chunks: ArrayBuffer[], size: number): ArrayBuffer {
  const length = Math.min(MAX_PCM, size) & ~1;
  const result = new ArrayBuffer(44 + length);
  const view = new DataView(result);
  const bytes = new Uint8Array(result);
  const tag = (at: number, value: string): void => { for (let i = 0; i < value.length; i++) { bytes[at + i] = value.charCodeAt(i); } };
  tag(0, 'RIFF'); view.setUint32(4, 36 + length, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, 'data'); view.setUint32(40, length, true);
  let offset = 44;
  chunks.forEach((chunk: ArrayBuffer) => { const part = new Uint8Array(chunk).subarray(0, Math.max(0, 44 + length - offset)); bytes.set(part, offset); offset += part.length; });
  return result;
}

@Observed
export class ChatVoice {
  recording: boolean = false;
  seconds: number = 0;
  draft: ArrayBuffer | null = null;
  playingId: string = '';
  error: string = '';
  private capturer: audio.AudioCapturer | null = null;
  private renderer: audio.AudioRenderer | null = null;
  private chunks: ArrayBuffer[] = [];
  private size: number = 0;
  private sequence: number = 0;
  private timer: number = -1;
  private playSequence: number = 0;

  async begin(context: common.UIAbilityContext): Promise<void> {
    this.cancel(); this.error = '';
    const sequence = ++this.sequence;
    const permission = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(context, ['ohos.permission.MICROPHONE']);
    if (sequence !== this.sequence) { return; }
    if (permission.authResults[0] !== 0) { throw new Error('麦克风权限未开启，可在系统设置中授权后重试'); }
    const capturer = await audio.createAudioCapturer({ streamInfo: {
      samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000, channels: audio.AudioChannel.CHANNEL_1,
      sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE, encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
    }, capturerInfo: { source: audio.SourceType.SOURCE_TYPE_MIC, capturerFlags: 0 } });
    if (sequence !== this.sequence) { await capturer.release(); return; }
    this.capturer = capturer; this.chunks = []; this.size = 0; this.seconds = 0;
    capturer.on('readData', (data: ArrayBuffer) => {
      if (!this.recording || sequence !== this.sequence) { return; }
      const available = Math.min(data.byteLength, MAX_PCM - this.size) & ~1;
      if (available > 0) { this.chunks.push(data.slice(0, available)); this.size += available; }
      const seconds = Math.floor(this.size / 32000); if (seconds !== this.seconds) { this.seconds = seconds; }
      if (this.size >= MAX_PCM) { this.finish().catch((error: Error) => { this.error = error.message; }); }
    });
    this.recording = true;
    try { await capturer.start(); }
    catch (error) { this.cancel(); throw new Error((error as Error).message || '无法开始录音，请重试'); }
    this.timer = setTimeout(() => { this.finish().catch((error: Error) => { this.error = error.message; }); }, 60000);
  }
  async finish(): Promise<void> {
    if (!this.recording) { return; }
    this.recording = false; const sequence = ++this.sequence;
    if (this.timer >= 0) { clearTimeout(this.timer); this.timer = -1; }
    const capturer = this.capturer; this.capturer = null;
    try { if (capturer) { await capturer.stop(); } }
    finally { if (capturer) { await capturer.release(); } }
    if (sequence !== this.sequence) { return; }
    if (this.size < 3200) { this.chunks = []; this.size = 0; throw new Error('录音太短，请录制至少 0.1 秒'); }
    this.draft = pcmWave(this.chunks, this.size); this.chunks = []; this.size = 0;
  }
  cancel(): void {
    ++this.sequence; this.recording = false; this.draft = null; this.chunks = []; this.size = 0; this.seconds = 0;
    if (this.timer >= 0) { clearTimeout(this.timer); this.timer = -1; }
    const capturer = this.capturer; this.capturer = null;
    if (capturer) { capturer.stop().catch(() => {}).finally(() => { capturer.release().catch(() => {}); }); }
    this.stopPlayback();
  }
  async play(data: ArrayBuffer, id: string): Promise<void> {
    this.stopPlayback();
    if (data.byteLength <= 44) { throw new Error('语音内容无效'); }
    const view = new DataView(data);
    if (view.getUint32(24, true) !== 16000 || view.getUint16(22, true) !== 1 || view.getUint16(34, true) !== 16 || view.getUint32(40, true) !== data.byteLength - 44) { throw new Error('暂不支持这段语音的格式'); }
    const sequence = ++this.playSequence;
    const renderer = await audio.createAudioRenderer({ streamInfo: {
      samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000, channels: audio.AudioChannel.CHANNEL_1,
      sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE, encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
    }, rendererInfo: { usage: audio.StreamUsage.STREAM_USAGE_MUSIC, rendererFlags: 0 }, privacyType: audio.AudioPrivacyType.PRIVACY_TYPE_PRIVATE });
    if (sequence !== this.playSequence) { await renderer.release(); return; }
    this.renderer = renderer; this.playingId = id;
    try {
      await renderer.start();
      let offset = 44;
      while (offset < data.byteLength && sequence === this.playSequence) {
        const written = await renderer.write(data.slice(offset, Math.min(offset + 32000, data.byteLength)));
        if (written <= 0) { throw new Error('语音播放中断，请重试'); }
        offset += written;
      }
      if (sequence === this.playSequence) { await renderer.drain(); }
    } catch (error) { if (sequence === this.playSequence) { throw new Error((error as Error).message || '语音播放中断，请重试'); } }
    finally { if (sequence === this.playSequence) { this.stopPlayback(); } }
  }
  stopPlayback(): void {
    ++this.playSequence; this.playingId = '';
    const renderer = this.renderer; this.renderer = null;
    if (renderer) { renderer.stop().catch(() => {}).finally(() => { renderer.release().catch(() => {}); }); }
  }
}

export const chatVoice: ChatVoice = new ChatVoice();
