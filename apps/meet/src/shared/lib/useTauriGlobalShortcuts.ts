import { onMounted, onUnmounted, ref, provide } from "vue";
import type { InjectionKey } from "vue";
import type { MeetingHotkeysOptions } from "./useMeetingHotkeys";
import {
  getStoredShortcuts,
  getPushToTalkMode,
  mouseEventToShortcut,
  keyEventToShortcut,
  pointerEventToShortcut,
  isMouseShortcut,
} from "./desktopShortcuts";

export const MEETING_SHORTCUT_BUS_KEY = Symbol(
  "meeting-shortcut-bus",
) as InjectionKey<MeetingShortcutBus>;

export interface MeetingShortcutBus {
  shortcut: { value: string | null };
}

interface MeetingShortcutPayload {
  shortcut: string;
  state?: "pressed" | "released" | string;
}

function isTauri(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as {
    __TAURI__?: unknown;
    __TAURI_INTERNALS__?: unknown;
  };
  if (w.__TAURI__ ?? w.__TAURI_INTERNALS__) return true;
  const env = import.meta.env as { TAURI_ENV_PLATFORM?: string };
  return (
    typeof env.TAURI_ENV_PLATFORM === "string" &&
    env.TAURI_ENV_PLATFORM.length > 0
  );
}

export function useMeetingShortcutListener(): void {
  const shortcut = ref<string | null>(null);
  provide(MEETING_SHORTCUT_BUS_KEY, { shortcut });
  const unlistenFocusRef = ref<(() => void) | null>(null);

  onMounted(async () => {
    if (!isTauri()) return;
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const { invoke } = await import("@tauri-apps/api/core");
      unlistenFocusRef.value = await getCurrentWindow().listen(
        "tauri://focus",
        () => {
          invoke("reregister_global_shortcuts").catch(() => {});
        },
      );
    } catch (err) {
      console.error("[global-shortcut] focus listen failed:", err);
    }
  });

  onUnmounted(() => {
    unlistenFocusRef.value?.();
  });
}

function runShortcutAction(
  s: string,
  options: MeetingHotkeysOptions,
): void {
  const {
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    leaveRoom,
    toggleOutputMute,
    enabled,
  } = options;
  if (!enabled()) return;
  switch (s) {
    case "audio":
      toggleAudio();
      break;
    case "video":
      toggleVideo?.();
      break;
    case "screen":
      toggleScreenShare?.();
      break;
    case "leave":
      leaveRoom?.();
      break;
    case "sound":
      toggleOutputMute?.();
      break;
  }
}

function runPtt(
  pressed: boolean,
  options: MeetingHotkeysOptions,
): void {
  if (!options.enabled()) return;
  if (!getPushToTalkMode()) return;
  const setAudio = options.setAudioEnabled;
  if (!setAudio) return;
  void setAudio(pressed, { silent: true });
}

export function useTauriGlobalShortcuts(options: MeetingHotkeysOptions): void {
  const {
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    leaveRoom,
    toggleOutputMute,
    setAudioEnabled,
    enabled,
  } = options;
  const shortcutsRef = ref(getStoredShortcuts());
  const mouseListenerActive = ref(false);
  const unlistenShortcutRef = ref<(() => void) | null>(null);
  let pttHeld = false;

  function isInputTarget(target: EventTarget | null): boolean {
    if (!target || !(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    return target.isContentEditable;
  }

  function applyPtt(pressed: boolean): void {
    if (pressed === pttHeld) return;
    pttHeld = pressed;
    runPtt(pressed, {
      toggleAudio,
      toggleVideo,
      toggleScreenShare,
      leaveRoom,
      toggleOutputMute,
      setAudioEnabled,
      enabled,
    });
  }

  function matchAction(s: string): string | null {
    const cur = shortcutsRef.value;
    if (s === cur.ptt) return "ptt";
    if (s === cur.audio) return "audio";
    if (s === cur.video && toggleVideo) return "video";
    if (s === cur.sound && toggleOutputMute) return "sound";
    if (s === cur.leave && leaveRoom) return "leave";
    return null;
  }

  let handlePointerDown: ((e: PointerEvent) => void) | null = null;
  let handlePointerUp: ((e: PointerEvent) => void) | null = null;
  let handleMouseDown: ((e: MouseEvent) => void) | null = null;
  let handleMouseUp: ((e: MouseEvent) => void) | null = null;
  let handleKeyDown: ((e: KeyboardEvent) => void) | null = null;
  let handleKeyUp: ((e: KeyboardEvent) => void) | null = null;
  let handlePttMode: ((e: Event) => void) | null = null;
  let handleBlur: (() => void) | null = null;

  onMounted(async () => {
    if (!isTauri()) {
      // Web: still support in-window PTT + hotkeys below.
    } else {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        mouseListenerActive.value = await invoke("is_mouse_listener_active");
        console.info(
          "[mouse-shortcut] rust mouse listener active:",
          mouseListenerActive.value,
        );
      } catch {
        mouseListenerActive.value = false;
      }

      try {
        const { listen } = await import("@tauri-apps/api/event");
        unlistenShortcutRef.value = await listen<MeetingShortcutPayload>(
          "meeting-shortcut",
          (e) => {
            const action = e.payload?.shortcut;
            if (!action) return;
            if (action === "ptt") {
              const st = e.payload.state;
              applyPtt(st !== "released");
              return;
            }
            console.info("[global-shortcut] received", action);
            runShortcutAction(action, {
              toggleAudio,
              toggleVideo,
              toggleScreenShare,
              leaveRoom,
              toggleOutputMute,
              setAudioEnabled,
              enabled,
            });
          },
        );
      } catch (err) {
        console.error("[global-shortcut] room listen failed:", err);
      }
    }

    handlePttMode = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>).detail;
      if (detail?.enabled) {
        applyPtt(false);
        void setAudioEnabled?.(false, { silent: true });
      }
    };
    window.addEventListener("nonza-ptt-mode", handlePttMode);

    handleBlur = () => {
      if (pttHeld) applyPtt(false);
    };
    window.addEventListener("blur", handleBlur);

    handlePointerDown = (e: PointerEvent) => {
      if (!enabled()) return;
      if (isInputTarget(e.target)) return;

      const s = pointerEventToShortcut(e);
      if (!s) return;
      if (mouseListenerActive.value && isMouseShortcut(s)) return;

      shortcutsRef.value = getStoredShortcuts();
      const action = matchAction(s);
      if (!action) return;

      e.preventDefault();
      e.stopPropagation();

      if (action === "ptt") {
        applyPtt(true);
        return;
      }

      void (async () => {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("trigger_meeting_shortcut", { shortcut: action });
        } catch {
          runShortcutAction(action, {
            toggleAudio,
            toggleVideo,
            toggleScreenShare,
            leaveRoom,
            toggleOutputMute,
            setAudioEnabled,
            enabled,
          });
        }
      })();
    };

    handlePointerUp = (e: PointerEvent) => {
      if (!pttHeld) return;
      const s = pointerEventToShortcut(e);
      if (!s) return;
      if (mouseListenerActive.value && isMouseShortcut(s)) return;
      if (s === getStoredShortcuts().ptt) applyPtt(false);
    };

    handleMouseDown = (e: MouseEvent) => {
      if (!enabled()) return;
      if (isInputTarget(e.target)) return;

      const s = mouseEventToShortcut(e);
      if (!s) return;
      if (mouseListenerActive.value && isMouseShortcut(s)) return;

      shortcutsRef.value = getStoredShortcuts();
      const action = matchAction(s);
      if (!action) return;

      e.preventDefault();
      e.stopPropagation();

      if (action === "ptt") {
        applyPtt(true);
        return;
      }

      void (async () => {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          await invoke("trigger_meeting_shortcut", { shortcut: action });
        } catch {
          runShortcutAction(action, {
            toggleAudio,
            toggleVideo,
            toggleScreenShare,
            leaveRoom,
            toggleOutputMute,
            setAudioEnabled,
            enabled,
          });
        }
      })();
    };

    handleMouseUp = (e: MouseEvent) => {
      if (!pttHeld) return;
      const s = mouseEventToShortcut(e);
      if (!s) return;
      if (mouseListenerActive.value && isMouseShortcut(s)) return;
      if (s === getStoredShortcuts().ptt) applyPtt(false);
    };

    handleKeyDown = (e: KeyboardEvent) => {
      if (!enabled()) return;
      if (isInputTarget(e.target)) return;
      if (e.repeat) return;

      const s = keyEventToShortcut(e);
      if (!s) return;
      if (mouseListenerActive.value && isMouseShortcut(s)) return;

      shortcutsRef.value = getStoredShortcuts();
      const action = matchAction(s);
      if (!action) return;

      e.preventDefault();
      e.stopPropagation();

      if (action === "ptt") {
        applyPtt(true);
        return;
      }

      // On Tauri, keyboard combos are handled by the global-shortcut plugin.
      // Still handle here when not Tauri or as fallback when focused.
      if (isTauri()) return;

      runShortcutAction(action, {
        toggleAudio,
        toggleVideo,
        toggleScreenShare,
        leaveRoom,
        toggleOutputMute,
        setAudioEnabled,
        enabled,
      });
    };

    handleKeyUp = (e: KeyboardEvent) => {
      if (!pttHeld) return;
      const s = keyEventToShortcut(e);
      if (!s) return;
      if (s === getStoredShortcuts().ptt) applyPtt(false);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("pointerup", handlePointerUp, true);
    document.addEventListener("mousedown", handleMouseDown, true);
    document.addEventListener("mouseup", handleMouseUp, true);
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("keyup", handleKeyUp, true);
  });

  onUnmounted(() => {
    if (pttHeld) applyPtt(false);
    unlistenShortcutRef.value?.();
    if (handlePttMode) {
      window.removeEventListener("nonza-ptt-mode", handlePttMode);
    }
    if (handleBlur) {
      window.removeEventListener("blur", handleBlur);
    }
    if (handlePointerDown) {
      document.removeEventListener("pointerdown", handlePointerDown, true);
    }
    if (handlePointerUp) {
      document.removeEventListener("pointerup", handlePointerUp, true);
    }
    if (handleMouseDown) {
      document.removeEventListener("mousedown", handleMouseDown, true);
    }
    if (handleMouseUp) {
      document.removeEventListener("mouseup", handleMouseUp, true);
    }
    if (handleKeyDown) {
      document.removeEventListener("keydown", handleKeyDown, true);
    }
    if (handleKeyUp) {
      document.removeEventListener("keyup", handleKeyUp, true);
    }
  });
}
