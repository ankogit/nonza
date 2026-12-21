import { ref, onUnmounted } from "vue";
import {
  acquireMicrophoneStream,
  getLiveLocalMicTrack,
  holdLocalMicCapture,
  isLocalMicCaptureActive,
  releaseLocalMicCapture,
} from "./audio-constraints";

export function useAudioInputTest() {
  const isTesting = ref(false);
  const audioLevel = ref(0);
  const streamRef = ref<MediaStream | null>(null);
  const audioContextRef = ref<AudioContext | null>(null);
  const analyserRef = ref<AnalyserNode | null>(null);
  const animationFrameRef = ref<number | null>(null);
  let captureHeld = false;

  const startTest = async (deviceId?: string) => {
    if (isTesting.value) return;

    try {
      const liveTrack = getLiveLocalMicTrack();
      let stream: MediaStream;
      if (liveTrack) {
        stream = new MediaStream([liveTrack.clone()]);
      } else if (isLocalMicCaptureActive()) {
        throw new DOMException(
          "Microphone is already captured by the call",
          "NotReadableError",
        );
      } else {
        stream = await acquireMicrophoneStream(deviceId);
      }
      streamRef.value = stream;
      holdLocalMicCapture();
      captureHeld = true;

      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;

      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      audioContextRef.value = audioContext;
      analyserRef.value = analyser;

      isTesting.value = true;
      audioLevel.value = 0;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      const updateLevel = () => {
        if (!analyserRef.value || !isTesting.value) return;

        analyserRef.value.getByteTimeDomainData(dataArray);

        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const normalized = (dataArray[i] - 128) / 128;
          sum += normalized * normalized;
        }
        const rms = Math.sqrt(sum / dataArray.length);
        audioLevel.value = Math.min(100, Math.round(rms * 100 * 2));

        if (isTesting.value) {
          animationFrameRef.value = requestAnimationFrame(updateLevel);
        }
      };

      updateLevel();
    } catch (err) {
      console.error("Failed to start audio test:", err);
      stopTest();
    }
  };

  const stopTest = () => {
    isTesting.value = false;

    if (animationFrameRef.value !== null) {
      cancelAnimationFrame(animationFrameRef.value);
      animationFrameRef.value = null;
    }

    if (streamRef.value) {
      streamRef.value.getTracks().forEach((track) => track.stop());
      streamRef.value = null;
    }

    if (captureHeld) {
      releaseLocalMicCapture();
      captureHeld = false;
    }

    if (audioContextRef.value && audioContextRef.value.state !== "closed") {
      audioContextRef.value.close();
      audioContextRef.value = null;
    }

    analyserRef.value = null;
    audioLevel.value = 0;
  };

  onUnmounted(() => {
    stopTest();
  });

  return {
    isTesting,
    audioLevel,
    startTest,
    stopTest,
  };
}
