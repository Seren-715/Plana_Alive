use crate::*;
use std::net::{IpAddr, SocketAddr};
pub fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a, b, c, _] = v.octets();
            !(a == 0
                || a == 10
                || a == 127
                || a >= 224
                || a == 169 && b == 254
                || a == 172 && (16..=31).contains(&b)
                || a == 192 && (b == 168 || b == 0 || b == 2)
                || a == 100 && (64..=127).contains(&b)
                || a == 198 && (b == 18 || b == 19 || b == 51 && c == 100)
                || a == 203 && b == 0 && c == 113)
        }
        IpAddr::V6(v) => {
            let s = v.segments();
            !v.is_loopback()
                && !v.is_unspecified()
                && s[0] & 0xe000 == 0x2000
                && s[0] != 0x2002
                && !(s[0] == 0x2001 && (s[1] < 0x200 || s[1] == 0xdb8))
        }
    }
}
pub fn public_url(value: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(value).map_err(|_| "网页地址无效")?;
    let host = url.host_str().ok_or("网页地址无效")?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some_and(|p| p != 80 && p != 443)
        || host == "localhost"
        || [".local", ".internal", ".lan", ".localhost"]
            .iter()
            .any(|s| host.ends_with(s))
    {
        return Err("仅支持公开 HTTP(S) 网页".into());
    }
    if let Ok(ip) = host.trim_matches(['[', ']']).parse() {
        if !public_ip(ip) {
            return Err("不读取本地或内网页面".into());
        }
    } else if !host.contains('.') {
        return Err("网页地址无效".into());
    }
    Ok(url)
}
fn entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
}
fn plain(s: &str) -> String {
    regex::Regex::new(r"\s+")
        .unwrap()
        .replace_all(
            &entities(
                &regex::Regex::new(r"(?s)<[^>]*>")
                    .unwrap()
                    .replace_all(s, " "),
            ),
            " ",
        )
        .trim()
        .to_owned()
}
pub async fn read(value: &str) -> Result<Value, String> {
    let mut url = public_url(value)?;
    for hop in 0..4 {
        let host = url
            .host_str()
            .ok_or("网页无效")?
            .trim_matches(['[', ']'])
            .to_owned();
        let addresses: Vec<SocketAddr> =
            tokio::net::lookup_host((host.as_str(), url.port_or_known_default().unwrap()))
                .await
                .map_err(|_| "网页域名无法解析")?
                .collect();
        if addresses.is_empty() || addresses.iter().any(|a| !public_ip(a.ip())) {
            return Err("网页指向内网或保留网络".into());
        }
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(12))
            .resolve_to_addrs(&host, &addresses)
            .no_proxy()
            .user_agent("PlanaAliveNext public page reader")
            .build()
            .map_err(|_| "网页连接失败")?;
        let mut response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|_| "网页读取失败或超时")?;
        if response.status().is_redirection() {
            if hop == 3 {
                return Err("网页跳转过多".into());
            }
            url = public_url(
                url.join(
                    response
                        .headers()
                        .get("location")
                        .and_then(|h| h.to_str().ok())
                        .ok_or("网页跳转无效")?,
                )
                .map_err(|_| "网页跳转无效")?
                .as_str(),
            )?;
            continue;
        }
        if !response.status().is_success() {
            return Err(format!("网页返回 HTTP {}", response.status().as_u16()));
        }
        let kind = response
            .headers()
            .get("content-type")
            .and_then(|h| h.to_str().ok())
            .unwrap_or("");
        if !kind.starts_with("text/") && !kind.contains("xml") {
            return Err("页面不是可读取的文本".into());
        }
        let mut bytes = Vec::new();
        while let Some(part) = response.chunk().await.map_err(|_| "网页读取中断")? {
            if bytes.len() + part.len() > 1024 * 1024 {
                return Err("网页超过读取上限".into());
            }
            bytes.extend_from_slice(&part);
        }
        let mut html = String::from_utf8_lossy(&bytes).into_owned();
        for tag in ["script", "style", "noscript", "template"] {
            html = regex::Regex::new(&format!(r"(?is)<{tag}\b[^>]*>.*?</{tag}\s*>"))
                .unwrap()
                .replace_all(&html, " ")
                .into_owned();
        }
        let title = regex::Regex::new(r"(?is)<title[^>]*>(.*?)</title>")
            .unwrap()
            .captures(&html)
            .map(|c| plain(&c[1]))
            .unwrap_or_default();
        let mut links = Vec::new();
        for cap in regex::Regex::new(r#"(?is)<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>(.*?)</a>"#)
            .unwrap()
            .captures_iter(&html)
        {
            if let Ok(link) = url.join(&entities(&cap[1])) {
                if public_url(link.as_str()).is_ok() {
                    let label = plain(&cap[2]);
                    if !label.is_empty() && link.as_str().len() < 512 {
                        links.push(
                            json!({"title":label.chars().take(80).collect::<String>(),"url":link}),
                        );
                    }
                }
            }
            if links.len() == 5 {
                break;
            }
        }
        let text = plain(&html);
        return Ok(
            json!({"url":url,"title":title.chars().take(160).collect::<String>(),"text":text.chars().take(6000).collect::<String>(),"truncated":text.chars().count()>6000,"links":links}),
        );
    }
    Err("网页读取失败".into())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_targets_rejected() {
        for u in [
            "http://127.0.0.1",
            "http://192.168.1.1",
            "http://[::1]",
            "http://10.0.0.1",
            "http://a.local",
            "file:///a",
            "https://user:pass@example.com",
        ] {
            assert!(public_url(u).is_err(), "{u}");
        }
        assert!(public_url("https://example.com/a").is_ok());
    }
}
