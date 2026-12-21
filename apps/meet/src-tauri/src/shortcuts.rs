#![cfg(desktop)]

use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::Emitter;
use tauri::Manager;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use std::sync::Mutex;

pub const SHORTCUT_AUDIO: &str = "CommandOrControl+Shift+M";
pub const SHORTCUT_VIDEO: &str = "CommandOrControl+Shift+V";
pub const SHORTCUT_SCREEN: &str = "CommandOrControl+Shift+S";
pub const SHORTCUT_LEAVE: &str = "CommandOrControl+Shift+H";
pub const SHORTCUT_SOUND: &str = "CommandOrControl+Shift+O";
pub const SHORTCUT_PTT: &str = "CommandOrControl+Shift+Space";

pub struct ShortcutBindings {
    pub audio_keyboard: Mutex<String>,
    pub video_keyboard: Mutex<String>,
    pub leave_keyboard: Mutex<String>,
    pub sound_keyboard: Mutex<String>,
    pub ptt_keyboard: Mutex<String>,

    pub audio_mouse: Mutex<String>,
    pub video_mouse: Mutex<String>,
    pub leave_mouse: Mutex<String>,
    pub sound_mouse: Mutex<String>,
    pub ptt_mouse: Mutex<String>,
}

#[derive(Clone, serde::Serialize)]
pub struct MeetingShortcutPayload {
    pub shortcut: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
}

fn is_shortcut_non_empty(s: &str) -> bool {
    let t = s.trim();
    !t.is_empty() && !t.to_ascii_lowercase().starts_with("mouse")
}

fn normalize_keyboard_binding(s: &str, default: &str) -> String {
    let t = s.trim();
    if t.is_empty() || t.to_ascii_lowercase().starts_with("mouse") {
        default.to_string()
    } else {
        t.to_string()
    }
}

fn normalize_mouse_binding(s: &str) -> String {
    let t = s.trim();
    if t.to_ascii_lowercase().starts_with("mouse") {
        t.to_string()
    } else {
        "".to_string()
    }
}

fn emit_meeting_shortcut(app: &tauri::AppHandle, shortcut: &str, state: Option<&str>) {
    let payload = MeetingShortcutPayload {
        shortcut: shortcut.to_string(),
        state: state.map(|s| s.to_string()),
    };
    match app.emit("meeting-shortcut", &payload) {
        Ok(()) => log::info!(
            "[global-shortcut] emitted meeting-shortcut={} state={:?}",
            shortcut,
            state
        ),
        Err(e) => log::warn!("[global-shortcut] emit failed ({}): {}", shortcut, e),
    }
}

fn register_global_shortcuts_with(
    app: &tauri::AppHandle,
    audio: &str,
    video: &str,
    leave: &str,
    sound: &str,
    ptt: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let handle = app.clone();

    gs.on_shortcut(audio, {
        let handle = handle.clone();
        move |_app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            log::info!("[global-shortcut] сработал: audio");
            emit_meeting_shortcut(&handle, "audio", None);
        }
    })?;

    gs.on_shortcut(video, {
        let handle = handle.clone();
        move |_app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            log::info!("[global-shortcut] сработал: video");
            emit_meeting_shortcut(&handle, "video", None);
        }
    })?;

    gs.on_shortcut(SHORTCUT_SCREEN, {
        let handle = handle.clone();
        move |_app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            log::info!("[global-shortcut] сработал: screen");
            emit_meeting_shortcut(&handle, "screen", None);
        }
    })?;

    gs.on_shortcut(leave, {
        let handle = handle.clone();
        move |_app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            log::info!("[global-shortcut] сработал: leave");
            emit_meeting_shortcut(&handle, "leave", None);
        }
    })?;

    gs.on_shortcut(sound, {
        let handle = handle.clone();
        move |_app, _shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            log::info!("[global-shortcut] сработал: sound");
            emit_meeting_shortcut(&handle, "sound", None);
        }
    })?;

    if is_shortcut_non_empty(ptt) && ptt != audio && ptt != video && ptt != leave && ptt != sound {
        gs.on_shortcut(ptt, {
            let handle = handle.clone();
            move |_app, _shortcut, event| {
                let state = match event.state() {
                    ShortcutState::Pressed => "pressed",
                    ShortcutState::Released => "released",
                };
                log::info!("[global-shortcut] сработал: ptt ({})", state);
                emit_meeting_shortcut(&handle, "ptt", Some(state));
            }
        })?;
    }

    log::info!(
        "[global-shortcut] новые шорткаты зарегистрированы: audio={}, video={}, leave={}, sound={}, ptt={}",
        audio,
        video,
        leave,
        sound,
        ptt
    );
    Ok(())
}

fn register_global_shortcuts(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    register_global_shortcuts_with(
        app,
        SHORTCUT_AUDIO,
        SHORTCUT_VIDEO,
        SHORTCUT_LEAVE,
        SHORTCUT_SOUND,
        SHORTCUT_PTT,
    )
}

pub fn manage_state_defaults(app: &tauri::AppHandle) {
    app.manage(ShortcutBindings {
        audio_keyboard: Mutex::new(SHORTCUT_AUDIO.to_string()),
        video_keyboard: Mutex::new(SHORTCUT_VIDEO.to_string()),
        leave_keyboard: Mutex::new(SHORTCUT_LEAVE.to_string()),
        sound_keyboard: Mutex::new(SHORTCUT_SOUND.to_string()),
        ptt_keyboard: Mutex::new(SHORTCUT_PTT.to_string()),

        audio_mouse: Mutex::new("".to_string()),
        video_mouse: Mutex::new("".to_string()),
        leave_mouse: Mutex::new("".to_string()),
        sound_mouse: Mutex::new("".to_string()),
        ptt_mouse: Mutex::new("".to_string()),
    });
}

#[tauri::command]
pub fn reregister_global_shortcuts(app: tauri::AppHandle) -> Result<(), String> {
    let bindings = app.state::<ShortcutBindings>();

    let mut audio = bindings
        .audio_keyboard
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let mut video = bindings
        .video_keyboard
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let mut leave = bindings
        .leave_keyboard
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let mut sound = bindings
        .sound_keyboard
        .lock()
        .map_err(|e| e.to_string())?
        .clone();
    let mut ptt = bindings
        .ptt_keyboard
        .lock()
        .map_err(|e| e.to_string())?
        .clone();

    if !is_shortcut_non_empty(&audio) {
        audio = SHORTCUT_AUDIO.to_string();
    }
    if !is_shortcut_non_empty(&video) {
        video = SHORTCUT_VIDEO.to_string();
    }
    if !is_shortcut_non_empty(&leave) {
        leave = SHORTCUT_LEAVE.to_string();
    }
    if !is_shortcut_non_empty(&sound) {
        sound = SHORTCUT_SOUND.to_string();
    }
    if !is_shortcut_non_empty(&ptt) {
        ptt = SHORTCUT_PTT.to_string();
    }

    if let Err(e) = register_global_shortcuts_with(&app, &audio, &video, &leave, &sound, &ptt) {
        log::warn!(
            "[global-shortcut] reregister failed: {}, using defaults",
            e
        );
        let _ = register_global_shortcuts_with(
            &app,
            SHORTCUT_AUDIO,
            SHORTCUT_VIDEO,
            SHORTCUT_LEAVE,
            SHORTCUT_SOUND,
            SHORTCUT_PTT,
        );
        return Err(e.to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn set_shortcut_bindings(
    app: tauri::AppHandle,
    audio: String,
    video: String,
    leave: String,
    sound: String,
    ptt: String,
) -> Result<(), String> {
    let audio_keyboard = normalize_keyboard_binding(&audio, SHORTCUT_AUDIO);
    let video_keyboard = normalize_keyboard_binding(&video, SHORTCUT_VIDEO);
    let leave_keyboard = normalize_keyboard_binding(&leave, SHORTCUT_LEAVE);
    let sound_keyboard = normalize_keyboard_binding(&sound, SHORTCUT_SOUND);
    let ptt_keyboard = normalize_keyboard_binding(&ptt, SHORTCUT_PTT);

    let audio_mouse = normalize_mouse_binding(&audio);
    let video_mouse = normalize_mouse_binding(&video);
    let leave_mouse = normalize_mouse_binding(&leave);
    let sound_mouse = normalize_mouse_binding(&sound);
    let ptt_mouse = normalize_mouse_binding(&ptt);

    {
        let bindings = app.state::<ShortcutBindings>();
        *bindings
            .audio_keyboard
            .lock()
            .map_err(|e| e.to_string())? = audio_keyboard.clone();
        *bindings
            .video_keyboard
            .lock()
            .map_err(|e| e.to_string())? = video_keyboard.clone();
        *bindings
            .leave_keyboard
            .lock()
            .map_err(|e| e.to_string())? = leave_keyboard.clone();
        *bindings
            .sound_keyboard
            .lock()
            .map_err(|e| e.to_string())? = sound_keyboard.clone();
        *bindings
            .ptt_keyboard
            .lock()
            .map_err(|e| e.to_string())? = ptt_keyboard.clone();

        *bindings
            .audio_mouse
            .lock()
            .map_err(|e| e.to_string())? = audio_mouse.clone();
        *bindings
            .video_mouse
            .lock()
            .map_err(|e| e.to_string())? = video_mouse.clone();
        *bindings
            .leave_mouse
            .lock()
            .map_err(|e| e.to_string())? = leave_mouse.clone();
        *bindings
            .sound_mouse
            .lock()
            .map_err(|e| e.to_string())? = sound_mouse.clone();
        *bindings
            .ptt_mouse
            .lock()
            .map_err(|e| e.to_string())? = ptt_mouse.clone();
    }

    if let Err(e) = register_global_shortcuts_with(
        &app,
        &audio_keyboard,
        &video_keyboard,
        &leave_keyboard,
        &sound_keyboard,
        &ptt_keyboard,
    ) {
        log::warn!(
            "[global-shortcut] set_shortcut_bindings failed: {}, re-registering defaults",
            e
        );
        let _ = register_global_shortcuts_with(
            &app,
            SHORTCUT_AUDIO,
            SHORTCUT_VIDEO,
            SHORTCUT_LEAVE,
            SHORTCUT_SOUND,
            SHORTCUT_PTT,
        );
        return Err(e.to_string());
    }

    Ok(())
}

#[tauri::command]
pub fn trigger_meeting_shortcut(
    app: tauri::AppHandle,
    shortcut: String,
    state: Option<String>,
) -> Result<(), String> {
    log::info!(
        "[mouse-shortcut] invoke trigger_meeting_shortcut shortcut={} state={:?}",
        shortcut,
        state
    );
    emit_meeting_shortcut(&app, &shortcut, state.as_deref());
    Ok(())
}

fn build_app_submenu(
    app: &tauri::AppHandle,
    logout_visible: bool,
    audio: &str,
    video: &str,
    leave: &str,
    sound: &str,
) -> Result<tauri::menu::Submenu<tauri::Wry>, String> {
    let mut builder = SubmenuBuilder::new(app, "Nonza Meet");
    if logout_visible {
        let logout_item = MenuItemBuilder::with_id("logout", "Выйти из аккаунта")
            .build(app)
            .map_err(|e| e.to_string())?;
        builder = builder.item(&logout_item);
    }

    let mic_item = MenuItemBuilder::with_id("shortcut-mic", "Микрофон")
        .accelerator(audio)
        .build(app)
        .map_err(|e| e.to_string())?;
    let video_item = MenuItemBuilder::with_id("shortcut-video", "Видео")
        .accelerator(video)
        .build(app)
        .map_err(|e| e.to_string())?;
    let sound_item = MenuItemBuilder::with_id("shortcut-sound", "Отключить звук")
        .accelerator(sound)
        .build(app)
        .map_err(|e| e.to_string())?;
    let leave_item = MenuItemBuilder::with_id("shortcut-leave", "Завершить звонок")
        .accelerator(leave)
        .build(app)
        .map_err(|e| e.to_string())?;

    builder = builder
        .item(&mic_item)
        .item(&video_item)
        .item(&sound_item)
        .item(&leave_item);

    builder.quit().build().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_app_menu(
    app: tauri::AppHandle,
    logout_visible: bool,
    audio_shortcut: String,
    video_shortcut: String,
    leave_shortcut: String,
    sound_shortcut: String,
) -> Result<(), String> {
    let account_submenu = build_app_submenu(
        &app,
        logout_visible,
        &audio_shortcut,
        &video_shortcut,
        &leave_shortcut,
        &sound_shortcut,
    )?;
    let menu = MenuBuilder::new(&app)
        .item(&account_submenu)
        .build()
        .map_err(|e| e.to_string())?;

    app.set_menu(menu).map(|_| ()).map_err(|e| e.to_string())
}

pub fn init_menu_and_shortcuts(app: &tauri::AppHandle) -> Result<(), tauri::Error> {
    if let Err(e) = register_global_shortcuts(app) {
        log::warn!("[global-shortcut] failed to register: {}", e);
    }

    let handle = app.clone();
    let account_submenu = build_app_submenu(
        &handle,
        false,
        SHORTCUT_AUDIO,
        SHORTCUT_VIDEO,
        SHORTCUT_LEAVE,
        SHORTCUT_SOUND,
    )
    .map_err(|e| {
        tauri::Error::from(std::io::Error::new(
            std::io::ErrorKind::Other,
            e,
        ))
    })?;

    let menu = MenuBuilder::new(&handle)
        .item(&account_submenu)
        .build()
        .map_err(tauri::Error::from)?;

    app.set_menu(menu)?;

    handle.on_menu_event(move |app_handle, event| {
        let id = event.id().as_ref();
        if id == "logout" {
            let _ = app_handle.emit("app-menu-logout", ());
        } else if id == "shortcut-mic" {
            emit_meeting_shortcut(app_handle, "audio", None);
        } else if id == "shortcut-video" {
            emit_meeting_shortcut(app_handle, "video", None);
        } else if id == "shortcut-leave" {
            emit_meeting_shortcut(app_handle, "leave", None);
        } else if id == "shortcut-sound" {
            emit_meeting_shortcut(app_handle, "sound", None);
        }
    });

    Ok(())
}
