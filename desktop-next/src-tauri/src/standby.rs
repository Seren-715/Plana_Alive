use crate::*;

#[derive(Default)]
pub struct DockState {
    original: Option<tauri::PhysicalPosition<i32>>,
    suppress_until: Option<std::time::Instant>,
}
impl DockState {
    pub fn active(&self) -> bool {
        self.original.is_some()
    }
    pub fn suppress_move(&self) -> bool {
        self.active()
            || self
                .suppress_until
                .is_some_and(|until| std::time::Instant::now() < until)
    }
}

#[derive(serde::Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub size: f64,
    pub left: f64,
    pub top: f64,
    pub width: f64,
    pub height: f64,
}

// These anchors come from the supplied 1024px pose's opaque sleeve silhouette.
// Align the sleeves, not the transparent image's bottom padding, to the shelf.
fn layout(width: f64, height: f64) -> Layout {
    let size = 280f64
        .min((width - 40.).max(1.))
        .min((height - 40.).max(1.));
    let window = (size + 40.).min(width).min(height);
    Layout {
        size,
        left: window - 12. - size * (984. / 1024.),
        top: window - size * (936. / 1024.),
        width: window,
        height: window,
    }
}

#[tauri::command]
pub fn character_standby_layout(
    app: tauri::AppHandle,
    window: WebviewWindow,
    active: bool,
) -> Result<Option<Layout>, String> {
    if window.label() != "character" {
        return Err("仅允许角色窗口更新小憩位置".into());
    }
    let runtime = app.state::<Runtime>();
    if !active {
        let original = {
            let mut state = runtime.standby.lock().map_err(|_| "小憩位置状态异常")?;
            let original = state.original;
            if original.is_some() {
                state.suppress_until = Some(std::time::Instant::now() + Duration::from_secs(1));
            }
            original
        };
        if let Some(position) = original {
            let settings = runtime.settings.lock().unwrap().clone();
            window
                .set_size(tauri::LogicalSize::new(
                    settings["width"].as_f64().unwrap_or(420.),
                    settings["height"].as_f64().unwrap_or(640.),
                ))
                .map_err(|e| e.to_string())?;
            window.set_position(position).map_err(|e| e.to_string())?;
            // Keep the snapshot if a native restore fails, so a retry can recover.
            runtime
                .standby
                .lock()
                .map_err(|_| "小憩位置状态异常")?
                .original = None;
        }
        return Ok(None);
    }
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .or(window.primary_monitor().map_err(|e| e.to_string())?)
        .ok_or("无法获取小憩所在屏幕")?;
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let plan = layout(
        area.size.width as f64 / scale,
        area.size.height as f64 / scale,
    );
    let position = window.outer_position().map_err(|e| e.to_string())?;
    {
        let mut state = runtime.standby.lock().map_err(|_| "小憩位置状态异常")?;
        if state.original.is_none() {
            state.original = Some(position);
            runtime.position_revision.fetch_add(1, Ordering::AcqRel);
        }
    }
    let size = tauri::PhysicalSize::new(
        (plan.width * scale).round() as u32,
        (plan.height * scale).round() as u32,
    );
    let target = tauri::PhysicalPosition::new(
        area.position.x + area.size.width as i32 - size.width as i32,
        area.position.y + area.size.height as i32 - size.height as i32,
    );
    if window.inner_size().map_err(|e| e.to_string())? != size {
        window.set_size(size).map_err(|e| e.to_string())?;
    }
    if position != target {
        window.set_position(target).map_err(|e| e.to_string())?;
    }
    Ok(Some(plan))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sleeves_rest_exactly_on_work_area_bottom_with_right_margin() {
        for (width, height, scale) in [
            (1920., 1040., 1.),
            (2560., 1400., 1.5),
            (1920., 1000., 2.),
            (1280., 984., 1.),
        ] {
            let p = layout(width / scale, height / scale);
            assert_eq!(p.size, 280.);
            assert!((p.top + p.size * 936. / 1024. - p.height).abs() < 0.001);
            assert!((p.width - (p.left + p.size * 984. / 1024.) - 12.).abs() < 0.001);
            assert!(p.left >= 0. && p.top >= 0.);
        }
    }
    #[test]
    fn small_work_area_scales_pose_without_clipping_its_opaque_sleeves() {
        let p = layout(260., 340.);
        assert_eq!(p.size, 220.);
        assert!(p.width <= 260. && p.height <= 340.);
        assert!((p.top + p.size * 936. / 1024. - p.height).abs() < 0.001);
    }
}
