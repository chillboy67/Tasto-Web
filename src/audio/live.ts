import { PianoSampler } from './sampler';
import { readAudioTelemetry, type AudioRuntimeTelemetry } from './diagnostics';

export class LivePiano {
  private context?: AudioContext;
  private sampler?: PianoSampler;
  private preparing?: Promise<void>;
  private ready = false;
  private disposed = false;
  private volume = 1;

  constructor(private readonly onInterrupted: () => void) {}

  setVolume(volume: number): void {
    this.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
    this.sampler?.setVolume(this.volume);
  }

  prepare(): Promise<void> {
    if (this.disposed) return Promise.reject(new Error('实时钢琴已释放'));
    if (this.preparing) return this.preparing;
    if (this.ready && this.context?.state === 'running') return Promise.resolve();

    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.sampler = new PianoSampler(this.context);
        this.sampler.setVolume(this.volume);
        this.context.addEventListener('statechange', this.handleStateChange);
      }
      const context = this.context;
      const resumed = context.resume();
      const loaded = this.sampler!.preload();
      const pending = Promise.all([resumed, loaded]).then(() => {
        if (this.disposed) throw new Error('实时钢琴已释放');
        if (context.state !== 'running') throw new Error('音频上下文未运行');
        this.ready = true;
      }).finally(() => {
        if (this.preparing === pending) this.preparing = undefined;
      });
      this.preparing = pending;
      return pending;
    } catch (error) {
      return Promise.reject(error);
    }
  }

  noteOn(midi: number, velocity = 100): string | undefined {
    if (this.disposed || !this.ready || this.context?.state !== 'running') return;
    return this.sampler?.noteOn(midi, velocity);
  }

  playTimedNote(midi: number, velocity: number, durationSeconds: number, delaySeconds = 0): void {
    if (this.disposed || !this.ready || !this.context || this.context.state !== 'running') return;
    const start = this.context.currentTime + Math.max(0, delaySeconds);
    const end = start + Math.max(0.08, durationSeconds);
    this.sampler?.schedule(midi, velocity, start, end, 0);
  }

  noteOff(id: string): void {
    this.sampler?.noteOff(id);
  }

  silence(): void {
    this.sampler?.silence();
  }

  getTelemetry(manualCalibrationMs = 0): AudioRuntimeTelemetry {
    return readAudioTelemetry(this.context, manualCalibrationMs, this.sampler?.getStats());
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ready = false;
    this.context?.removeEventListener('statechange', this.handleStateChange);
    this.sampler?.dispose();
    if (this.context) void this.context.close().catch(() => {});
  }

  private readonly handleStateChange = (): void => {
    if (this.disposed || this.context?.state === 'running') return;
    this.ready = false;
    this.silence();
    this.onInterrupted();
  };
}
