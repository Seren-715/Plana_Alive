use crate::*;
#[derive(Debug)]
pub enum ConsentFailure { Unavailable, Interrupted, Denied, Unsupported }
impl From<ConsentFailure> for String {
    fn from(value:ConsentFailure)->Self { match value {
        ConsentFailure::Unavailable=>"授权窗口不可用",
        ConsentFailure::Interrupted=>"授权中断",
        ConsentFailure::Denied=>"用户未授权本次操作，请勿重复申请或改用其他工具读取同一内容",
        ConsentFailure::Unsupported=>"当前平台无法进行本机授权",
    }.into() }
}
// Process memory only: settings and imports must never grant a future session.
#[derive(Default)]
pub struct SessionConsent { allowed: AtomicBool }
// Persisted permission is limited to the enabled environment inputs, never tools.
pub fn background_allowed(settings:&Value,vision:bool)->bool {
    settings["agentEnabled"]==true && settings["awarenessEnabled"]==true
        && settings["backgroundAwareness"]==true && (!vision || settings["visionEnabled"]==true)
}
impl SessionConsent {
    pub fn enabled(&self)->bool { self.allowed.load(Ordering::Acquire) }
    fn set(&self,enabled:bool) { self.allowed.store(enabled,Ordering::Release); }
}
#[tauri::command]
pub fn set_session_consent(app:tauri::AppHandle,window:WebviewWindow,state:State<Runtime>,enabled:bool)->Result<bool,String> {
    authorize(&window)?;
    state.session_consent.set(enabled);
    let _=app.emit("session-consent-changed",enabled);
    Ok(state.session_consent.enabled())
}
pub async fn confirm(window:&WebviewWindow,state:&Runtime,operation:&str,details:&str)->Result<(),ConsentFailure>{
    if state.session_consent.enabled() { return Ok(()); }
    let text_url={let p=state.provider.lock().unwrap();if p.channel=="cloud"{CLOUD.to_owned()}else{p.url.clone()}};
    let vision_url=state.vision.lock().unwrap().url.clone();
    let message=format!("普拉娜请求：{operation}\n\n{details}\n\n结果可能发送给您配置的文本服务：{}\n画面仅发送给您配置的视觉服务：{}\n\n请先遮住或关闭：密码、验证码、API Key、聊天记录、姓名与联系方式、文件名和财务信息。文字会尽力遮蔽常见密钥及联系方式，但不能保证识别所有隐私；截图无法自动可靠遮蔽。\n\n取消不会执行本次读取或操作。是否仅允许这一次？",if text_url.is_empty(){"旧版服务器通道"}else{&text_url},if vision_url.is_empty(){"未配置"}else{&vision_url});
    #[cfg(windows)]{
        let hwnd=window.hwnd().map_err(|_|ConsentFailure::Unavailable)?.0 as isize;
        let allowed=tauri::async_runtime::spawn_blocking(move||unsafe{
            use windows_sys::Win32::UI::WindowsAndMessaging::*;
            let text:Vec<u16>=message.encode_utf16().chain(Some(0)).collect();
            let title:Vec<u16>="本机隐私授权 · 仅本次".encode_utf16().chain(Some(0)).collect();
            MessageBoxW(hwnd as _,text.as_ptr(),title.as_ptr(),MB_OKCANCEL|MB_ICONWARNING|MB_DEFBUTTON2|MB_SETFOREGROUND)==IDOK
        }).await.map_err(|_|ConsentFailure::Interrupted)?;
        if !allowed{return Err(ConsentFailure::Denied)}
    }
    #[cfg(not(windows))]{let _=(window,message);return Err(ConsentFailure::Unsupported)}
    Ok(())
}

#[cfg(test)]
mod session_tests {
    use super::*;
    #[test]
    fn background_permission_is_scoped_and_revocable() {
        let mut settings=super::super::defaults();
        assert!(!background_allowed(&settings,false));
        for key in ["agentEnabled","awarenessEnabled","backgroundAwareness"] {settings[key]=json!(true);}
        assert!(background_allowed(&settings,false));assert!(!background_allowed(&settings,true));
        settings["visionEnabled"]=json!(true);assert!(background_allowed(&settings,true));
        settings["backgroundAwareness"]=json!(false);assert!(!background_allowed(&settings,false));
        assert!(!SessionConsent::default().enabled());
    }
    #[test]
    fn consent_is_revocable_and_a_new_process_session_starts_disabled() {
        let session=SessionConsent::default();assert!(!session.enabled());
        session.set(true);assert!(session.enabled());
        session.set(false);assert!(!session.enabled());
        session.set(true);assert!(!SessionConsent::default().enabled());
        assert!(super::super::defaults().get("sessionAutoApprove").is_none());
    }
}
