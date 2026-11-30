use crate::*;
#[cfg(windows)]
pub fn capture(handle: isize) -> Result<Value, String> {
    use windows_sys::Win32::{
        Foundation::RECT, Graphics::Gdi::*, Storage::Xps::PrintWindow, UI::WindowsAndMessaging::*,
    };
    unsafe {
        let hwnd = handle as windows_sys::Win32::Foundation::HWND;
        if hwnd.is_null()
            || IsWindow(hwnd) == 0
            || IsIconic(hwnd) != 0
            || IsHungAppWindow(hwnd) != 0
        {
            return Err("窗口当前不可读取".into());
        }
        let mut rect: RECT = std::mem::zeroed();
        if GetWindowRect(hwnd, &mut rect) == 0 {
            return Err("无法读取窗口范围".into());
        }
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width < 16
            || height < 16
            || width > 8192
            || height > 8192
            || width as i64 * height as i64 > 18000000
        {
            return Err("窗口尺寸不适合读取".into());
        }
        let source = GetWindowDC(hwnd);
        if source.is_null() {
            return Err("窗口画面不可用".into());
        }
        let target = CreateCompatibleDC(source);
        if target.is_null() {
            ReleaseDC(hwnd, source);
            return Err("无法准备窗口画面".into());
        }
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = width;
        info.bmiHeader.biHeight = -height;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB;
        let mut pixels = std::ptr::null_mut();
        let bitmap = CreateDIBSection(
            target,
            &info,
            DIB_RGB_COLORS,
            &mut pixels,
            std::ptr::null_mut(),
            0,
        );
        if bitmap.is_null() {
            DeleteDC(target);
            ReleaseDC(hwnd, source);
            return Err("无法准备画面缓存".into());
        }
        let previous = SelectObject(target, bitmap);
        let ok = PrintWindow(hwnd, target, 2);
        let mut bytes = if ok != 0 {
            std::slice::from_raw_parts(pixels as *const u8, (width * height * 4) as usize).to_vec()
        } else {
            Vec::new()
        };
        SelectObject(target, previous);
        DeleteObject(bitmap);
        DeleteDC(target);
        ReleaseDC(hwnd, source);
        if bytes.is_empty() {
            return Err("该窗口未提供可读取画面".into());
        }
        for pixel in bytes.chunks_exact_mut(4) {
            pixel.swap(0, 2);
            pixel[3] = 255;
        }
        let image =
            image::RgbaImage::from_raw(width as u32, height as u32, bytes).ok_or("画面格式无效")?;
        let image = image::DynamicImage::ImageRgba8(image)
            .resize(960, 720, image::imageops::FilterType::Triangle)
            .to_rgb8();
        let min = image.as_raw().iter().min().copied().unwrap_or(0);
        let max = image.as_raw().iter().max().copied().unwrap_or(0);
        if max.saturating_sub(min) < 8 {
            return Err("该窗口返回了空白画面".into());
        }
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 65)
            .encode_image(&image)
            .map_err(|_| "窗口画面编码失败")?;
        if jpeg.len() > 500000 {
            return Err("窗口画面超过读取上限".into());
        }
        Ok(
            json!({"image":format!("data:image/jpeg;base64,{}",STANDARD.encode(&jpeg)),"at":system::now(),"width":image.width(),"height":image.height(),"digest":ring::digest::digest(&ring::digest::SHA256,&jpeg).as_ref().iter().map(|b|format!("{b:02x}")).collect::<String>()}),
        )
    }
}
#[cfg(not(windows))]
pub fn capture(_: isize) -> Result<Value, String> {
    Err("当前仅支持 Windows".into())
}
#[tauri::command]
pub async fn capture_window(
    window: WebviewWindow,
    state: State<'_, Runtime>,
) -> Result<Value, String> {
    authorize(&window)?;
    {
        let s = state.settings.lock().unwrap();
        if !s["agentEnabled"].as_bool().unwrap_or(false)
            || !s["awarenessEnabled"].as_bool().unwrap_or(false)
            || !s["visionEnabled"].as_bool().unwrap_or(false)
        {
            return Err("窗口画面感知未开启".into());
        }
    }
    let sample = system::foreground();
    if let Some(sample) = sample {
        *state.observation.lock().unwrap() = Some(sample);
    } else if !system::own_foreground() {
        *state.observation.lock().unwrap() = None;
        return Err("当前窗口不适合读取".into());
    }
    let handle = state
        .observation
        .lock()
        .unwrap()
        .as_ref()
        .filter(|o| system::now().saturating_sub(o.value["at"].as_u64().unwrap_or(0)) < 300000)
        .map(|o| o.handle)
        .ok_or("没有可用的外部窗口")?;
    static BUSY: AtomicBool = AtomicBool::new(false);
    if BUSY.swap(true, Ordering::AcqRel) {
        return Err("上一张窗口画面仍在读取".into());
    }
    let observation = state
        .observation
        .lock()
        .unwrap()
        .as_ref()
        .map(|o| o.value.clone())
        .unwrap_or(Value::Null);
    let task = tauri::async_runtime::spawn_blocking(move || {
        struct Reset;
        impl Drop for Reset {
            fn drop(&mut self) {
                BUSY.store(false, Ordering::Release);
            }
        }
        let _reset = Reset;
        let mut frame = capture(handle)?;
        frame["window"] = observation;
        Ok::<_, String>(frame)
    });
    tokio::time::timeout(Duration::from_secs(6), task)
        .await
        .map_err(|_| "窗口画面读取超时")?
        .map_err(|_| "画面读取中断")?
}
