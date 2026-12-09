const firstMidi = 21;
const sampleNames = Array.from({ length: 30 }, (_, index) => {
  const midi = firstMidi + index * 3;
  const pitch = ['C', 'Ds', 'Fs', 'A'][midi % 12 / 3];
  return `${pitch}${Math.floor(midi / 12) - 1}.mp3`;
});

interface Voice {
  source: AudioBufferSourceNode;
  envelope: GainNode;
  gate: GainNode;
  start: number;
  stop: number;
  id?: string;
  level?: number;
}

let nextSamplerId = 0;

const fadeSeconds = 0.006;
const maxVoices = 64;

export class PianoSampler {
  private readonly context: AudioContext;
  private readonly samples = new Map<number, AudioBuffer>();
  private readonly voices = new Set<Voice>();
  private readonly abort = new AbortController();
  private loading?: Promise<void>;
  private readonly liveVoices = new Map<string, Voice>();
  private readonly samplerId = ++nextSamplerId;
  private nextVoiceId = 0;
  private peakVoices = 0;
  private outputGain = 1;

  constructor(context: AudioContext) {
    this.context = context;
  }

  getStats(): { activeVoices: number; peakVoices: number; maxVoices: number; decodedSampleCount: number } {
    return {
      activeVoices: this.voices.size,
      peakVoices: this.peakVoices,
      maxVoices,
      decodedSampleCount: this.samples.size,
    };
  }

  setVolume(volume: number): void {
    const clamped = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
    this.outputGain = clamped;
    if (this.abort.signal.aborted) return;
    const now = this.context.currentTime;
    for (const voice of this.voices) {
      if (voice.stop <= now) continue;
      voice.gate.gain.cancelScheduledValues(now);
      voice.gate.gain.setValueAtTime(clamped, now);
      const fadeStart = Math.max(now, voice.stop - fadeSeconds);
      voice.gate.gain.setValueAtTime(clamped, fadeStart);
      voice.gate.gain.linearRampToValueAtTime(0, voice.stop);
    }
  }

  preload(): Promise<void> {
    if (this.abort.signal.aborted) return Promise.reject(new Error('钢琴采样器已释放'));
    if (!this.loading) {
      const requests = sampleNames.map(async (name, index) => {
        if (this.samples.has(index)) return;
        const response = await fetch(`${import.meta.env.BASE_URL}samples/${name}`, { signal: this.abort.signal });
        if (!response.ok) throw new Error(`钢琴采样 ${name} 加载失败 (${response.status})`);
        const buffer = await this.context.decodeAudioData(await response.arrayBuffer());
        if (!this.abort.signal.aborted) this.samples.set(index, buffer);
      });
      this.loading = Promise.allSettled(requests).then(results => {
        const failure = results.find(result => result.status === 'rejected');
        if (failure) {
          this.loading = undefined;
          throw failure.reason;
        }
        if (this.abort.signal.aborted) throw new Error('钢琴采样器已释放');
      });
    }
    return this.loading;
  }

  schedule(midi: number, velocity: number, start: number, end: number, offsetSeconds: number, cutoff = Infinity): void {
    const when = Math.max(this.context.currentTime, start);
    if (this.abort.signal.aborted || velocity <= 0 || when >= Math.min(end, cutoff)) return;
    const index = Math.min(sampleNames.length - 1, Math.max(0, Math.round((midi - firstMidi) / 3)));
    const buffer = this.samples.get(index);
    if (!buffer) return;
    const rate = 2 ** ((midi - firstMidi - 3 * index) / 12);
    const offset = Math.max(0, offsetSeconds + (when - start)) * rate;
    if (offset >= buffer.duration) return;

    const release = 0.45;
    const stop = Math.min(end + release, cutoff, when + (buffer.duration - offset) / rate);
    this.reserveVoice(when);

    const source = this.context.createBufferSource();
    const envelope = this.context.createGain();
    const gate = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(envelope).connect(gate).connect(this.context.destination);
    const level = 0.55 * (Math.min(127, velocity) / 127) ** 1.45;
    const attackEnd = Math.min(end, when + (offset > 0 ? fadeSeconds : 0.001));
    envelope.gain.setValueAtTime(0, when);
    envelope.gain.linearRampToValueAtTime(level, attackEnd);
    envelope.gain.setValueAtTime(level, end);
    envelope.gain.exponentialRampToValueAtTime(level * 0.001, end + release);
    gate.gain.setValueAtTime(this.outputGain, when);
    gate.gain.setValueAtTime(this.outputGain, Math.max(when, stop - fadeSeconds));
    gate.gain.linearRampToValueAtTime(0, stop);

    const voice = { source, envelope, gate, start: when, stop };
    this.voices.add(voice);
    if (this.voices.size > this.peakVoices) this.peakVoices = this.voices.size;
    source.onended = () => this.disconnect(voice);
    source.start(when, offset);
    source.stop(stop);
  }

  noteOn(midi: number, velocity = 100): string | undefined {
    if (this.abort.signal.aborted || !Number.isFinite(midi) || !Number.isFinite(velocity) || velocity <= 0) return;
    const index = Math.min(sampleNames.length - 1, Math.max(0, Math.round((midi - firstMidi) / 3)));
    const buffer = this.samples.get(index);
    if (!buffer) return;
    const rate = 2 ** ((midi - firstMidi - 3 * index) / 12);
    const when = this.context.currentTime;
    const stop = when + buffer.duration / rate;
    this.reserveVoice(when);

    const source = this.context.createBufferSource();
    const envelope = this.context.createGain();
    const gate = this.context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(envelope).connect(gate).connect(this.context.destination);
    const level = 0.55 * (Math.min(127, velocity) / 127) ** 1.45;
    envelope.gain.setValueAtTime(0, when);
    envelope.gain.linearRampToValueAtTime(level, when + 0.001);
    gate.gain.setValueAtTime(this.outputGain, when);
    gate.gain.setValueAtTime(this.outputGain, Math.max(when, stop - fadeSeconds));
    gate.gain.linearRampToValueAtTime(0, stop);

    const id = `${this.samplerId}:${++this.nextVoiceId}`;
    const voice = { source, envelope, gate, start: when, stop, id, level };
    this.voices.add(voice);
    if (this.voices.size > this.peakVoices) this.peakVoices = this.voices.size;
    this.liveVoices.set(id, voice);
    source.onended = () => this.disconnect(voice);
    source.start(when, 0);
    source.stop(stop);
    return id;
  }

  noteOff(voiceId: string): void {
    const voice = this.liveVoices.get(voiceId);
    if (!voice) return;
    this.liveVoices.delete(voiceId);
    const when = this.context.currentTime;
    if (voice.stop <= when) return;
    const level = voice.level! * Math.min(1, Math.max(0, (when - voice.start) / 0.001));
    voice.envelope.gain.cancelScheduledValues(when);
    voice.envelope.gain.setValueAtTime(level, when);
    voice.envelope.gain.exponentialRampToValueAtTime(Math.max(level * 0.001, 0.000001), when + 0.45);
    voice.stop = Math.min(voice.stop, when + 0.45);
    voice.source.stop(voice.stop);
  }

  private reserveVoice(when: number): void {
    const overlapping = [...this.voices].filter(voice => voice.start <= when && voice.stop > when);
    if (overlapping.length < maxVoices) return;
    const oldest = overlapping.reduce((a, b) => a.start <= b.start ? a : b);
    const fadeEnd = Math.min(oldest.stop, when + fadeSeconds);
    oldest.gate.gain.cancelScheduledValues(when);
    oldest.gate.gain.setValueAtTime(this.outputGain, when);
    oldest.gate.gain.linearRampToValueAtTime(0, fadeEnd);
    oldest.source.stop(fadeEnd);
    oldest.stop = when;
    if (oldest.id) this.liveVoices.delete(oldest.id);
  }

  private disconnect(voice: Voice): void {
    voice.source.onended = null;
    voice.source.disconnect();
    voice.envelope.disconnect();
    voice.gate.disconnect();
    this.voices.delete(voice);
    if (voice.id) this.liveVoices.delete(voice.id);
  }

  silence(): void {
    for (const voice of this.voices) {
      voice.source.stop();
      this.disconnect(voice);
    }
  }

  dispose(): void {
    this.abort.abort();
    this.silence();
    this.samples.clear();
  }
}
