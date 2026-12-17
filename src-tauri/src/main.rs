#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod winenv;

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use winenv::{Env, Monitor, Sensor};

const STOKES: &str = "stokes";
const HAMILTON: &str = "hamilton";
const HITBOX_PAD: f64 = 4.0;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    mode: String,
    visible: bool,
    sound: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { mode: STOKES.into(), visible: true, sound: true }
    }
}

#[derive(Clone, Copy, Debug, Deserialize)]
struct HitRect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

impl HitRect {
    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x - HITBOX_PAD
            && x <= self.x + self.w + HITBOX_PAD
            && y >= self.y - HITBOX_PAD
            && y <= self.y + self.h + HITBOX_PAD
    }
}

struct Shared {
    settings: Settings,
    monitor: Monitor,
    hitboxes: Vec<HitRect>,
    env: Option<Env>,
}

struct AppState(Mutex<Shared>);

impl AppState {
    fn lock(&self) -> MutexGuard<'_, Shared> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

struct TrayItems {
    stokes: CheckMenuItem<Wry>,
    hamilton: CheckMenuItem<Wry>,
    show: CheckMenuItem<Wry>,
    sound: CheckMenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn get_state(state: State<'_, AppState>) -> Settings {
    state.lock().settings.clone()
}

#[tauri::command]
fn get_env(state: State<'_, AppState>) -> Option<Env> {
    state.lock().env.clone()
}

#[tauri::command]
fn set_hitboxes(state: State<'_, AppState>, rects: Vec<HitRect>) {
    state.lock().hitboxes = rects;
}

// ---------------------------------------------------------------- settings

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("settings.json"))
}

fn load_settings(app: &AppHandle) -> Settings {
    let mut s: Settings = settings_path(app)
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default();
    if s.mode != STOKES && s.mode != HAMILTON {
        s.mode = STOKES.into();
    }
    s
}

/// Write to a temp file and rename, so a full disk cannot leave an empty file.
fn save_settings(app: &AppHandle, s: &Settings) {
    let Some(path) = settings_path(app) else { return };
    let write = || -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(s)?)?;
        fs::rename(&tmp, &path)
    };
    if let Err(e) = write() {
        eprintln!("could not save settings: {e}");
    }
}

/// Change settings, then bring the disk, the menu and the tray icon in line.
fn update_settings(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Settings {
    let settings = {
        let state = app.state::<AppState>();
        let mut shared = state.lock();
        change(&mut shared.settings);
        shared.settings.clone()
    };
    save_settings(app, &settings);
    sync_tray(app, &settings);
    settings
}

fn set_mode(app: &AppHandle, mode: &str) {
    let s = update_settings(app, |s| s.mode = mode.into());
    let _ = app.emit("mode", s.mode);
}

fn toggle_mode(app: &AppHandle) {
    let current = app.state::<AppState>().lock().settings.mode.clone();
    set_mode(app, if current == STOKES { HAMILTON } else { STOKES });
}

fn toggle_visible(app: &AppHandle) {
    let s = update_settings(app, |s| s.visible = !s.visible);
    let _ = app.emit("visible", s.visible);
}

fn toggle_sound(app: &AppHandle) {
    let s = update_settings(app, |s| s.sound = !s.sound);
    let _ = app.emit("sound", s.sound);
}

fn toggle_autostart(app: &AppHandle) {
    let auto = app.autolaunch();
    let result = if auto.is_enabled().unwrap_or(false) { auto.disable() } else { auto.enable() };
    if let Err(e) = result {
        eprintln!("could not change autostart: {e}");
    }
    let settings = app.state::<AppState>().lock().settings.clone();
    sync_tray(app, &settings);
}

// ---------------------------------------------------------------- tray

fn tray_image(mode: &str) -> tauri::Result<Image<'static>> {
    if mode == HAMILTON {
        Image::from_bytes(include_bytes!("../icons/tray-hamilton.png"))
    } else {
        Image::from_bytes(include_bytes!("../icons/tray-stokes.png"))
    }
}

fn tooltip(mode: &str) -> &'static str {
    if mode == HAMILTON {
        "Crease and Kerb: focus"
    } else {
        "Crease and Kerb: chill"
    }
}

/// Windows flips a check item by itself when clicked, so every state is set
/// explicitly here instead of trusting the click.
fn sync_tray(app: &AppHandle, s: &Settings) {
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.stokes.set_checked(s.mode == STOKES);
        let _ = items.hamilton.set_checked(s.mode == HAMILTON);
        let _ = items.show.set_checked(s.visible);
        let _ = items.sound.set_checked(s.sound);
        let _ = items.autostart.set_checked(app.autolaunch().is_enabled().unwrap_or(false));
    }
    if let Some(tray) = app.tray_by_id("main") {
        if let Ok(icon) = tray_image(&s.mode) {
            let _ = tray.set_icon(Some(icon));
        }
        let _ = tray.set_tooltip(Some(tooltip(&s.mode)));
    }
}

fn build_tray(app: &AppHandle, s: &Settings) -> tauri::Result<()> {
    let check = |id: &str, text: &str, enabled: bool| {
        CheckMenuItem::with_id(app, id, text, enabled, false, None::<&str>)
    };
    let items = TrayItems {
        stokes: check("stokes", "Stokesy (chill)", true)?,
        hamilton: check("hamilton", "LH 44 (focus, coming in Phase 2)", false)?,
        show: check("show", "Show pet\tCtrl+Alt+P", true)?,
        sound: check("sound", "Sound", true)?,
        autostart: check("autostart", "Start with Windows", true)?,
    };
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &items.stokes,
            &items.hamilton,
            &PredefinedMenuItem::separator(app)?,
            &items.show,
            &items.sound,
            &items.autostart,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    app.manage(items);

    TrayIconBuilder::with_id("main")
        .icon(tray_image(&s.mode)?)
        .tooltip(tooltip(&s.mode))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "stokes" => set_mode(app, STOKES),
            "hamilton" => set_mode(app, HAMILTON),
            "show" => toggle_visible(app),
            "sound" => toggle_sound(app),
            "autostart" => toggle_autostart(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_mode(tray.app_handle());
            }
        })
        .build(app)?;
    sync_tray(app, s);
    Ok(())
}

// ---------------------------------------------------------------- shortcuts

fn mode_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyM)
}

fn show_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP)
}

fn register_shortcuts(app: &AppHandle) {
    for (name, shortcut) in [("Ctrl+Alt+M", mode_shortcut()), ("Ctrl+Alt+P", show_shortcut())] {
        if let Err(e) = app.global_shortcut().register(shortcut) {
            eprintln!("{name} is unavailable, continuing without it: {e}");
        }
    }
}

// ---------------------------------------------------------------- threads

/// Makes the overlay clickable only while the cursor is over the pet.
fn spawn_cursor_thread(app: AppHandle, hwnd: isize) {
    thread::spawn(move || {
        let mut click_through = true;
        let mut last_down = Instant::now();
        loop {
            thread::sleep(Duration::from_millis(16));
            if winenv::mouse_button_down() {
                last_down = Instant::now();
            }
            let Some((px, py)) = winenv::cursor_pos() else { continue };
            let over = {
                let state = app.state::<AppState>();
                let s = state.lock();
                let m = s.monitor;
                let x = (px - m.x) as f64 / m.scale;
                let y = (py - m.y) as f64 / m.scale;
                let screen_w = m.w as f64 / m.scale;
                // The full-screen rect sent while dragging only counts while a button
                // is held. If the frontend ever missed the release, the overlay would
                // otherwise swallow every click on the desktop.
                let held = last_down.elapsed() < Duration::from_millis(250);
                s.settings.visible
                    && s.hitboxes
                        .iter()
                        .any(|r| r.contains(x, y) && (held || r.w < screen_w * 0.9))
            };
            if over == click_through {
                click_through = !over;
                winenv::set_click_through(hwnd, click_through);
            }
        }
    });
}

/// Watches the taskbar, the focused window and the monitor.
fn spawn_env_thread(app: AppHandle, hwnd: isize) {
    thread::spawn(move || {
        let mut sensor = Sensor::default();
        let mut last_change = Instant::now();
        loop {
            let monitor = {
                let state = app.state::<AppState>();
                let mut s = state.lock();
                if let Some(m) = winenv::primary_monitor() {
                    s.monitor = m;
                }
                s.monitor
            };
            winenv::place_overlay(hwnd, &monitor);

            let env = sensor.sample(&monitor);
            let changed = {
                let state = app.state::<AppState>();
                let mut s = state.lock();
                let changed = s.env.as_ref() != Some(&env);
                if changed {
                    s.env = Some(env.clone());
                }
                changed
            };
            if changed {
                last_change = Instant::now();
                let _ = app.emit("env", env);
            }
            // Sample faster while a window is moving, so he rides it smoothly.
            let moving = last_change.elapsed() < Duration::from_millis(400);
            thread::sleep(Duration::from_millis(if moving { 16 } else { 50 }));
        }
    });
}

/// The Win11 taskbar is topmost too and climbs over us whenever it is used.
fn spawn_topmost_thread(hwnd: isize) {
    thread::spawn(move || loop {
        winenv::apply_overlay_styles(hwnd);
        winenv::assert_topmost(hwnd);
        thread::sleep(Duration::from_secs(1));
    });
}

// ---------------------------------------------------------------- main

fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let window = app.get_webview_window("main").ok_or("main window missing")?;
    let monitor = match winenv::primary_monitor() {
        Some(m) => m,
        None => {
            let m = window.primary_monitor()?.ok_or("no monitor found")?;
            Monitor {
                x: m.position().x,
                y: m.position().y,
                w: m.size().width as i32,
                h: m.size().height as i32,
                scale: m.scale_factor(),
            }
        }
    };
    let settings = load_settings(app);
    app.manage(AppState(Mutex::new(Shared {
        settings: settings.clone(),
        monitor,
        hitboxes: Vec::new(),
        env: None,
    })));

    build_tray(app, &settings)?;
    register_shortcuts(app);

    window.set_ignore_cursor_events(true)?;
    if let Some(hwnd) = winenv::hwnd_of(&window) {
        winenv::place_overlay(hwnd, &monitor);
        window.show()?;
        // After show(), because tao rewrites the extended style when it shows a window.
        winenv::apply_overlay_styles(hwnd);
        winenv::set_click_through(hwnd, true);
        spawn_cursor_thread(app.clone(), hwnd);
        spawn_env_thread(app.clone(), hwnd);
        spawn_topmost_thread(hwnd);
    } else {
        window.show()?;
    }
    Ok(())
}

fn main() {
    if !winenv::claim_single_instance() {
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    if *shortcut == mode_shortcut() {
                        toggle_mode(app);
                    } else if *shortcut == show_shortcut() {
                        toggle_visible(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![get_state, get_env, set_hitboxes])
        .setup(|app| setup(app.handle()))
        .run(tauri::generate_context!())
        .expect("error while running Crease and Kerb");
}
