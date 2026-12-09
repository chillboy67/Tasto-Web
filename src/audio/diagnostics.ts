/**
 * 音频延迟、采样率、运行环境与离线状态诊断模块（《开发文档》第 9.2 / 10.3 / 13.2 条）。
 * 所有延迟字段仅在底层 AudioContext 明确提供有限数值时展示，不支持时明确标为“未校准”，绝不伪造精度。
 */

export type AudioOutputProfile = 'wired' | 'bluetooth' | 'speaker';

export interface AudioOutputProfileOption {
  id: AudioOutputProfile;
  label: string;
  recommendedCalibrationMs: number;
  note: string;
}

export const AUDIO_OUTPUT_PROFILES: readonly AudioOutputProfileOption[] = [
  {
    id: 'wired',
    label: '有线耳机 / 外置声卡',
    recommendedCalibrationMs: 0,
    note: '低延迟直连输出，默认补偿 0 ms，按实测微调',
  },
  {
    id: 'speaker',
    label: '内置扬声器',
    recommendedCalibrationMs: 0,
    note: '常规系统输出，默认补偿 0 ms',
  },
  {
    id: 'bluetooth',
    label: '蓝牙耳机 / 蓝牙音箱',
    recommendedCalibrationMs: 120,
    note: '蓝牙编解码通常增加 80–220 ms 音频输出延迟，建议先试弹并微调补偿',
  },
] as const;

export function isAudioOutputProfile(value: unknown): value is AudioOutputProfile {
  return value === 'wired' || value === 'bluetooth' || value === 'speaker';
}

export interface DesktopRuntimeInfo {
  isElectron: boolean;
  platform: string;
  arch: string;
  protocol: string;
  electronVersion?: string;
  chromeVersion?: string;
}

export interface AudioRuntimeTelemetry {
  webAudioSupported: boolean;
  contextState: AudioContextState | 'uninitialized';
  sampleRate: number | null;
  baseLatencyMs: number | null;
  outputLatencyMs: number | null;
  estimatedTotalLatencyMs: number | null;
  outputTimestampSupported: boolean;
  calibrationStatus: 'manual' | 'hardware_reported' | 'uncalibrated';
  calibrationLabel: string;
  activeVoices: number;
  peakVoices: number;
  maxVoices: number;
  decodedSampleCount: number;
}

export interface OfflineEnvironmentStatus {
  online: boolean;
  protocol: string;
  isFileProtocol: boolean;
  serviceWorkerStatus: 'electron_protocol' | 'active' | 'installing' | 'unregistered' | 'unsupported';
  desktopRuntime: DesktopRuntimeInfo;
}

declare global {
  interface Window {
    desktopRuntime?: {
      isElectron: true;
      platform: string;
      arch: string;
      protocol: string;
      electronVersion?: string;
      chromeVersion?: string;
    };
  }
}

export function getDesktopRuntimeInfo(): DesktopRuntimeInfo {
  const protocol = typeof window !== 'undefined' && window.location ? window.location.protocol : 'unknown:';
  const bridge = typeof window !== 'undefined' ? window.desktopRuntime : undefined;
  if (bridge?.isElectron) {
    return {
      isElectron: true,
      platform: bridge.platform || 'unknown',
      arch: bridge.arch || 'unknown',
      protocol: bridge.protocol || protocol,
      electronVersion: bridge.electronVersion,
      chromeVersion: bridge.chromeVersion,
    };
  }
  const navPlatform = typeof navigator !== 'undefined' ? navigator.platform || 'browser' : 'node';
  return {
    isElectron: false,
    platform: navPlatform,
    arch: 'browser',
    protocol,
  };
}

export function readAudioTelemetry(
  context: AudioContext | undefined,
  manualCalibrationMs: number,
  voiceStats?: { activeVoices: number; peakVoices: number; maxVoices: number; decodedSampleCount: number },
): AudioRuntimeTelemetry {
  const webAudioSupported = typeof AudioContext !== 'undefined';
  const sampleRate = context && Number.isFinite(context.sampleRate) ? context.sampleRate : null;

  const rawBase = context && 'baseLatency' in context ? (context as AudioContext & { baseLatency?: number }).baseLatency : undefined;
  const rawOutput = context && 'outputLatency' in context ? (context as AudioContext & { outputLatency?: number }).outputLatency : undefined;

  const baseLatencyMs = typeof rawBase === 'number' && Number.isFinite(rawBase) && rawBase >= 0 ? Math.round(rawBase * 10000) / 10 : null;
  const outputLatencyMs =
    typeof rawOutput === 'number' && Number.isFinite(rawOutput) && rawOutput > 0
      ? Math.round(rawOutput * 10000) / 10
      : null;

  const estimatedTotalLatencyMs =
    baseLatencyMs !== null || outputLatencyMs !== null
      ? Math.round(((baseLatencyMs ?? 0) + (outputLatencyMs ?? 0)) * 10) / 10
      : null;

  const outputTimestampSupported = Boolean(context && typeof context.getOutputTimestamp === 'function');

  let calibrationStatus: AudioRuntimeTelemetry['calibrationStatus'] = 'uncalibrated';
  let calibrationLabel = '未校准（系统未提供输出延迟或尚未设置补偿）';

  if (manualCalibrationMs !== 0) {
    calibrationStatus = 'manual';
    calibrationLabel = `手动补偿 ${manualCalibrationMs > 0 ? '+' : ''}${manualCalibrationMs} ms`;
  } else if (outputLatencyMs !== null) {
    calibrationStatus = 'hardware_reported';
    calibrationLabel = `硬件上报输出延迟 ${outputLatencyMs} ms`;
  } else if (baseLatencyMs !== null) {
    calibrationStatus = 'uncalibrated';
    calibrationLabel = `未校准（仅检测到基础缓冲 ${baseLatencyMs} ms，输出延迟未知）`;
  }

  return {
    webAudioSupported,
    contextState: context ? context.state : 'uninitialized',
    sampleRate,
    baseLatencyMs,
    outputLatencyMs,
    estimatedTotalLatencyMs,
    outputTimestampSupported,
    calibrationStatus,
    calibrationLabel,
    activeVoices: voiceStats?.activeVoices ?? 0,
    peakVoices: voiceStats?.peakVoices ?? 0,
    maxVoices: voiceStats?.maxVoices ?? 64,
    decodedSampleCount: voiceStats?.decodedSampleCount ?? 0,
  };
}

export async function inspectOfflineEnvironment(): Promise<OfflineEnvironmentStatus> {
  const desktopRuntime = getDesktopRuntimeInfo();
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const isFileProtocol = desktopRuntime.protocol === 'file:';

  if (desktopRuntime.isElectron) {
    return {
      online,
      protocol: desktopRuntime.protocol,
      isFileProtocol,
      serviceWorkerStatus: 'electron_protocol',
      desktopRuntime,
    };
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return {
      online,
      protocol: desktopRuntime.protocol,
      isFileProtocol,
      serviceWorkerStatus: 'unsupported',
      desktopRuntime,
    };
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const status: OfflineEnvironmentStatus['serviceWorkerStatus'] = registration?.active
      ? 'active'
      : registration?.installing || registration?.waiting
        ? 'installing'
        : 'unregistered';
    return {
      online,
      protocol: desktopRuntime.protocol,
      isFileProtocol,
      serviceWorkerStatus: status,
      desktopRuntime,
    };
  } catch {
    return {
      online,
      protocol: desktopRuntime.protocol,
      isFileProtocol,
      serviceWorkerStatus: 'unregistered',
      desktopRuntime,
    };
  }
}
