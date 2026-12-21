use std::ptr::null_mut;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, OnceLock,
};

use tauri::AppHandle;
use tauri::{Emitter, Manager};
use windows_sys::Win32::Foundation::{HINSTANCE, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetMessageW, SetWindowsHookExW,
    TranslateMessage, UnhookWindowsHookEx, HHOOK, MSG, MSLLHOOKSTRUCT,
    WH_MOUSE_LL, WM_XBUTTONDOWN, WM_XBUTTONUP,
};

use crate::{MeetingShortcutPayload, ShortcutBindings};

static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static mut HOOK_HANDLE: HHOOK = null_mut();

unsafe extern "system" fn hook_proc(
    code: i32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if code < 0 {
        return CallNextHookEx(HOOK_HANDLE, code, wparam, lparam);
    }

    let is_down = wparam == WM_XBUTTONDOWN as WPARAM;
    let is_up = wparam == WM_XBUTTONUP as WPARAM;
    if !is_down && !is_up {
        return CallNextHookEx(HOOK_HANDLE, code, wparam, lparam);
    }

    let ms = &*(lparam as *const MSLLHOOKSTRUCT);
    let xbutton = ((ms.mouseData >> 16) & 0xffff) as i32;

    let mouse_shortcut = match xbutton {
        1 => Some("Mouse4"),
        2 => Some("Mouse5"),
        _ => None,
    };

    let Some(mouse_shortcut) = mouse_shortcut else {
        return CallNextHookEx(HOOK_HANDLE, code, wparam, lparam);
    };

    if let Some(app) = APP_HANDLE.get() {
        let bindings = app.state::<ShortcutBindings>();
        let audio = bindings
            .audio_mouse
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let video = bindings
            .video_mouse
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let leave = bindings
            .leave_mouse
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let sound = bindings
            .sound_mouse
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let ptt = bindings
            .ptt_mouse
            .lock()
            .map(|g| g.clone())
            .unwrap_or_default();

        if !ptt.is_empty() && ptt == mouse_shortcut {
            let state = if is_down { "pressed" } else { "released" };
            log::info!(
                "[mouse-listener] windows xbutton={}; action=ptt state={}",
                xbutton,
                state
            );
            let payload = MeetingShortcutPayload {
                shortcut: "ptt".to_string(),
                state: Some(state.to_string()),
            };
            if let Err(e) = app.emit("meeting-shortcut", &payload) {
                log::warn!("[mouse-listener] emit failed: {}", e);
            }
        } else if is_down {
            let action = if audio == mouse_shortcut {
                Some("audio")
            } else if video == mouse_shortcut {
                Some("video")
            } else if sound == mouse_shortcut {
                Some("sound")
            } else if leave == mouse_shortcut {
                Some("leave")
            } else {
                None
            };

            if let Some(action) = action {
                log::info!(
                    "[mouse-listener] windows xbutton={}; action={}",
                    xbutton,
                    action
                );
                let payload = MeetingShortcutPayload {
                    shortcut: action.to_string(),
                    state: None,
                };
                if let Err(e) = app.emit("meeting-shortcut", &payload) {
                    log::warn!("[mouse-listener] emit failed: {}", e);
                }
            }
        }
    }

    CallNextHookEx(HOOK_HANDLE, code, wparam, lparam)
}

pub fn start(app: AppHandle, active: Arc<AtomicBool>) {
    std::thread::Builder::new()
        .name("nonza-mouse-hook".into())
        .spawn(move || {
            let _ = APP_HANDLE.set(app);

            unsafe {
                let hinst: HINSTANCE = GetModuleHandleW(null_mut());
                let hook = SetWindowsHookExW(WH_MOUSE_LL, Some(hook_proc), hinst, 0);
                HOOK_HANDLE = hook;
                if HOOK_HANDLE.is_null() {
                    log::warn!("[mouse-listener] SetWindowsHookExW failed");
                    active.store(false, Ordering::Relaxed);
                    return;
                }

                active.store(true, Ordering::Relaxed);
                log::info!("[mouse-listener] windows mouse hook enabled (dedicated thread)");

                let mut msg: MSG = std::mem::zeroed();
                while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                UnhookWindowsHookEx(HOOK_HANDLE);
                HOOK_HANDLE = null_mut();
                active.store(false, Ordering::Relaxed);
            }
        })
        .expect("failed to spawn windows mouse hook thread");
}
