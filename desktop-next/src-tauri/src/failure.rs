use crate::*;
use serde::Serialize;
use std::sync::OnceLock;

pub fn catalog() -> &'static Value {
    static CATALOG: OnceLock<Value> = OnceLock::new();
    CATALOG.get_or_init(|| serde_json::from_str(include_str!("../../src/error-catalog.json")).expect("invalid error catalog"))
}
#[derive(Debug, Serialize)]
pub struct Failure {
    pub code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
}
impl Failure {
    pub fn new(code: &'static str) -> Self {
        debug_assert!(catalog().get(code).is_some(), "unregistered failure code");
        Self { code, status: None }
    }
    pub fn http(status:u16,speech:bool)->Self {
        let code=match (speech,status) {
            (true,401)=>"SPEECH_HTTP_AUTH_REJECTED", (false,401)=>"PROVIDER_HTTP_AUTH_REJECTED",
            (true,403)=>"SPEECH_HTTP_FORBIDDEN", (false,403)=>"PROVIDER_HTTP_FORBIDDEN",
            (true,404)=>"SPEECH_HTTP_NOT_FOUND", (false,404)=>"PROVIDER_HTTP_NOT_FOUND",
            (true,429)=>"SPEECH_HTTP_RATE_LIMITED", (false,429)=>"PROVIDER_HTTP_RATE_LIMITED",
            (true,500..=599)=>"SPEECH_HTTP_SERVER_ERROR", (false,500..=599)=>"PROVIDER_HTTP_SERVER_ERROR",
            (true,_)=>"SPEECH_HTTP_ERROR", (false,_)=>"PROVIDER_HTTP_ERROR",
        };
        Self {code,status:Some(status)}
    }
}

impl std::fmt::Display for Failure {
    fn fmt(&self, f:&mut std::fmt::Formatter<'_>)->std::fmt::Result {
        let description=&catalog()[self.code];
        write!(f,"[{}] {}。{}",self.code,description["message"].as_str().unwrap_or("操作失败"),description["hint"].as_str().unwrap_or(""))
    }
}
impl From<Failure> for String { fn from(value:Failure)->Self {value.to_string()} }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn http_failures_have_specific_codes_and_safe_serialization() {
        for (status,suffix) in [(401,"AUTH_REJECTED"),(403,"FORBIDDEN"),(404,"NOT_FOUND"),(429,"RATE_LIMITED"),(503,"SERVER_ERROR")] {
            for speech in [true,false] {
                let error=Failure::http(status,speech);
                assert_eq!(error.code,format!("{}_HTTP_{suffix}",if speech {"SPEECH"}else{"PROVIDER"}));
                assert!(catalog().get(error.code).is_some());assert_eq!(serde_json::to_value(error).unwrap()["status"],status);
            }
        }
        assert_eq!(Failure::http(400,true).code,"SPEECH_HTTP_ERROR");
    }
}
