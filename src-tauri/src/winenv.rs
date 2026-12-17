//! Everything that talks to Win32. Independent of tauri, so the non-Windows
//! stubs at the bottom keep `cargo check` working on other platforms.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Monitor {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub scale: f64,
}

/// The tracked foreground window, in CSS px relative to the overlay.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WinInfo {
    pub id: i64,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub maximized: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Env {
    pub screen_w: f64,
    pub screen_h: f64,
    pub floor_y: f64,
    pub fullscreen: bool,
    pub win: Option<WinInfo>,
}

/// With an auto-hiding taskbar a maximized window covers the whole monitor, just
/// like a fullscreen one. The difference is that it still has its window frame:
/// browsers and players drop theirs when they go fullscreen.
#[cfg_attr(not(windows), allow(dead_code))]
fn is_fullscreen(covers_monitor: bool, maximized: bool, framed: bool) -> bool {
    covers_monitor && !(maximized && framed)
}

/// Where he stands, in physical px from the top of the monitor: on the taskbar,
/// or on the bottom of the screen when there is none. The overlay is one pixel
/// row short of the monitor, so going lower would cut off his feet.
#[cfg_attr(not(windows), allow(dead_code))]
fn floor_px(work_area_bottom: Option<i32>, monitor_h: i32) -> i32 {
    let lowest = monitor_h - 1;
    work_area_bottom.unwrap_or(lowest).clamp(0, lowest)
}

pub use imp::*;

#[cfg(windows)]
mod imp {
    use super::{floor_px, is_fullscreen, Env, Monitor, WinInfo};
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use std::ffi::c_void;
    use windows::core::w;
    use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HWND, POINT, RECT};
    use windows::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITORINFO,
        MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY,
    };
    use windows::Win32::System::Threading::{CreateMutexW, GetCurrentProcessId};
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect,
        GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, IsZoomed, SetWindowLongPtrW,
        SetWindowPos, SystemParametersInfoW, GWL_EXSTYLE, HWND_TOPMOST, SPI_GETWORKAREA,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
        SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, GWL_STYLE, WS_CAPTION, WS_THICKFRAME, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TRANSPARENT,
    };

    /// Shell surfaces that take the foreground briefly. While one of these is in
    /// front, the previously focused window stays the tracked one.
    const SHELL_CLASSES: &[&str] = &[
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow",
        "XamlExplorerHostIslandWindow",
        "TopLevelWindowForOverflowXamlIsland",
        "NotifyIconOverflowWindow",
        "ForegroundStaging",
    ];
    const DESKTOP_CLASSES: &[&str] = &["Progman", "WorkerW"];

    fn hwnd(h: isize) -> HWND {
        HWND(h as *mut c_void)
    }

    pub fn hwnd_of(window: &impl HasWindowHandle) -> Option<isize> {
        match window.window_handle().ok()?.as_raw() {
            RawWindowHandle::Win32(h) => Some(h.hwnd.get()),
            _ => None,
        }
    }

    /// True if this is the only running copy. The mutex handle is deliberately
    /// never closed: Windows releases it when the process exits.
    pub fn claim_single_instance() -> bool {
        unsafe {
            match CreateMutexW(None, false, w!("Local\\CreaseAndKerb.SingleInstance")) {
                Ok(_) => GetLastError() != ERROR_ALREADY_EXISTS,
                Err(_) => true,
            }
        }
    }

    fn edit_ex_style(h: isize, set: u32, clear: u32) {
        unsafe {
            let old = GetWindowLongPtrW(hwnd(h), GWL_EXSTYLE);
            let new = (old | set as isize) & !(clear as isize);
            if new != old {
                SetWindowLongPtrW(hwnd(h), GWL_EXSTYLE, new);
            }
        }
    }

    /// Never in Alt+Tab, never takes focus.
    pub fn apply_overlay_styles(h: isize) {
        edit_ex_style(h, WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0, 0);
    }

    /// Both bits have to change together. Click-through to other processes needs
    /// LAYERED as well as TRANSPARENT, but a window left LAYERED without layered
    /// attributes never receives the mouse at all.
    pub fn set_click_through(h: isize, on: bool) {
        let bits = WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0;
        if on {
            edit_ex_style(h, bits, 0);
        } else {
            edit_ex_style(h, 0, bits);
        }
    }

    pub fn assert_topmost(h: isize) {
        unsafe {
            let _ = SetWindowPos(
                hwnd(h),
                Some(HWND_TOPMOST),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
            );
        }
    }

    /// Cover the monitor minus one pixel row, so Windows does not treat the
    /// overlay as a fullscreen app. Does nothing if it is already in place.
    pub fn place_overlay(h: isize, m: &Monitor) {
        unsafe {
            let mut r = RECT::default();
            let _ = GetWindowRect(hwnd(h), &mut r);
            let want = (m.x, m.y, m.w, m.h - 1);
            if (r.left, r.top, r.right - r.left, r.bottom - r.top) != want {
                let _ = SetWindowPos(
                    hwnd(h),
                    None,
                    want.0,
                    want.1,
                    want.2,
                    want.3,
                    SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
                );
            }
        }
    }

    pub fn cursor_pos() -> Option<(i32, i32)> {
        let mut p = POINT::default();
        unsafe { GetCursorPos(&mut p) }.ok()?;
        Some((p.x, p.y))
    }

    /// Either physical button, so it also works with swapped mouse buttons.
    pub fn mouse_button_down() -> bool {
        unsafe {
            GetAsyncKeyState(VK_LBUTTON.0 as i32) < 0 || GetAsyncKeyState(VK_RBUTTON.0 as i32) < 0
        }
    }

    fn primary_handle() -> HMONITOR {
        unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) }
    }

    fn monitor_rect(m: HMONITOR) -> Option<RECT> {
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        unsafe { GetMonitorInfoW(m, &mut info) }.as_bool().then_some(info.rcMonitor)
    }

    pub fn primary_monitor() -> Option<Monitor> {
        let handle = primary_handle();
        let r = monitor_rect(handle)?;
        let (mut dx, mut dy) = (96u32, 96u32);
        unsafe { GetDpiForMonitor(handle, MDT_EFFECTIVE_DPI, &mut dx, &mut dy) }.ok()?;
        Some(Monitor {
            x: r.left,
            y: r.top,
            w: r.right - r.left,
            h: r.bottom - r.top,
            scale: dx as f64 / 96.0,
        })
    }

    fn class_name(h: HWND) -> String {
        let mut buf = [0u16; 256];
        let n = unsafe { GetClassNameW(h, &mut buf) }.max(0) as usize;
        String::from_utf16_lossy(&buf[..n])
    }

    fn is_ours(h: HWND) -> bool {
        let mut pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(h, Some(&mut pid));
            pid == GetCurrentProcessId()
        }
    }

    fn is_cloaked(h: HWND) -> bool {
        let mut cloaked = 0u32;
        let result = unsafe {
            DwmGetWindowAttribute(
                h,
                DWMWA_CLOAKED,
                &mut cloaked as *mut u32 as *mut c_void,
                std::mem::size_of::<u32>() as u32,
            )
        };
        result.is_ok() && cloaked != 0
    }

    /// The visible edges, without the invisible resize border GetWindowRect includes.
    fn visible_rect(h: HWND) -> Option<RECT> {
        let mut r = RECT::default();
        let dwm = unsafe {
            DwmGetWindowAttribute(
                h,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut r as *mut RECT as *mut c_void,
                std::mem::size_of::<RECT>() as u32,
            )
        };
        if dwm.is_err() {
            unsafe { GetWindowRect(h, &mut r) }.ok()?;
        }
        Some(r)
    }

    fn has_frame(h: HWND) -> bool {
        let style = unsafe { GetWindowLongPtrW(h, GWL_STYLE) } as u32;
        style & WS_CAPTION.0 == WS_CAPTION.0 || style & WS_THICKFRAME.0 != 0
    }

    fn work_area_bottom() -> Option<i32> {
        let mut r = RECT::default();
        unsafe {
            SystemParametersInfoW(
                SPI_GETWORKAREA,
                0,
                Some(&mut r as *mut RECT as *mut c_void),
                SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
            )
        }
        .ok()?;
        Some(r.bottom)
    }

    #[derive(Default)]
    pub struct Sensor {
        tracked: Option<isize>,
    }

    impl Sensor {
        fn update_tracked(&mut self) {
            let fg = unsafe { GetForegroundWindow() };
            if fg.is_invalid() || is_ours(fg) {
                return;
            }
            let class = class_name(fg);
            if SHELL_CLASSES.contains(&class.as_str()) {
                return;
            }
            self.tracked = if DESKTOP_CLASSES.contains(&class.as_str()) {
                None
            } else {
                Some(fg.0 as isize)
            };
        }

        pub fn sample(&mut self, m: &Monitor) -> Env {
            self.update_tracked();
            let css = |px: i32, origin: i32| (px - origin) as f64 / m.scale;
            let screen_h = m.h as f64 / m.scale;
            let floor_y = floor_px(work_area_bottom().map(|b| b - m.y), m.h) as f64 / m.scale;

            let mut fullscreen = false;
            let win = self.tracked.and_then(|id| {
                let h = hwnd(id);
                let usable = unsafe {
                    IsWindow(Some(h)).as_bool()
                        && IsWindowVisible(h).as_bool()
                        && !IsIconic(h).as_bool()
                } && !is_cloaked(h);
                if !usable {
                    return None;
                }
                let r = visible_rect(h)?;
                let maximized = unsafe { IsZoomed(h) }.as_bool();
                let mon = unsafe { MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST) };
                // A fullscreen app on some other monitor is not our problem.
                if mon == primary_handle() {
                    let covers = r.left <= m.x
                        && r.top <= m.y
                        && r.right >= m.x + m.w
                        && r.bottom >= m.y + m.h;
                    fullscreen = is_fullscreen(covers, maximized, has_frame(h));
                }
                Some(WinInfo {
                    id: id as i64,
                    x: css(r.left, m.x),
                    y: css(r.top, m.y),
                    w: (r.right - r.left) as f64 / m.scale,
                    h: (r.bottom - r.top) as f64 / m.scale,
                    maximized,
                })
            });

            Env { screen_w: m.w as f64 / m.scale, screen_h, floor_y, fullscreen, win }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::{Env, Monitor};
    use raw_window_handle::HasWindowHandle;

    pub fn hwnd_of(_window: &impl HasWindowHandle) -> Option<isize> {
        None
    }
    pub fn claim_single_instance() -> bool {
        true
    }
    pub fn apply_overlay_styles(_h: isize) {}
    pub fn set_click_through(_h: isize, _on: bool) {}
    pub fn assert_topmost(_h: isize) {}
    pub fn place_overlay(_h: isize, _m: &Monitor) {}
    pub fn cursor_pos() -> Option<(i32, i32)> {
        None
    }
    pub fn mouse_button_down() -> bool {
        false
    }
    pub fn primary_monitor() -> Option<Monitor> {
        None
    }

    #[derive(Default)]
    pub struct Sensor;

    impl Sensor {
        pub fn sample(&mut self, m: &Monitor) -> Env {
            let (screen_w, screen_h) = (m.w as f64 / m.scale, m.h as f64 / m.scale);
            Env { screen_w, screen_h, floor_y: screen_h, fullscreen: false, win: None }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{floor_px, is_fullscreen};

    #[test]
    fn maximized_with_a_hidden_taskbar_is_not_fullscreen() {
        assert!(!is_fullscreen(true, true, true));
    }

    #[test]
    fn real_fullscreen_still_counts() {
        assert!(is_fullscreen(true, false, false));
        // A browser that was maximized before F11 can stay "maximized", frameless.
        assert!(is_fullscreen(true, true, false));
    }

    #[test]
    fn floor_is_the_taskbar_or_the_bottom_of_the_screen() {
        assert_eq!(floor_px(Some(1020), 1080), 1020);
        assert_eq!(floor_px(Some(1080), 1080), 1079);
        assert_eq!(floor_px(None, 1080), 1079);
    }
}
