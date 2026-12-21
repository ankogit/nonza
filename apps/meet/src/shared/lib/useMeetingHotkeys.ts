import { onMounted, onUnmounted } from "vue";
import {
  getPushToTalkMode,
  getStoredShortcuts,
  keyEventToShortcut,
} from "./desktopShortcuts";

function isInputTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return target.isContentEditable;
}

export interface MeetingHotkeysOptions {
  toggleAudio: () => void;
  toggleVideo?: () => void;
  toggleScreenShare?: () => void;
  leaveRoom?: () => void;
  toggleOutputMute?: () => void;
  setAudioEnabled?: (
    enabled: boolean,
    opts?: { silent?: boolean },
  ) => void | Promise<void>;
  enabled: () => boolean;
}

export function useMeetingHotkeys(options: MeetingHotkeysOptions): void {
  const {
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    leaveRoom,
    setAudioEnabled,
    enabled,
  } = options;

  let pttHeld = false;

  function applyPtt(pressed: boolean) {
    if (!enabled() || !getPushToTalkMode() || !setAudioEnabled) return;
    if (pressed === pttHeld) return;
    pttHeld = pressed;
    void setAudioEnabled(pressed, { silent: true });
  }

  function handleKeydown(e: KeyboardEvent) {
    if (!enabled()) return;
    if (isInputTarget(e.target)) return;
    if (e.repeat) return;

    const shortcut = keyEventToShortcut(e);
    const stored = getStoredShortcuts();
    if (shortcut && shortcut === stored.ptt && getPushToTalkMode()) {
      e.preventDefault();
      applyPtt(true);
      return;
    }

    const key = e.key.toLowerCase();
    if (key === "m") {
      e.preventDefault();
      toggleAudio();
      return;
    }
    if (key === "v" && toggleVideo) {
      e.preventDefault();
      toggleVideo();
      return;
    }
    if (key === "s" && e.shiftKey && toggleScreenShare) {
      e.preventDefault();
      toggleScreenShare();
      return;
    }
    if (key === "h" && leaveRoom) {
      e.preventDefault();
      leaveRoom();
    }
  }

  function handleKeyup(e: KeyboardEvent) {
    if (!pttHeld) return;
    const shortcut = keyEventToShortcut(e);
    if (shortcut && shortcut === getStoredShortcuts().ptt) {
      applyPtt(false);
    }
  }

  function handleBlur() {
    if (pttHeld) applyPtt(false);
  }

  onMounted(() => {
    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("keyup", handleKeyup);
    window.addEventListener("blur", handleBlur);
  });

  onUnmounted(() => {
    if (pttHeld) applyPtt(false);
    document.removeEventListener("keydown", handleKeydown);
    document.removeEventListener("keyup", handleKeyup);
    window.removeEventListener("blur", handleBlur);
  });
}
