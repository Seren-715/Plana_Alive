#![recursion_limit = "256"]
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bubble;
mod live;
mod provider;
mod releases;
mod system;
mod vision;
mod web;

use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{cookie::Jar, Client};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio_util::sync::CancellationToken;

const CLOUD: &str = "http://8.156.38.132";
struct Runtime {
    client: Client,
    provider: Mutex<provider::Provider>,
    vision: Mutex<provider::Provider>,
    live: Mutex<live::Live>,
    observation: Mutex<Option<system::Observation>>,
    directory: PathBuf,
    settings: Mutex<Value>,
    requests: Mutex<HashMap<String, CancellationToken>>,
    control: tokio::sync::Mutex<()>,
    character: tokio::sync::Mutex<()>,
    bubble_ready: AtomicBool,
    bubble_height: Mutex<f64>,
    stream_started: AtomicBool,
    position_revision: AtomicU64,
}
fn defaults() -> Value {
    json!({"width":420,"height":640,"alwaysOnTop":true,"clickThrough":false,"windowLocked":false,
        "renderScale":1.5,"zoom":1.0,"x":0.0,"y":0.0,"chatVoice":true,"mouseTracking":true,"headpat":true,"hoverDialog":true,
        "subtitlesEnabled":true,"subtitleFontSize":16,"subtitleMaxLines":3,"subtitleSilentSeconds":6,
        "subtitleTailSeconds":0.8,"panelOpacity":0.22,"glassBlur":false,"transitionsEnabled":true,"timeAwareness":true,"autoStart":false,"touchVoice":true,"bubbleAlwaysOnTop":true,"agentEnabled":true,"awarenessEnabled":false,"windowTextEnabled":false,"proactiveEnabled":false,"proactiveVoice":false,"proactiveQuietFullscreen":true,"proactiveInterval":45,"awarenessPollSeconds":1,"proactiveCooldown":180,"liveProbability":25,"liveInterval":30,"liveVision":false,"liveRoom":"","dialogWidth":340,"dialogFontSize":13,"dialogX":0,"dialogY":12,"subtitleWidth":55,"subtitleX":0,"subtitleY":0,"visionEnabled":false,"visionInterval":30,"idleEnabled":true,"idleVoice":false,"idleInterval":240,"windowX":null,"windowY":null})
}
fn validate(patch: &Value, previous: &Value) -> Result<Value, String> {
    let mut result = previous.clone();
    let entries = patch.as_object().ok_or("设置格式错误")?;
    for (key, value) in entries {
        let original = defaults();
        let default = original
            .get(key)
            .ok_or_else(|| format!("未知设置：{key}"))?;
        if matches!(key.as_str(), "windowX" | "windowY") {
            if !value.is_null() && !value.as_i64().is_some_and(|v| v.abs() <= 100000) {
                return Err("窗口位置无效".into());
            }
        } else if key == "liveRoom" {
            if !value
                .as_str()
                .is_some_and(|s| s.len() <= 100 && !s.chars().any(char::is_control))
            {
                return Err("直播间设置无效".into());
            }
        } else if default.is_boolean() {
            if !value.is_boolean() {
                return Err("开关格式错误".into());
            }
        } else {
            let number = value
                .as_f64()
                .filter(|v| v.is_finite())
                .ok_or("设置必须为有效数值")?;
            let (min, max, integer) = match key.as_str() {
                "width" => (240., 1800., true),
                "height" => (320., 2000., true),
                "zoom" => (0.5, 2.5, false),
                "x" | "y" => (-1., 1., false),
                "visionInterval" => (15., 300., false),
                "idleInterval" => (60., 1800., false),
                "proactiveInterval" => (15., 1800., false),
                "awarenessPollSeconds" => (1., 10., false),
                "proactiveCooldown" => (60., 1800., false),
                "liveProbability" => (5., 100., false),
                "liveInterval" => (15., 300., false),
                "dialogWidth" => (240., 650., false),
                "dialogFontSize" => (11., 24., false),
                "dialogX" | "dialogY" => (-1000., 1000., false),
                "subtitleWidth" => (30., 95., false),
                "subtitleX" => (-40., 40., false),
                "subtitleY" => (-40., 90., false),
                "renderScale" => (1., 2., false),
                "panelOpacity" => (0., 1., false),
                "subtitleFontSize" => (12., 64., true),
                "subtitleMaxLines" => (2., 8., true),
                "subtitleSilentSeconds" => (2., 15., false),
                "subtitleTailSeconds" => (0., 5., false),
                _ => return Err("未知数值设置".into()),
            };
            if number < min || number > max || (integer && number.fract() != 0.) {
                return Err(format!("设置超出范围：{key}"));
            }
        }
        result[key] = value.clone();
    }
    Ok(result)
}
fn store(path: PathBuf, value: &Value) -> Result<(), String> {
    let temp = path.with_extension("tmp");
    fs::write(
        &temp,
        serde_json::to_vec_pretty(value).map_err(|_| "设置编码失败")?,
    )
    .map_err(|_| "写入设置失败")?;
    fs::rename(temp, path).map_err(|_| "保存设置失败".to_string())
}
fn authorize(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("操作仅允许从设置窗口发起".into());
    }
    Ok(())
}
fn apply_panel(app: &tauri::AppHandle, settings: &Value) {
    #[cfg(target_os = "windows")]
    if let Some(window) = app.get_webview_window("main") {
        if let Ok(hwnd) = window.hwnd() {
            // Use the compositor backdrop instead of the legacy accent blur,
            // which repaints poorly while moving on recent Windows 11 builds.
            unsafe {
                use windows_sys::Win32::Graphics::Dwm::*;
                let light = 0u32;
                let corner = 2u32;
                let backdrop = if settings["glassBlur"].as_bool().unwrap_or(false) {
                    DWMSBT_TRANSIENTWINDOW
                } else {
                    DWMSBT_NONE
                };
                DwmSetWindowAttribute(
                    hwnd.0 as _,
                    DWMWA_USE_IMMERSIVE_DARK_MODE as _,
                    (&light as *const u32).cast(),
                    4,
                );
                DwmSetWindowAttribute(
                    hwnd.0 as _,
                    DWMWA_WINDOW_CORNER_PREFERENCE as _,
                    (&corner as *const u32).cast(),
                    4,
                );
                DwmSetWindowAttribute(
                    hwnd.0 as _,
                    DWMWA_SYSTEMBACKDROP_TYPE as _,
                    (&backdrop as *const i32).cast(),
                    4,
                );
            }
        }
    }
}
#[tauri::command]
fn initialize(window: WebviewWindow, state: State<Runtime>) -> Result<Value, String> {
    if !matches!(window.label(), "main" | "character") {
        return Err("来源窗口无效".into());
    }
    Ok(
        json!({"settings":*state.settings.lock().unwrap(),"version":env!("CARGO_PKG_VERSION"),"cloud":CLOUD}),
    )
}

fn apply_character(app: &tauri::AppHandle, settings: &Value) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("character") {
        w.set_always_on_top(settings["alwaysOnTop"].as_bool().unwrap())
            .map_err(|e| e.to_string())?;
        w.set_ignore_cursor_events(settings["clickThrough"].as_bool().unwrap())
            .map_err(|e| e.to_string())?;
        let width = settings["width"].as_f64().unwrap();
        let height = settings["height"].as_f64().unwrap();
        let current = w
            .inner_size()
            .map_err(|e| e.to_string())?
            .to_logical::<f64>(w.scale_factor().map_err(|e| e.to_string())?);
        if (current.width - width).abs() > 1. || (current.height - height).abs() > 1. {
            w.set_size(tauri::LogicalSize::new(width, height))
                .map_err(|e| e.to_string())?;
        }
    }
    app.emit("settings-changed", settings)
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn save_settings(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<Runtime>,
    patch: Value,
) -> Result<Value, String> {
    authorize(&window)?;
    let next = {
        let mut guard = state.settings.lock().unwrap();
        let next = validate(&patch, &guard)?;
        if patch.get("autoStart").is_some() {
            system::autostart(next["autoStart"].as_bool().unwrap_or(false))?;
        }
        store(state.directory.join("settings.json"), &next)?;
        *guard = next.clone();
        next
    };
    apply_character(&app, &next)?;
    apply_panel(&app, &next);
    Ok(next)
}
#[tauri::command]
fn import_settings(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<Runtime>,
) -> Result<Value, String> {
    authorize(&window)?;
    let base = std::env::var_os("APPDATA").ok_or("无法定位旧版设置")?;
    let old = PathBuf::from(base).join("plana-alive-desktop/settings.json");
    let value: Value = serde_json::from_slice(&fs::read(old).map_err(|_| "没有找到旧版设置")?)
        .map_err(|_| "旧版设置无法读取")?;
    let mut restored = defaults();
    for key in defaults().as_object().unwrap().keys() {
        if let Some(v) = value.get(key) {
            if let Ok(next) = validate(&json!({key:v}), &restored) {
                restored = next;
            }
        }
    }
    save_settings(app, window, state, restored)
}
#[tauri::command]
async fn character_window(
    app: tauri::AppHandle,
    window: WebviewWindow,
    visible: bool,
) -> Result<(), String> {
    authorize(&window)?;
    set_character_visibility(&app, visible).await
}
async fn set_character_visibility(app: &tauri::AppHandle, visible: bool) -> Result<(), String> {
    let runtime = app.state::<Runtime>();
    let _creation = runtime.character.lock().await;
    if let Some(w) = app.get_webview_window("character") {
        if visible { w.show() } else { w.hide() }.map_err(|e| e.to_string())?;
    } else if visible {
        let cfg = runtime.settings.lock().unwrap().clone();
        WebviewWindowBuilder::new(
            app,
            "character",
            WebviewUrl::App("index.html#character".into()),
        )
        .title("普拉娜")
        .additional_browser_args("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows")
        .inner_size(
            cfg["width"].as_f64().unwrap(),
            cfg["height"].as_f64().unwrap(),
        )
        .min_inner_size(240., 320.)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(false)
        .always_on_top(cfg["alwaysOnTop"].as_bool().unwrap())
        .background_color(tauri::webview::Color(0, 0, 0, 1))
        .build()
        .map_err(|e| e.to_string())?;
        apply_character(app, &cfg)?;
        if let Some(w) = app.get_webview_window("character") {
            if let (Some(x), Some(y)) = (cfg["windowX"].as_i64(), cfg["windowY"].as_i64()) {
                let monitors = w.available_monitors().unwrap_or_default();
                if monitors.iter().any(|m| {
                    let a = m.work_area();
                    x + cfg["width"].as_i64().unwrap_or(420) > a.position.x as i64 + 48
                        && x < (a.position.x as i64 + a.size.width as i64 - 48)
                        && y + cfg["height"].as_i64().unwrap_or(640) > a.position.y as i64 + 48
                        && y < (a.position.y as i64 + a.size.height as i64 - 48)
                }) {
                    let _ = w.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
                }
            }
        }
    }
    if !visible {
        hide_bubble(app);
    }
    app.emit("character-visibility", visible)
        .map_err(|e| e.to_string())
}
fn hide_bubble(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("bubble") {
        let _ = w.hide();
    }
}
#[tauri::command]
fn bubble_ready(window: WebviewWindow, state: State<Runtime>) -> Result<(), String> {
    if window.label() != "bubble" {
        return Err("仅允许字幕窗口调用".into());
    }
    state.bubble_ready.store(true, Ordering::Release);
    Ok(())
}
#[tauri::command]
fn bubble_height(window: WebviewWindow, state: State<Runtime>, height: f64) -> Result<(), String> {
    if window.label() != "bubble" || !height.is_finite() || !(20. ..=1200.).contains(&height) {
        return Err("字幕尺寸无效".into());
    }
    *state.bubble_height.lock().unwrap() = height;
    Ok(())
}
#[tauri::command]
fn character_viewport(window: WebviewWindow)->Result<Value,String>{
    if window.label()!="character" {return Err("来源窗口无效".into())}
    let scale=window.scale_factor().map_err(|e|e.to_string())?;
    let origin=window.inner_position().map_err(|e|e.to_string())?;
    let size=window.inner_size().map_err(|e|e.to_string())?;
    let monitor=window.current_monitor().map_err(|e|e.to_string())?.ok_or("无法获取屏幕")?;
    let area=monitor.work_area();
    let left=(origin.x as f64).max(area.position.x as f64);
    let top=(origin.y as f64).max(area.position.y as f64);
    let right=(origin.x as f64+size.width as f64).min(area.position.x as f64+area.size.width as f64);
    let bottom=(origin.y as f64+size.height as f64).min(area.position.y as f64+area.size.height as f64);
    Ok(json!({"x":(left-origin.x as f64)/scale,"y":(top-origin.y as f64)/scale,"width":(right-left).max(1.)/scale,"height":(bottom-top).max(1.)/scale}))
}
#[tauri::command]
async fn character_bubble(
    app: tauri::AppHandle,
    window: WebviewWindow,
    text: String,
    model: Option<bubble::Rect>,
    head: Option<bubble::Rect>,
) -> Result<(), String> {
    if window.label() != "character" {
        return Err("仅允许角色更新字幕".into());
    }
    let runtime = app.state::<Runtime>();
    let _creation = runtime.character.lock().await;
    let cfg = runtime.settings.lock().unwrap().clone();
    if text.is_empty()
        || !cfg["subtitlesEnabled"].as_bool().unwrap_or(true)
        || !window.is_visible().unwrap_or(false)
        || window.is_minimized().unwrap_or(false)
    {
        hide_bubble(&app);
        return Ok(());
    }
    let Some(model) = model.filter(|r| r.valid()) else {
        hide_bubble(&app);
        return Ok(());
    };
    let head = head.filter(|r| r.valid()).unwrap_or(model);
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let origin = window.inner_position().map_err(|e| e.to_string())?;
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("无法获取屏幕")?;
    let area = monitor.work_area();
    let desktop = |r: bubble::Rect| bubble::Rect {
        x: origin.x as f64 + r.x * scale,
        y: origin.y as f64 + r.y * scale,
        width: r.width * scale,
        height: r.height * scale,
    };
    let width = (model.height * 0.48 * cfg["subtitleWidth"].as_f64().unwrap_or(55.) / 55.)
        .clamp(180., 320.);
    let height = *runtime.bubble_height.lock().unwrap();
    let mut bounds = bubble::place(
        desktop(model),
        desktop(head),
        bubble::Rect {
            x: area.position.x as f64,
            y: area.position.y as f64,
            width: area.size.width as f64,
            height: area.size.height as f64,
        },
        width * scale,
        height * scale,
        scale,
    );
    bounds.x = (bounds.x + cfg["subtitleX"].as_f64().unwrap_or(0.) / 100. * model.width * scale)
        .clamp(
            area.position.x as f64 + 8. * scale,
            area.position.x as f64 + area.size.width as f64 - bounds.width - 8. * scale,
        );
    bounds.y = (bounds.y + cfg["subtitleY"].as_f64().unwrap_or(0.) / 100. * model.height * scale)
        .clamp(
            area.position.y as f64 + 8. * scale,
            area.position.y as f64 + area.size.height as f64 - bounds.height - 8. * scale,
        );
    let bubble = if let Some(w) = app.get_webview_window("bubble") {
        w
    } else {
        WebviewWindowBuilder::new(&app,"bubble",WebviewUrl::App("index.html#bubble".into()))
            .title("普拉娜 · 字幕").additional_browser_args("--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows")
            .decorations(false).transparent(true).shadow(false).skip_taskbar(true).resizable(false).focusable(false).visible(false)
            .background_color(tauri::webview::Color(0,0,0,0)).build().map_err(|e|e.to_string())?
    };
    bubble
        .set_ignore_cursor_events(true)
        .map_err(|e| e.to_string())?;
    bubble
        .set_always_on_top(cfg["bubbleAlwaysOnTop"].as_bool().unwrap_or(true))
        .map_err(|e| e.to_string())?;
    let size = tauri::PhysicalSize::new(bounds.width.round() as u32, bounds.height.round() as u32);
    if bubble.inner_size().ok() != Some(size) {
        bubble.set_size(size).map_err(|e| e.to_string())?;
    }
    let position = tauri::PhysicalPosition::new(bounds.x.round() as i32, bounds.y.round() as i32);
    if bubble.outer_position().ok() != Some(position) {
        bubble.set_position(position).map_err(|e| e.to_string())?;
    }
    if runtime.bubble_ready.load(Ordering::Acquire) {
        bubble.emit("bubble-update",json!({"text":text,"side":bounds.side,"fontSize":cfg["subtitleFontSize"],"maxLines":cfg["subtitleMaxLines"]})).map_err(|e|e.to_string())?;
        if !bubble.is_visible().unwrap_or(false) {
            bubble.show().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
fn reveal_panel(app: tauri::AppHandle) -> Result<(), String> {
    let panel = app.get_webview_window("main").ok_or("面板尚未就绪")?;
    panel.show().map_err(|e| e.to_string())?;
    panel.unminimize().map_err(|e| e.to_string())?;
    panel.set_focus().map_err(|e| e.to_string())
}
#[tauri::command]
fn show_panel(app: tauri::AppHandle, window: WebviewWindow) -> Result<(), String> {
    if !matches!(window.label(), "main" | "character") {
        return Err("来源窗口无效".into());
    }
    reveal_panel(app)
}
#[tauri::command]
fn quit_app(app: tauri::AppHandle, window: WebviewWindow) -> Result<(), String> {
    if !matches!(window.label(), "main" | "character") {
        return Err("来源窗口无效".into());
    }
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn character_chat(
    app: tauri::AppHandle,
    window: WebviewWindow,
    id: String,
    text: String,
) -> Result<(), String> {
    if window.label() != "character" {
        return Err("仅允许从角色输入框发起".into());
    }
    if text.trim().is_empty() || text.chars().count() > 2000 || id.len() > 80 {
        return Err("请输入 1–2000 字的消息".into());
    }
    app.emit_to(
        "main",
        "character-chat-send",
        json!({"id":id,"text":text.trim()}),
    )
    .map_err(|e| e.to_string())
}
fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::{
        menu::{Menu, MenuItem},
        tray::TrayIconBuilder,
    };
    let panel = MenuItem::with_id(app, "panel", "打开面板", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出软件", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&panel, &quit])?;
    let mut pixels = vec![0u8; 24 * 24 * 4];
    for y in 0usize..24 {
        for x in 0usize..24 {
            if x.abs_diff(12) + y.abs_diff(12) < 11 {
                let i = (y * 24 + x) * 4;
                pixels[i..i + 4].copy_from_slice(&[201, 72, 150, 255]);
            }
        }
    }
    TrayIconBuilder::with_id("companion")
        .icon(tauri::image::Image::new_owned(pixels, 24, 24))
        .tooltip("PLANA ALIVE · 普拉娜")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "panel" => {
                let _ = reveal_panel(app.clone());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

fn allowed(route: &str, body: &Option<Value>) -> bool {
    if body.is_some() {
        matches!(
            route,
            "/api/chat"
                | "/api/tts"
                | "/api/control"
                | "/api/action"
                | "/api/feedback"
                | "/api/diagnostics/hardware"
        )
    } else {
        matches!(
            route,
            "/api/catalog" | "/api/state" | "/api/inference/config"
        )
    }
}
async fn execute(
    app: &tauri::AppHandle,
    state: &Runtime,
    route: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let _serial = if matches!(route, "/api/control" | "/api/action") {
        Some(state.control.lock().await)
    } else {
        None
    };
    let mut req = if let Some(ref b) = body {
        state.client.post(format!("{CLOUD}{route}")).json(b)
    } else {
        state.client.get(format!("{CLOUD}{route}"))
    };
    req = req.timeout(Duration::from_secs(if route == "/api/tts" {
        210
    } else {
        65
    }));
    let response = req.send().await.map_err(|e| {
        if e.is_timeout() {
            "请求超时，请稍后重试"
        } else {
            "无法连接云端服务"
        }
        .to_string()
    })?;
    // Persist only the server-issued device token; session and credentials never reach the UI.
    for h in response.headers().get_all(reqwest::header::SET_COOKIE) {
        if let Ok(cookie) = h.to_str() {
            if cookie.starts_with("plana_device=") {
                let token = cookie.split(';').next().unwrap();
                let _ = store(
                    state.directory.join("device.json"),
                    &json!({"cookie":token}),
                );
            }
        }
    }
    let status = response.status();
    if !status.is_success() {
        let value: Value = response.json().await.unwrap_or_default();
        let code = value["code"].as_str().unwrap_or("");
        return Err(format!(
            "{code} {}",
            value["error"]
                .as_str()
                .map(str::to_owned)
                .unwrap_or_else(|| format!("云端请求失败（HTTP {}）", status.as_u16()))
        ));
    }
    if route == "/api/tts" {
        let bytes = response.bytes().await.map_err(|_| "音频下载中断")?;
        if bytes.len() < 44 || !bytes.starts_with(b"RIFF") || &bytes[8..12] != b"WAVE" {
            return Err("语音服务返回了无效音频".into());
        }
        return Ok(json!({"audio":STANDARD.encode(bytes)}));
    }
    let value: Value = response.json().await.map_err(|_| "云端返回了无效数据")?;
    if route == "/api/state" || route == "/api/control" {
        let _ = app.emit("character-state", &value);
    }
    Ok(value)
}
#[tauri::command]
async fn cloud_request(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Runtime>,
    route: String,
    body: Option<Value>,
    id: String,
) -> Result<Value, String> {
    if body.as_ref().is_some_and(|b| b.to_string().len() > 150000) {
        return Err("请求过大".into());
    }
    if !allowed(&route, &body) || id.len() > 100 || id.is_empty() {
        return Err("不支持的请求".into());
    }
    if window.label() != "main"
        && !(body.is_none() && matches!(route.as_str(), "/api/catalog" | "/api/state"))
    {
        return Err("来源窗口无效".into());
    }
    let cancel = CancellationToken::new();
    {
        let mut pending = state.requests.lock().unwrap();
        if pending.len() >= 16 || pending.contains_key(&id) {
            return Err("请求过于频繁".into());
        }
        pending.insert(id.clone(), cancel.clone());
    }
    let result = tokio::select! {_ = cancel.cancelled()=>Err("已取消".into()),v=execute(&app,&state,&route,body)=>v};
    state.requests.lock().unwrap().remove(&id);
    result
}
#[tauri::command]
fn cancel_request(window: WebviewWindow, state: State<Runtime>, id: String) -> Result<(), String> {
    authorize(&window)?;
    if let Some(t) = state.requests.lock().unwrap().get(&id) {
        t.cancel();
    }
    Ok(())
}
#[tauri::command]
fn connect_events(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<Runtime>,
) -> Result<(), String> {
    authorize(&window)?;
    if state.stream_started.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    tauri::async_runtime::spawn(async move {
        loop {
            let runtime = app.state::<Runtime>();
            if let Ok(mut response) = runtime
                .client
                .get(format!("{CLOUD}/api/events"))
                .timeout(Duration::from_secs(3600))
                .send()
                .await
            {
                if response.status().is_success() {
                    let mut buffer = Vec::new();
                    while let Ok(Some(chunk)) = response.chunk().await {
                        buffer.extend_from_slice(&chunk);
                        if buffer.len() > 1_000_000 {
                            break;
                        }
                        while let Some(event) = next_event(&mut buffer) {
                            let name = event
                                .lines()
                                .find_map(|l| l.strip_prefix("event:"))
                                .map(str::trim)
                                .unwrap_or("");
                            let data = event
                                .lines()
                                .filter_map(|l| l.strip_prefix("data:"))
                                .map(str::trim)
                                .collect::<Vec<_>>()
                                .join("\n");
                            if let Ok(value) = serde_json::from_str::<Value>(&data) {
                                match name {
                                    "state" => {
                                        let _ = app.emit("character-state", value);
                                    }
                                    "action" => {
                                        let _ = app.emit("character-action", value);
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                }
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
    });
    Ok(())
}
fn main() {
    let updated_from=releases::after_update();
    tauri::Builder::default()
        .setup(move |app| {
            let directory = app.path().app_data_dir()?;
            fs::create_dir_all(&directory)?;
            let mut settings = defaults();
            if let Ok(bytes) = fs::read(directory.join("settings.json")) {
                if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                    if let Some(entries) = v.as_object() {
                        for (key, value) in entries {
                            if let Ok(next) = validate(&json!({key:value}), &settings) {
                                settings = next;
                            }
                        }
                    }
                }
            }
            if let Some(old)=&updated_from {
                if system::autostart(true).is_ok() {
                    let _=system::remove_old_startup(old);
                    settings["autoStart"]=json!(true);
                    let _=store(directory.join("settings.json"),&settings);
                }
            }
            let cookies = Arc::new(Jar::default());
            if let Ok(bytes) = fs::read(directory.join("device.json")) {
                if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                    if let Some(c) = v["cookie"].as_str() {
                        cookies.add_cookie_str(c, &CLOUD.parse().unwrap());
                    }
                }
            }
            let client = Client::builder()
                .cookie_provider(cookies.clone())
                .redirect(reqwest::redirect::Policy::none())
                .user_agent(concat!("PlanaAliveNext/",env!("CARGO_PKG_VERSION")))
                .build()?;
            app.manage(Runtime {
                client,
                provider: Mutex::new(provider::load(&directory)),
                vision: Mutex::new(provider::load_file(&directory, "vision-provider.json")),
                live: Mutex::new(live::Live::default()),
                observation: Mutex::new(None),
                directory,
                settings: Mutex::new(settings.clone()),
                requests: Mutex::new(HashMap::new()),
                control: tokio::sync::Mutex::new(()),
                character: tokio::sync::Mutex::new(()),
                bubble_ready: AtomicBool::new(false),
                bubble_height: Mutex::new(100.),
                stream_started: AtomicBool::new(false),
                position_revision: AtomicU64::new(0),
            });
            apply_panel(app.handle(), &settings);
            setup_tray(app.handle())?;
            {
                use tauri::Listener;
                let handle = app.handle().clone();
                app.listen("panel-attention", move |_| {
                    let _ = reveal_panel(handle.clone());
                });
            }
            system::shortcuts(app.handle().clone());
            if std::env::args().any(|arg| arg == "--background") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Moved(position) = event {
                if window.label() == "character" {
                    let runtime = window.state::<Runtime>();
                    let mut settings = runtime.settings.lock().unwrap();
                    settings["windowX"] = json!(position.x);
                    settings["windowY"] = json!(position.y);
                    let revision = runtime.position_revision.fetch_add(1, Ordering::AcqRel) + 1;
                    drop(settings);
                    let handle = window.app_handle().clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(400)).await;
                        let runtime = handle.state::<Runtime>();
                        if runtime.position_revision.load(Ordering::Acquire) == revision {
                            let settings = runtime.settings.lock().unwrap();
                            let _ = store(runtime.directory.join("settings.json"), &settings);
                        }
                    });
                }
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let app = window.app_handle().clone();
                if window.label() == "main" {
                    // Keep the panel webview alive: it owns the single chat/audio engine.
                    tauri::async_runtime::spawn(async move {
                        if set_character_visibility(&app, true).await.is_ok() {
                            if let Some(panel) = app.get_webview_window("main") {
                                let _ = panel.hide();
                            }
                        }
                    });
                } else if window.label() == "live-room" {
                    let _ = window.destroy();
                    *app.state::<Runtime>().live.lock().unwrap() = live::Live::default();
                } else if window.label() == "character" {
                    let _ = window.hide();
                    hide_bubble(&app);
                    let _ = app.emit("character-visibility", false);
                    let _ = reveal_panel(app);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            initialize,
            releases::check_releases,
            releases::install_update,
            releases::cancel_update,
            live::live_command,
            vision::capture_window,
            provider::vision_config,
            provider::save_vision,
            provider::provider_config,
            provider::save_provider,
            provider::provider_generate,
            system::desktop_context,
            system::desktop_presence,
            system::desktop_tool,
            save_settings,
            import_settings,
            character_window,
            character_chat,
            character_bubble,
            character_viewport,
            bubble_ready,
            bubble_height,
            show_panel,
            quit_app,
            cloud_request,
            cancel_request,
            connect_events
        ])
        .run(tauri::generate_context!())
        .expect("Unable to start Plana Alive");
}

fn next_event(buffer: &mut Vec<u8>) -> Option<String> {
    let boundary = buffer
        .windows(2)
        .position(|w| w == b"\n\n")
        .map(|n| (n, 2))
        .or_else(|| {
            buffer
                .windows(4)
                .position(|w| w == b"\r\n\r\n")
                .map(|n| (n, 4))
        })?;
    let data = String::from_utf8_lossy(&buffer[..boundary.0]).into_owned();
    buffer.drain(..boundary.0 + boundary.1);
    Some(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn settings_reject_invalid_values() {
        for patch in [
            json!({"width":12}),
            json!({"zoom":5}),
            json!({"chatVoice":"yes"}),
            json!({"apiKey":"secret"}),
        ] {
            assert!(validate(&patch, &defaults()).is_err());
        }
        assert_eq!(
            validate(&json!({"zoom":1.25}), &defaults()).unwrap()["zoom"],
            1.25
        );
    }
    #[test]
    fn request_routes_are_explicit() {
        assert!(!allowed("/api/inference/config", &Some(json!({}))));
        assert!(!allowed("/api/../manage/config", &None));
        assert!(!allowed("https://example.org/", &None));
        assert!(allowed("/api/chat", &Some(json!({"text":"hello"}))));
    }
    #[test]
    fn streamed_chinese_survives_chunk_boundaries() {
        let input = "event: state\ndata: {\"subtitle\":\"老师\"}\n\n".as_bytes();
        let mut buffer = Vec::new();
        let mut event = None;
        for byte in input {
            buffer.push(*byte);
            if let Some(value) = next_event(&mut buffer) {
                event = Some(value);
            }
        }
        assert!(event.unwrap().contains("老师"));
        assert!(buffer.is_empty());
        let mut windows = b"data: {}\r\n\r\n".to_vec();
        assert_eq!(next_event(&mut windows).unwrap(), "data: {}");
    }
}
