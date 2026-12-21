import {
  ref,
  computed,
  watch,
  nextTick,
  onScopeDispose,
  type ComputedRef,
} from "vue";
import type {
  AudioCaptureOptions,
  LocalParticipant,
  LocalTrackPublication,
  Room,
} from "livekit-client";
import { Track, ParticipantEvent, ConnectionState } from "livekit-client";
import {
  getStoredAudioInputDevice,
  getStoredVideoInputDevice,
  getLiveKitAudioCaptureOptions,
  acquireMicrophoneStream,
  holdLocalMicCapture,
  releaseLocalMicCapture,
  setLiveLocalMicTrack,
  playNotificationSound,
  showToast,
  getVideoConstraintsForQuality,
  getStoredDefaultVideoQuality,
  getDisplayMediaVideoConstraints,
} from "@shared/lib";

export interface MediaControlState {
  isVideoEnabled: boolean;
  isAudioEnabled: boolean;
  isScreenSharing: boolean;
  videoDeviceId: string | null;
  audioDeviceId: string | null;
}

export function useMediaControl(
  participant: ComputedRef<LocalParticipant | null>,
  room: ComputedRef<Room | null>,
) {
  const state = ref<MediaControlState>({
    isVideoEnabled: false,
    isAudioEnabled: false,
    isScreenSharing: false,
    videoDeviceId: null,
    audioDeviceId: null,
  });

  const updateState = () => {
    if (!participant.value) {
      state.value.isVideoEnabled = false;
      state.value.isAudioEnabled = false;
      state.value.isScreenSharing = false;
      return;
    }

    const p = participant.value;
    const videoPubs = Array.from(p.videoTrackPublications.values());
    const cameraPub = videoPubs.find(
      (pub) => pub.source === Track.Source.Camera,
    );
    const audioPub =
      p.getTrackPublication(Track.Source.Microphone) ??
      Array.from(p.audioTrackPublications.values())[0];
    const screenPub = Array.from(p.trackPublications.values()).find(
      (pub) => pub.source === Track.Source.ScreenShare,
    );

    state.value.isVideoEnabled =
      (cameraPub?.isMuted === false && !!cameraPub?.track) === true;
    state.value.isAudioEnabled =
      (audioPub?.isMuted === false && !!audioPub?.track) === true;
    state.value.isScreenSharing = !!screenPub?.track;
  };

  let cleanup: (() => void) | null = null;
  watch(
    participant,
    (p) => {
      if (cleanup) {
        cleanup();
        cleanup = null;
      }
      updateState();
      if (!p) return;
      const onTrackChange = () =>
        nextTick(() => {
          updateState();
          syncMicCaptureHold();
        });
      p.on(ParticipantEvent.LocalTrackPublished, onTrackChange);
      p.on(ParticipantEvent.LocalTrackUnpublished, onTrackChange);
      p.on(ParticipantEvent.TrackMuted, onTrackChange);
      p.on(ParticipantEvent.TrackUnmuted, onTrackChange);
      cleanup = () => {
        p.off(ParticipantEvent.LocalTrackPublished, onTrackChange);
        p.off(ParticipantEvent.LocalTrackUnpublished, onTrackChange);
        p.off(ParticipantEvent.TrackMuted, onTrackChange);
        p.off(ParticipantEvent.TrackUnmuted, onTrackChange);
      };
    },
    { immediate: true },
  );

  const isRoomReady = (r: Room | null) =>
    !r ||
    r.state === ConnectionState.Connected ||
    r.state === ConnectionState.Connecting;

  const toggleVideo = async (): Promise<void> => {
    if (!participant.value || !isRoomReady(room.value)) return;
    const r = room.value;

    try {
      const cameraPub = Array.from(
        participant.value.videoTrackPublications.values(),
      ).find((pub) => pub.source === Track.Source.Camera) as
        | LocalTrackPublication
        | undefined;

      const videoConstraints = (): MediaTrackConstraints => {
        const base = getVideoConstraintsForQuality(getStoredDefaultVideoQuality());
        const deviceId = getStoredVideoInputDevice();
        if (deviceId) {
          return { ...base, deviceId: { ideal: deviceId } };
        }
        return base;
      };

      if (cameraPub?.track) {
        if (state.value.isVideoEnabled) {
          await cameraPub.track.stop();
          await participant.value.unpublishTrack(cameraPub.track);
        } else {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints(),
          });
          const videoTracks = stream.getVideoTracks();
          if (videoTracks.length > 0) {
            await participant.value.publishTrack(videoTracks[0], {
              source: Track.Source.Camera,
            });
          }
        }
        nextTick(() => {
          updateState();
          playNotificationSound(state.value.isVideoEnabled ? "mic_on" : "mic_off").catch(() => {});
          showToast(state.value.isVideoEnabled ? "Камера включена" : "Камера выключена");
        });
      } else {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints(),
        });
        const videoTracks = stream.getVideoTracks();
        if (videoTracks.length > 0) {
          await participant.value.publishTrack(videoTracks[0], {
            source: Track.Source.Camera,
          });
          nextTick(() => {
            updateState();
            playNotificationSound(state.value.isVideoEnabled ? "mic_on" : "mic_off").catch(() => {});
            showToast(state.value.isVideoEnabled ? "Камера включена" : "Камера выключена");
          });
        }
      }
    } catch (err) {
      if (r?.state !== ConnectionState.Connected) return;

      const isOverconstrained =
        err instanceof DOMException && err.name === "OverconstrainedError";
      const isNotReadable =
        err instanceof DOMException && err.name === "NotReadableError";

      if (isOverconstrained || isNotReadable) {
        showToast(
          "Не удалось включить камеру. Возможно, она уже используется в другой вкладке или приложении.",
        );
      } else {
        console.error("toggleVideo failed:", err);
        showToast("Не удалось включить камеру");
      }
    }
  };

  let audioQueue: Promise<void> = Promise.resolve();
  let micCaptureHeld = false;

  const enqueueAudio = (task: () => Promise<void>): Promise<void> => {
    const run = audioQueue.then(task, task);
    audioQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const captureOptions = (deviceId?: string | null): AudioCaptureOptions =>
    getLiveKitAudioCaptureOptions(deviceId ?? getStoredAudioInputDevice());

  const syncMicCaptureHold = () => {
    const pub = participant.value?.getTrackPublication(Track.Source.Microphone);
    const live = Boolean(
      pub?.track && pub.track.mediaStreamTrack?.readyState === "live",
    );
    if (live && !micCaptureHeld) {
      holdLocalMicCapture();
      micCaptureHeld = true;
    } else if (!live && micCaptureHeld) {
      releaseLocalMicCapture();
      micCaptureHeld = false;
    }
    setLiveLocalMicTrack(
      live ? (pub?.track?.mediaStreamTrack ?? null) : null,
    );
  };

  const publishMicTrack = async (
    p: LocalParticipant,
    deviceId?: string | null,
  ): Promise<void> => {
    try {
      await p.setMicrophoneEnabled(true, captureOptions(deviceId));
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        throw err;
      }
      const stream = await acquireMicrophoneStream(deviceId);
      const audioTrack = stream.getAudioTracks()[0];
      for (const track of stream.getTracks()) {
        if (track !== audioTrack) track.stop();
      }
      if (!audioTrack) {
        stream.getTracks().forEach((track) => track.stop());
        throw err;
      }
      await p.publishTrack(audioTrack, {
        source: Track.Source.Microphone,
      });
    }
    syncMicCaptureHold();
  };

  const applyAudioEnabled = async (
    enabled: boolean,
    opts?: { silent?: boolean },
  ): Promise<void> => {
    if (!participant.value || !isRoomReady(room.value)) return;
    const r = room.value;
    const p = participant.value;
    const silent = opts?.silent === true;

    try {
      if (enabled) {
        const pub = p.getTrackPublication(Track.Source.Microphone);
        if (pub?.track && pub.isMuted) {
          await pub.unmute();
        } else if (!pub?.track) {
          await publishMicTrack(p);
        }
      } else {
        await p.setMicrophoneEnabled(false);
      }
      syncMicCaptureHold();
      nextTick(() => {
        updateState();
        if (silent) return;
        playNotificationSound(
          state.value.isAudioEnabled ? "mic_on" : "mic_off",
        ).catch(() => {});
        showToast(
          state.value.isAudioEnabled ? "Микрофон включён" : "Микрофон выключен",
        );
      });
    } catch (err) {
      syncMicCaptureHold();
      if (r?.state !== ConnectionState.Connected) return;
      const isNotAllowed =
        err instanceof DOMException && err.name === "NotAllowedError";
      if (isNotAllowed) {
        console.warn(
          "setAudioEnabled: microphone access denied or no user gesture (e.g. global shortcut without focus). Focus the app window and try again, or allow microphone in System Settings.",
        );
      } else {
        console.error("setAudioEnabled failed:", err);
        showToast("Не удалось включить микрофон");
      }
    }
  };

  const setAudioEnabled = (
    enabled: boolean,
    opts?: { silent?: boolean },
  ): Promise<void> => enqueueAudio(() => applyAudioEnabled(enabled, opts));

  const toggleAudio = (): Promise<void> =>
    enqueueAudio(async () => {
      updateState();
      await applyAudioEnabled(!state.value.isAudioEnabled);
    });

  const toggleScreenShare = async (): Promise<void> => {
    if (!participant.value || !isRoomReady(room.value)) return;
    const r = room.value;

    try {
      if (state.value.isScreenSharing) {
        const screenTrack = Array.from(
          participant.value.trackPublications.values(),
        ).find((pub) => pub.source === Track.Source.ScreenShare) as
          | LocalTrackPublication
          | undefined;

        if (screenTrack?.track) {
          await screenTrack.track.stop();
          await participant.value.unpublishTrack(screenTrack.track);
          nextTick(() => {
            updateState();
            playNotificationSound("mic_off").catch(() => {});
          });
        }
      } else {
        try {
          const stream = await navigator.mediaDevices.getDisplayMedia({
            video: getDisplayMediaVideoConstraints(),
            audio: true,
          });
          const videoTracks = stream.getVideoTracks();
          for (const audio of stream.getAudioTracks()) {
            audio.stop();
          }
          if (videoTracks.length > 0) {
            await participant.value.publishTrack(videoTracks[0], {
              source: Track.Source.ScreenShare,
            });
            nextTick(() => {
              updateState();
              playNotificationSound("mic_on").catch(() => {});
            });
            videoTracks[0].onended = () => toggleScreenShare();
          }
        } catch (error) {
          console.error("Failed to start screen sharing:", error);
        }
      }
    } catch (err) {
      if (r?.state !== ConnectionState.Connected) return;
      console.error("toggleScreenShare failed:", err);
    }
  };

  const switchAudioInputDevice = async (): Promise<void> => {
    await enqueueAudio(async () => {
      if (!participant.value) {
        return;
      }

      const p = participant.value;
      const r = room.value;
      const pub = p.getTrackPublication(Track.Source.Microphone);
      if (!pub?.track) {
        return;
      }
      const storedDeviceId = getStoredAudioInputDevice();

      try {
        if (r) {
          await r.switchActiveDevice(
            "audioinput",
            storedDeviceId || "default",
            false,
          );
        } else {
          const pub = p.getTrackPublication(Track.Source.Microphone);
          if (pub?.track) {
            await pub.track.stop();
            await p.unpublishTrack(pub.track);
          }
          await publishMicTrack(p, storedDeviceId);
        }
        syncMicCaptureHold();
        nextTick(updateState);
      } catch (error) {
        console.error("Failed to switch audio input device:", error);
        try {
          const pub = p.getTrackPublication(Track.Source.Microphone);
          if (pub?.track) {
            try {
              await pub.track.stop();
            } catch {
              /* already stopped */
            }
            try {
              await p.unpublishTrack(pub.track);
            } catch {
              /* already unpublished */
            }
          }
          await publishMicTrack(p, null);
          nextTick(updateState);
        } catch (recoveryError) {
          syncMicCaptureHold();
          console.error("Failed to recover audio:", recoveryError);
        }
      }
    });
  };

  const switchVideoInputDevice = async (): Promise<void> => {
    if (!participant.value || !state.value.isVideoEnabled) return;

    const cameraPub = Array.from(
      participant.value.videoTrackPublications.values(),
    ).find((pub) => pub.source === Track.Source.Camera) as
      | LocalTrackPublication
      | undefined;

    if (!cameraPub?.track) return;

    try {
      await cameraPub.track.stop();
      await participant.value.unpublishTrack(cameraPub.track);

      const deviceId = getStoredVideoInputDevice();
      const base = getVideoConstraintsForQuality(getStoredDefaultVideoQuality());
      const constraints: MediaTrackConstraints = deviceId
        ? { ...base, deviceId: { ideal: deviceId } }
        : base;

      const stream = await navigator.mediaDevices.getUserMedia({
        video: constraints,
      });
      const videoTracks = stream.getVideoTracks();
      if (videoTracks.length > 0) {
        await participant.value.publishTrack(videoTracks[0], {
          source: Track.Source.Camera,
        });
        nextTick(updateState);
      }
    } catch (err) {
      console.error("Failed to switch video device:", err);
    }
  };

  onScopeDispose(() => {
    if (cleanup) cleanup();
    if (micCaptureHeld) {
      releaseLocalMicCapture();
      micCaptureHeld = false;
    }
    setLiveLocalMicTrack(null);
  });

  watch(participant, () => {
    syncMicCaptureHold();
  });

  return {
    state: computed(() => state.value),
    toggleVideo,
    toggleAudio,
    setAudioEnabled,
    toggleScreenShare,
    switchAudioInputDevice,
    switchVideoInputDevice,
  };
}
