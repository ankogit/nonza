type MicTrackConstraints = MediaTrackConstraints & {
  voiceIsolation?: boolean | ConstrainBoolean;
};

let localMicCaptureHolds = 0;
let liveLocalMicTrack: MediaStreamTrack | null = null;

export function holdLocalMicCapture(): void {
  localMicCaptureHolds += 1;
}

export function releaseLocalMicCapture(): void {
  localMicCaptureHolds = Math.max(0, localMicCaptureHolds - 1);
}

export function isLocalMicCaptureActive(): boolean {
  return localMicCaptureHolds > 0;
}

export function setLiveLocalMicTrack(track: MediaStreamTrack | null): void {
  liveLocalMicTrack = track;
}

export function getLiveLocalMicTrack(): MediaStreamTrack | null {
  if (!liveLocalMicTrack || liveLocalMicTrack.readyState !== "live") {
    return null;
  }
  return liveLocalMicTrack;
}

export function getDefaultAudioConstraints(
  deviceId?: string,
): MicTrackConstraints {
  const constraints: MicTrackConstraints = {
    echoCancellation: { ideal: true },
    autoGainControl: { ideal: true },
    noiseSuppression: false,
    voiceIsolation: false,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  };
  if (deviceId) {
    constraints.deviceId = { ideal: deviceId };
  }
  return constraints;
}

export function getLiveKitAudioCaptureOptions(deviceId?: string | null): {
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseSuppression: boolean;
  voiceIsolation: boolean;
  deviceId?: ConstrainDOMString;
} {
  return {
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression: false,
    voiceIsolation: false,
    ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
  };
}

function isPermissionDenied(err: unknown): boolean {
  return err instanceof DOMException && err.name === "NotAllowedError";
}

export async function acquireMicrophoneStream(
  deviceId?: string | null,
): Promise<MediaStream> {
  const attempts: Array<MediaTrackConstraints | boolean> = [
    getDefaultAudioConstraints(deviceId ?? undefined),
  ];
  if (deviceId) {
    attempts.push(getDefaultAudioConstraints());
  }
  attempts.push({
    echoCancellation: { ideal: true },
    autoGainControl: { ideal: true },
    noiseSuppression: false,
  });
  attempts.push({ noiseSuppression: false });

  let lastError: unknown;
  for (const audio of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio,
        video: false,
      });
    } catch (err) {
      lastError = err;
      if (isPermissionDenied(err)) throw err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new DOMException("Failed to open microphone", "NotReadableError");
}
