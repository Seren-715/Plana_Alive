use crate::*;
use std::collections::VecDeque;

// Per-window budget survives page reloads. A crash loop must not continually
// interrupt the conversation or reopen a broken window.
#[derive(Default)]
struct RecoveryBudget { attempts: VecDeque<u64> }
impl RecoveryBudget {
    fn allow(&mut self, now: u64) -> bool {
        while self.attempts.front().is_some_and(|at| now.saturating_sub(*at) >= 120_000) {
            self.attempts.pop_front();
        }
        if self.attempts.len() >= 3 { return false; }
        self.attempts.push_back(now);
        true
    }
}

pub fn attach(window: &WebviewWindow) {
    #[cfg(windows)] {
        use webview2_com::{ProcessFailedEventHandler, Microsoft::Web::WebView2::Win32::*};
        let app = window.app_handle().clone();
        let label = window.label().to_owned();
        let _ = window.with_webview(move |platform| unsafe {
            let Ok(core) = platform.controller().CoreWebView2() else { return };
            let mut budget = RecoveryBudget::default();
            let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND(0);
                args.ProcessFailedKind(&mut kind)?;
                if kind != COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED { return Ok(()) }
                let allowed = budget.allow(system::now());
                let runtime = app.state::<Runtime>();
                if label == "bubble" {
                    runtime.bubble_ready.store(false, Ordering::Release);
                }
                if matches!(label.as_str(), "bubble" | "character") { hide_bubble(&app); }
                if label == "main" {
                    for request in runtime.requests.lock().unwrap().values() { request.cancel(); }
                    let mut live = runtime.live.lock().unwrap();
                    let epoch = live.epoch.wrapping_add(1);
                    *live = live::Live { epoch, ..Default::default() };
                }
                diagnostics::webview_failure(&runtime.directory, &label, allowed);
                let surface = match label.as_str() { "bubble" => "字幕窗口", "character" => "角色窗口", _ => "主面板" };
                let message = if allowed {
                    format!("{surface}的显示进程意外退出，正在自动恢复。")
                } else {
                    format!("{surface}的显示进程反复退出，已暂停自动恢复，请重启普拉娜。")
                };
                let _ = app.emit("webview-recovery", json!({"message":message}));
                if allowed {
                    let app = app.clone(); let label = label.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(500)).await;
                        if let Some(window) = app.get_webview_window(&label) {
                            if window.reload().is_err() {
                                let _ = app.emit("webview-recovery",json!({"message":"显示窗口自动恢复失败，请重启普拉娜。"}));
                                let _ = reveal_panel(app.clone());
                            }
                        }
                    });
                } else { let _ = reveal_panel(app.clone()); }
                Ok(())
            }));
            let mut token = 0;
            let _ = core.add_ProcessFailed(&handler, &mut token);
        });
    }
    #[cfg(not(windows))] let _ = window;
}

#[cfg(test)] mod tests {
    use super::*;
    #[test] fn reloads_are_bounded_and_recover_after_the_window_expires() {
        let mut budget = RecoveryBudget::default();
        assert!(budget.allow(1000)); assert!(budget.allow(2000)); assert!(budget.allow(3000));
        assert!(!budget.allow(4000)); assert!(!budget.allow(120999));
        assert!(budget.allow(121000)); assert!(!budget.allow(121001));
        assert!(budget.allow(122000));
    }
}
