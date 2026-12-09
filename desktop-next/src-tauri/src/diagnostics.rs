use crate::*;
use std::io::Write;

const LIMIT: u64 = 512 * 1024;
static JOURNAL: Mutex<()> = Mutex::new(());

fn token(value: &Value) -> bool {
    value.as_str().is_some_and(|s| !s.is_empty() && s.len() <= 64 && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_'))
}
fn clean(entry: &Value) -> Result<Value, String> {
    if !matches!(entry["event"].as_str(), Some("error" | "engine" | "ready" | "startup" | "panic")) || !token(&entry["source"]) {
        return Err("诊断事件无效".into());
    }
    let mut result = json!({"time":chrono::Utc::now().to_rfc3339(),"event":entry["event"],"source":entry["source"]});
    if matches!(entry["surface"].as_str(), Some("panel" | "character" | "bubble")) { result["surface"] = entry["surface"].clone(); }
    if matches!(entry["category"].as_str(), Some("cancelled" | "timeout" | "network" | "format" | "audio" | "unknown")) { result["category"] = entry["category"].clone(); }
    if let Some(version)=entry["appVersion"].as_str().filter(|s| s.len()<=64 && s.bytes().all(|c|c.is_ascii_alphanumeric()||matches!(c,b'.'|b'-'))) { result["appVersion"]=json!(version); }
    if matches!(entry["service"].as_str(),Some("speech"|"text"|"vision")) { result["service"]=entry["service"].clone(); }
    if token(&entry["traceId"]) { result["traceId"] = entry["traceId"].clone(); }
    if matches!(entry["channel"].as_str(), Some("custom" | "cloud")) { result["channel"] = entry["channel"].clone(); }
    if matches!(entry["route"].as_str(), Some("/api/chat" | "/api/tts" | "/api/inference/config" | "/api/catalog" | "/api/state" | "/api/control" | "/api/action" | "/api/feedback")) { result["route"] = entry["route"].clone(); }
    if matches!(entry["captureMethod"].as_str(), Some("print_window_full" | "print_window_compatible")) { result["captureMethod"] = entry["captureMethod"].clone(); }
    for key in ["visualIncluded", "promptVerified"] {
        if entry[key].is_boolean() { result[key] = entry[key].clone(); }
    }
    if let Some(code) = entry["code"].as_str() {
        if let Some(description) = failure::catalog().get(code) {
            result["code"] = json!(code);
            for field in ["stage", "category", "message", "hint"] { result[field] = description[field].clone(); }
        }
    }
    for key in ["elapsedMs", "status", "line", "column", "responseChars", "summaryChars", "visualCount", "promptChars", "messageCount"] {
        if let Some(value) = entry[key].as_u64().filter(|v| *v <= 86_400_000) { result[key] = json!(value); }
    }
    Ok(result)
}
fn append(directory: &std::path::Path, entry: &Value) -> Result<(), String> {
    let mut entry = clean(entry)?;
    entry["appVersion"]=json!(env!("CARGO_PKG_VERSION"));
    let _guard = JOURNAL.lock().map_err(|_| "诊断日志正在恢复，请重启后重试")?;
    append_entry(directory, &entry)
}
fn append_entry(directory: &std::path::Path, entry: &Value) -> Result<(), String> {
    let path = directory.join("diagnostics.jsonl");
    if fs::metadata(&path).is_ok_and(|m| m.len() >= LIMIT) {
        let old = directory.join("diagnostics.previous.jsonl");
        if old.exists() { fs::remove_file(&old).map_err(|_| "无法轮换诊断日志")?; }
        fs::rename(&path, old).map_err(|_| "无法轮换诊断日志")?;
    }
    let mut file = fs::OpenOptions::new().create(true).append(true).open(path).map_err(|_| "无法写入诊断日志")?;
    writeln!(file, "{}", entry).map_err(|_| "无法写入诊断日志".into())
}
pub fn start(directory: &std::path::Path) {
    let _ = append(directory, &json!({"event":"startup","source":"native"}));
    let directory = directory.to_owned();
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        // Do not write panic payloads: they may contain request bodies or credentials.
        if let Ok(_guard) = JOURNAL.try_lock() {
            if let Ok(entry) = clean(&json!({"event":"panic","source":"native","line":info.location().map(|l| l.line())})) {
                let _ = append_entry(&directory, &entry);
            }
        }
        previous(info);
    }));
}
pub fn webview_failure(directory: &std::path::Path, label: &str, recovering: bool) {
    let surface = match label { "bubble" => "bubble", "character" => "character", _ => "panel" };
    let _ = append(directory, &json!({"event":"error","source":if recovering {"webview_recovering"} else {"webview_recovery_stopped"},"surface":surface,"category":"unknown"}));
}
pub fn live_event(directory: &std::path::Path, source: &str, count: u64) {
    let _ = append(directory, &json!({"event":"engine","source":source,"messageCount":count}));
}
#[tauri::command]
pub fn record_diagnostic(window: WebviewWindow, state: State<Runtime>, entry: Value) -> Result<(), String> {
    if !matches!(window.label(), "main" | "character" | "bubble") { return Err("来源窗口无效".into()); }
    append(&state.directory, &entry)
}
fn snapshot(directory: &std::path::Path) -> Result<Value, String> {
    let _guard = JOURNAL.lock().map_err(|_| "无法读取诊断日志")?;
    let mut events = Vec::new();
    for name in ["diagnostics.previous.jsonl", "diagnostics.jsonl"] {
        let path = directory.join(name);
        let bytes = match fs::read(&path) {
            Ok(value) => value,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return Err("无法读取诊断日志".into()),
        };
        for line in String::from_utf8_lossy(&bytes).lines() {
            if let Ok(value) = serde_json::from_str::<Value>(line) {
                // Re-apply the allowlist so no unexpected fields enter the export.
                if let Ok(mut entry) = clean(&value) {
                    if let Some(time) = value["time"].as_str().filter(|s| chrono::DateTime::parse_from_rfc3339(s).is_ok()) { entry["time"] = json!(time); }
                    events.push(entry);
                }
            }
        }
    }
    Ok(json!({"formatVersion":2,"appVersion":env!("CARGO_PKG_VERSION"),"exportedAt":chrono::Utc::now().to_rfc3339(),"os":std::env::consts::OS,"arch":std::env::consts::ARCH,"events":events}))
}
fn recent(directory: &std::path::Path) -> Result<Value,String> {
    let mut report=snapshot(directory)?;
    let events=report["events"].as_array_mut().ok_or("诊断格式无效")?;
    if events.len()>120 {events.drain(..events.len()-120);}
    while serde_json::to_vec(&report).map_err(|_|"诊断编码失败")?.len()>60*1024 {
        let events=report["events"].as_array_mut().unwrap();if events.is_empty(){break;}events.remove(0);
    }
    Ok(report)
}
#[tauri::command]
pub async fn recent_diagnostics(window: WebviewWindow,state: State<'_,Runtime>) -> Result<Value,String> {
    authorize(&window)?;let directory=state.directory.clone();
    tauri::async_runtime::spawn_blocking(move ||recent(&directory)).await.map_err(|_|"诊断读取中断")?
}
#[tauri::command]
pub async fn export_diagnostics(window: WebviewWindow, app: tauri::AppHandle, state: State<'_, Runtime>, evidence: Option<Value>) -> Result<String, String> {
    authorize(&window)?;
    let directory = state.directory.clone();
    let downloads = app.path().download_dir().map_err(|_| "无法找到下载文件夹")?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut report = snapshot(&directory)?;
        attach_evidence(&mut report,evidence)?;
        fs::create_dir_all(&downloads).map_err(|_| "无法访问下载文件夹")?;
        let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S-%f");
        let target = downloads.join(format!("plana-diagnostics-{stamp}.json"));
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&target).map_err(|_| "无法创建导出文件，请检查下载文件夹权限")?;
        let result = serde_json::to_vec_pretty(&report).map_err(|_| "诊断日志编码失败".to_owned()).and_then(|bytes| file.write_all(&bytes).map_err(|_| "诊断日志导出失败".to_owned()));
        if let Err(error) = result { drop(file); let _ = fs::remove_file(&target); return Err(error); }
        Ok(target.to_string_lossy().into_owned())
    }).await.map_err(|_| "诊断日志导出任务中断")?
}
fn attach_evidence(report:&mut Value,evidence:Option<Value>)->Result<(),String>{
    let Some(value)=evidence.filter(|v|!v.is_null()) else{return Ok(())};
    if serde_json::to_vec(&value).map_err(|_|"附件编码失败")?.len()>480000
        || value["formatVersion"]!=1 || !value["consent"]["conversation"].is_boolean() || !value["consent"]["requests"].is_boolean()
        || (value["consent"]["conversation"]!=true && value["consent"]["requests"]!=true)
        || !value["conversation"].as_array().is_some_and(|r|r.len()<=60&&(value["consent"]["conversation"]==true||r.is_empty()))
        || !value["requests"].as_array().is_some_and(|r|r.len()<=60&&(value["consent"]["requests"]==true||r.is_empty())) {
        return Err("详细排错附件缺少有效授权或超过大小限制".into());
    }
    report["evidence"]=value;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detailed_export_requires_explicit_consent_and_preserves_response_structure(){
        let mut report=json!({"formatVersion":2,"events":[]});
        attach_evidence(&mut report,None).unwrap();assert!(report.get("evidence").is_none());
        let mut evidence=json!({"formatVersion":1,"consent":{"conversation":false,"requests":false},"conversation":[],"requests":[]});
        assert!(attach_evidence(&mut report,Some(evidence.clone())).is_err());
        evidence["consent"]["requests"]=json!(true);
        evidence["requests"]=json!([{"stage":"model_response","data":{"choices":[{"message":{"content":null},"finish_reason":"content_filter"}]}}]);
        attach_evidence(&mut report,Some(evidence.clone())).unwrap();assert!(report["evidence"]["requests"][0]["data"]["choices"][0]["message"]["content"].is_null());
        evidence["consent"]["requests"]=json!(false);assert!(attach_evidence(&mut report,Some(evidence)).is_err());
    }
    #[test]
    fn pipeline_metadata_survives_without_content_or_arbitrary_routes() {
        let value=clean(&json!({"event":"engine","source":"text_request","traceId":"abc123","channel":"custom","service":"text","route":"/api/chat","visualIncluded":true,"promptVerified":true,"visualCount":1,"promptChars":4000,"summaryChars":80,"captureMethod":"print_window_compatible","summary":"secret","messages":["secret"],"image":"secret"})).unwrap();
        for key in ["traceId","channel","route","visualIncluded","promptVerified","visualCount","promptChars","summaryChars","captureMethod"] { assert!(value.get(key).is_some()); }
        assert!(!value.to_string().contains("secret"));
        assert_eq!(clean(&value).unwrap()["traceId"],"abc123");
        let untrusted=clean(&json!({"event":"engine","source":"text_request","traceId":"private/path","route":"https://private/key","channel":"secret","captureMethod":"secret","promptChars":-1,"visualIncluded":"secret"})).unwrap();
        for key in ["traceId","route","channel","captureMethod","promptChars","visualIncluded"] { assert!(untrusted.get(key).is_none()); }
    }
    #[test]
    fn sensitive_fields_are_discarded() {
        let value = clean(&json!({"event":"error","source":"provider_generate","category":"network","status":503,"message":"secret conversation","apiKey":"secret","body":{"text":"private"},"line":-1})).unwrap();
        assert_eq!(value["status"], 503);
        for key in ["message", "apiKey", "body", "line"] { assert!(value.get(key).is_none()); }
        assert!(clean(&json!({"event":"error","source":"https://private.example/key"})).is_err());
    }
    #[test]
    fn known_codes_produce_safe_readable_reasons_and_preserve_them_after_reload() {
        let input=json!({"event":"error","source":"speech_generate","code":"SPEECH_MODEL_MISSING","stage":"private-stage","message":"secret","hint":"private hint","category":"network","service":"speech"});
        let value=clean(&input).unwrap();
        assert_eq!(value["code"],"SPEECH_MODEL_MISSING");assert_eq!(value["stage"],"speech_config");assert_eq!(value["category"],"configuration");
        assert_eq!(value["message"],"未填写语音模型");assert!(!value.to_string().contains("private"));assert!(!value.to_string().contains("secret"));
        assert_eq!(clean(&value).unwrap()["hint"],value["hint"]);
        let unknown=clean(&json!({"event":"error","source":"engine","code":"SECRET","message":"secret","stage":"private","hint":"secret"})).unwrap();
        for key in ["code","message","stage","hint"] {assert!(unknown.get(key).is_none());}
    }
    #[test]
    fn journal_survives_reload_and_rotates() {
        let directory = std::env::temp_dir().join(format!("plana-diagnostics-test-{}-{}", std::process::id(), chrono::Utc::now().timestamp_nanos_opt().unwrap()));
        fs::create_dir_all(&directory).unwrap();
        append(&directory, &json!({"event":"startup","source":"native"})).unwrap();
        let original = snapshot(&directory).unwrap();
        assert_eq!(original["events"].as_array().unwrap().len(), 1);
        let original_time = original["events"][0]["time"].clone();
        fs::OpenOptions::new().write(true).open(directory.join("diagnostics.jsonl")).unwrap().set_len(LIMIT).unwrap();
        append(&directory, &json!({"event":"error","source":"engine","category":"timeout"})).unwrap();
        let report = snapshot(&directory).unwrap();
        assert_eq!(report["events"].as_array().unwrap().len(), 2);
        assert_eq!(report["events"][0]["time"], original_time);
        assert_eq!(report["events"][1]["category"], "timeout");
        fs::remove_dir_all(directory).unwrap();
    }
}

#[tauri::command]
pub async fn export_workflow(window:WebviewWindow,app:tauri::AppHandle,state:State<'_,Runtime>,entries:Value)->Result<String,String>{
    authorize(&window)?;
    if !state.settings.lock().unwrap()["developerMode"].as_bool().unwrap_or(false){return Err("请先开启开发者模式".into())}
    if !entries.as_array().is_some_and(|items|items.len()<=300){return Err("工作链格式无效".into())}
    let bytes=serde_json::to_vec_pretty(&json!({"formatVersion":1,"appVersion":env!("CARGO_PKG_VERSION"),"exportedAt":chrono::Utc::now().to_rfc3339(),"entries":entries})).map_err(|_|"工作链编码失败")?;
    if bytes.len()>24*1024*1024{return Err("工作链导出过大".into())}
    let downloads=app.path().download_dir().map_err(|_|"无法找到下载文件夹")?;
    tauri::async_runtime::spawn_blocking(move ||{
        fs::create_dir_all(&downloads).map_err(|_|"无法访问下载文件夹")?;
        let target=downloads.join(format!("plana-workflow-{}.json",chrono::Local::now().format("%Y%m%d-%H%M%S-%f")));
        let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&target).map_err(|_|"无法创建工作链文件")?;
        if file.write_all(&bytes).is_err(){drop(file);let _=fs::remove_file(&target);return Err("工作链写入失败".into())}
        Ok(target.to_string_lossy().into_owned())
    }).await.map_err(|_|"工作链导出中断")?
}
