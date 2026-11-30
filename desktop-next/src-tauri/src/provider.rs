use crate::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Provider {
    pub channel: String,
    pub url: String,
    pub model: String,
    pub prompt_mode: String,
    pub encrypted_key: String,
}
impl Default for Provider {
    fn default() -> Self {
        Self {
            channel: "cloud".into(),
            url: String::new(),
            model: String::new(),
            prompt_mode: "system".into(),
            encrypted_key: String::new(),
        }
    }
}
pub fn load(directory: &std::path::Path) -> Provider {
    load_file(directory, "provider.json")
}
pub fn load_file(directory: &std::path::Path, file: &str) -> Provider {
    fs::read(directory.join(file))
        .ok()
        .and_then(|s| serde_json::from_slice(&s).ok())
        .unwrap_or_default()
}
pub fn visible(p: &Provider) -> Value {
    json!({"channel":p.channel,"url":p.url,"model":p.model,"promptMode":p.prompt_mode,"hasApiKey":!p.encrypted_key.is_empty(),"ready":p.channel=="custom"&&!p.url.is_empty()&&!p.model.is_empty()})
}
pub fn endpoint(value: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(value).map_err(|_| "API 地址无效")?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("API 地址须为不含账号或查询参数的 HTTP(S) 地址".into());
    }
    let base = url.path().trim_end_matches('/');
    let path = if base.ends_with("/chat/completions") {
        base.to_string()
    } else {
        format!(
            "{}/chat/completions",
            if base.is_empty() { "/v1" } else { base }
        )
    };
    url.set_path(&path);
    Ok(url)
}
#[cfg(windows)]
fn crypt(bytes: &[u8], decrypt: bool) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::{Foundation::LocalFree, Security::Cryptography::*};
    unsafe {
        let input = CRYPT_INTEGER_BLOB {
            cbData: bytes.len() as u32,
            pbData: bytes.as_ptr() as *mut u8,
        };
        let mut output: CRYPT_INTEGER_BLOB = std::mem::zeroed();
        let ok = if decrypt {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err("Windows 密钥加密不可用，请重新填写 Key".into());
        }
        let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        LocalFree(output.pbData as _);
        Ok(result)
    }
}
#[cfg(not(windows))]
fn crypt(_: &[u8], _: bool) -> Result<Vec<u8>, String> {
    Err("当前平台不支持凭证加密".into())
}
#[tauri::command]
pub fn provider_config(window: WebviewWindow, state: State<Runtime>) -> Result<Value, String> {
    authorize(&window)?;
    Ok(visible(&state.provider.lock().unwrap()))
}
#[tauri::command]
pub fn save_provider(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<Runtime>,
    patch: Value,
) -> Result<Value, String> {
    authorize(&window)?;
    save(&app, &state, patch, false)
}
#[tauri::command]
pub fn vision_config(window: WebviewWindow, state: State<Runtime>) -> Result<Value, String> {
    authorize(&window)?;
    Ok(visible(&state.vision.lock().unwrap()))
}
#[tauri::command]
pub fn save_vision(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<Runtime>,
    patch: Value,
) -> Result<Value, String> {
    authorize(&window)?;
    save(&app, &state, patch, true)
}
fn save(
    app: &tauri::AppHandle,
    state: &Runtime,
    patch: Value,
    vision: bool,
) -> Result<Value, String> {
    let mut guard = if vision {
        state.vision.lock().unwrap()
    } else {
        state.provider.lock().unwrap()
    };
    let mut next = guard.clone();
    for (key, value) in patch.as_object().ok_or("API 设置格式无效")? {
        let text = value
            .as_str()
            .filter(|s| s.len() <= 4000 && !s.chars().any(char::is_control))
            .ok_or("API 设置格式无效")?
            .trim();
        match key.as_str() {
            "channel" => next.channel = text.into(),
            "url" => next.url = text.into(),
            "model" => next.model = text.into(),
            "promptMode" => next.prompt_mode = text.into(),
            "apiKey" => {
                next.encrypted_key = if text.is_empty() {
                    String::new()
                } else {
                    STANDARD.encode(crypt(text.as_bytes(), false)?)
                }
            }
            _ => return Err("未知 API 设置".into()),
        };
    }
    if !matches!(next.channel.as_str(), "cloud" | "custom")
        || !matches!(next.prompt_mode.as_str(), "system" | "task")
    {
        return Err("API 通道或提示模式无效".into());
    }
    if !next.url.is_empty() {
        let url = endpoint(&next.url)?;
        if !guard.url.is_empty()
            && !guard.encrypted_key.is_empty()
            && endpoint(&guard.url)?.origin() != url.origin()
            && patch.get("apiKey").is_none()
        {
            return Err("更换服务商时请重新填写或清除 Key".into());
        }
    }
    if next.channel == "custom" && (next.url.is_empty() || next.model.is_empty()) {
        return Err("请填写 API 地址和模型".into());
    }
    store(
        state.directory.join(if vision {
            "vision-provider.json"
        } else {
            "provider.json"
        }),
        &serde_json::to_value(&next).unwrap(),
    )?;
    *guard = next;
    let value = visible(&guard);
    let _ = app.emit(
        if vision {
            "vision-provider-changed"
        } else {
            "provider-changed"
        },
        &value,
    );
    Ok(value)
}
// Provider HTTP uses a separate cookie-free client. Credentials never enter webviews or cloud requests.
#[tauri::command]
pub async fn provider_generate(
    window: WebviewWindow,
    state: State<'_, Runtime>,
    parameters: Value,
    id: String,
    vision: Option<bool>,
) -> Result<String, String> {
    authorize(&window)?;
    let is_vision = vision.unwrap_or(false);
    let p = if is_vision {
        state.vision.lock().unwrap().clone()
    } else {
        state.provider.lock().unwrap().clone()
    };
    if p.channel != "custom"
        || parameters["model"] != p.model
        || parameters.to_string().len() > if is_vision { 1800000 } else { 180000 }
        || id.len() > 100
        || id.is_empty()
    {
        return Err("自定义 API 请求无效".into());
    }
    let token = CancellationToken::new();
    {
        let mut requests = state.requests.lock().unwrap();
        if requests.len() >= 16 || requests.contains_key(&id) {
            return Err("请求过于频繁".into());
        }
        requests.insert(id.clone(), token.clone());
    }
    let result = async {
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(90))
            .build()
            .map_err(|_| "无法创建 API 连接")?;
        let mut request = client.post(endpoint(&p.url)?).json(&parameters);
        if !p.encrypted_key.is_empty() {
            let bytes = STANDARD
                .decode(&p.encrypted_key)
                .map_err(|_| "已保存的 Key 无效")?;
            let key = String::from_utf8(crypt(&bytes, true)?).map_err(|_| "Key 解密失败")?;
            request = request.bearer_auth(key);
        }
        let mut response = request
            .send()
            .await
            .map_err(|_| "自定义 API 连接失败或超时")?;
        if !response.status().is_success() {
            return Err(format!(
                "自定义 API 返回 HTTP {}，请检查地址、Key 和模型",
                response.status().as_u16()
            ));
        }
        let mut bytes = Vec::new();
        while let Some(part) = response.chunk().await.map_err(|_| "API 回复中断")? {
            if bytes.len() + part.len() > 256 * 1024 {
                return Err("API 回复过大".into());
            }
            bytes.extend_from_slice(&part);
        }
        let data: Value = serde_json::from_slice(&bytes).map_err(|_| "API 未返回有效 JSON")?;
        let content = data["choices"][0]["message"]["content"]
            .as_str()
            .filter(|s| !s.trim().is_empty() && s.len() <= 96000)
            .ok_or("API 未返回有效回复")?;
        Ok(content.to_string())
    };
    let answer = tokio::select! {_ = token.cancelled()=>Err("已取消".into()),r=result=>r};
    state.requests.lock().unwrap().remove(&id);
    answer
}
#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    fn credentials_round_trip_without_exposing_key() {
        let key = b"test-provider-credential";
        let encrypted = crypt(key, false).unwrap();
        assert_ne!(encrypted, key);
        assert_eq!(crypt(&encrypted, true).unwrap(), key);
        let config = Provider {
            channel: "custom".into(),
            url: "http://localhost:8000/v1".into(),
            model: "vision-test".into(),
            encrypted_key: STANDARD.encode(encrypted),
            ..Default::default()
        };
        let public = visible(&config);
        assert_eq!(public["hasApiKey"], true);
        assert!(public.get("encryptedKey").is_none());
        assert!(!public.to_string().contains("test-provider-credential"));
        assert!(crypt(b"invalid-encrypted-value", true).is_err());
    }
    #[test]
    fn endpoint_validation() {
        assert_eq!(
            endpoint("https://example.com").unwrap().path(),
            "/v1/chat/completions"
        );
        assert_eq!(
            endpoint("http://localhost:8000/v1/").unwrap().path(),
            "/v1/chat/completions"
        );
        assert!(endpoint("file:///a").is_err());
        assert!(endpoint("https://user:pass@example.com").is_err());
    }
}
