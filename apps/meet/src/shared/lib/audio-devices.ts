import { ref, onMounted, onUnmounted } from "vue";
import {
  acquireMicrophoneStream,
  isLocalMicCaptureActive,
} from "./audio-constraints";

export interface AudioDevice {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
}

const STORAGE_KEY_AUDIO_INPUT = "nonza_audio_input_device";
const STORAGE_KEY_AUDIO_OUTPUT = "nonza_audio_output_device";
const STORAGE_KEY_VIDEO_INPUT = "nonza_video_input_device";

export function getStoredAudioInputDevice(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY_AUDIO_INPUT);
  } catch {
    return null;
  }
}

export function setStoredAudioInputDevice(deviceId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_AUDIO_INPUT, deviceId);
  } catch {
    /* ignore */
  }
}

export function getStoredAudioOutputDevice(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY_AUDIO_OUTPUT);
  } catch {
    return null;
  }
}

export function setStoredAudioOutputDevice(deviceId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_AUDIO_OUTPUT, deviceId);
  } catch {
    /* ignore */
  }
}

export function getStoredVideoInputDevice(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY_VIDEO_INPUT);
  } catch {
    return null;
  }
}

export function setStoredVideoInputDevice(deviceId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_VIDEO_INPUT, deviceId);
  } catch {
    /* ignore */
  }
}

function labelsMissing(
  devices: MediaDeviceInfo[],
  kind: MediaDeviceKind,
): boolean {
  const list = devices.filter((d) => d.kind === kind);
  return list.length === 0 || list.every((d) => !d.label);
}

export function useAudioDevices() {
  const audioInputDevices = ref<AudioDevice[]>([]);
  const audioOutputDevices = ref<AudioDevice[]>([]);
  const videoInputDevices = ref<AudioDevice[]>([]);
  const isLoading = ref(false);
  const hasPermission = ref(false);

  const refreshDevices = async () => {
    isLoading.value = true;
    try {
      let devices = await navigator.mediaDevices.enumerateDevices();
      const needsAudioLabel = labelsMissing(devices, "audioinput");

      if (needsAudioLabel && !isLocalMicCaptureActive()) {
        try {
          const audioStream = await acquireMicrophoneStream();
          audioStream.getTracks().forEach((t) => t.stop());
          hasPermission.value = true;
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch (err) {
          console.warn("Permission denied for audio devices:", err);
          hasPermission.value = false;
        }
      } else {
        hasPermission.value = devices.some(
          (d) => d.kind === "audioinput" && Boolean(d.deviceId),
        );
      }

      audioInputDevices.value = devices
        .filter((d) => d.kind === "audioinput" && d.deviceId)
        .map((d) => ({
          deviceId: d.deviceId,
          label: d.label || `Микрофон ${d.deviceId.slice(0, 8)}`,
          kind: d.kind,
        }));

      audioOutputDevices.value = devices
        .filter((d) => d.kind === "audiooutput" && d.deviceId)
        .map((d) => ({
          deviceId: d.deviceId,
          label: d.label || `Динамики ${d.deviceId.slice(0, 8)}`,
          kind: d.kind,
        }));

      videoInputDevices.value = devices
        .filter((d) => d.kind === "videoinput" && d.deviceId)
        .map((d) => ({
          deviceId: d.deviceId,
          label: d.label || `Камера ${d.deviceId.slice(0, 8)}`,
          kind: d.kind,
        }));
    } catch (err) {
      console.error("Failed to enumerate devices:", err);
    } finally {
      isLoading.value = false;
    }
  };

  const handleDeviceChange = () => {
    void refreshDevices();
  };

  onMounted(() => {
    void refreshDevices();
    navigator.mediaDevices.addEventListener("devicechange", handleDeviceChange);
  });

  onUnmounted(() => {
    navigator.mediaDevices.removeEventListener(
      "devicechange",
      handleDeviceChange,
    );
  });

  return {
    audioInputDevices,
    audioOutputDevices,
    videoInputDevices,
    isLoading,
    hasPermission,
    refreshDevices,
  };
}

export async function applyStoredOutputDevice(
  audioElement: HTMLAudioElement,
): Promise<void> {
  const deviceId = getStoredAudioOutputDevice();
  return applyOutputDevice(audioElement, deviceId);
}

export async function applyOutputDevice(
  audioElement: HTMLAudioElement,
  deviceId: string | null,
): Promise<void> {
  if (
    !("setSinkId" in audioElement) ||
    typeof audioElement.setSinkId !== "function"
  ) {
    return;
  }

  try {
    const sinkId = deviceId || "";
    const current =
      (audioElement as HTMLAudioElement & { sinkId?: string }).sinkId ?? "";
    if (current === sinkId) return;
    await (
      audioElement as HTMLAudioElement & {
        setSinkId: (id: string) => Promise<void>;
      }
    ).setSinkId(sinkId);
  } catch (err) {
    console.warn("Failed to set sink ID:", err);
  }
}
