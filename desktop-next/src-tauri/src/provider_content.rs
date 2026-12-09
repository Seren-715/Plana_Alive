#[derive(Debug, PartialEq)]
pub enum ContentError {
    Empty,
    Invalid,
}

pub fn validate(content: Option<&str>) -> Result<&str, ContentError> {
    let content = content.filter(|value| value.len() <= 96000).ok_or(ContentError::Invalid)?;
    if content.trim().is_empty() { return Err(ContentError::Empty); }
    Ok(content)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_and_whitespace_are_identified_for_bounded_retry() {
        for value in ["", "                             ", "\r\n\t", "\u{3000}"] {
            assert_eq!(validate(Some(value)), Err(ContentError::Empty));
        }
    }

    #[test]
    fn missing_or_oversized_content_is_not_an_empty_reply() {
        assert_eq!(validate(None), Err(ContentError::Invalid));
        assert_eq!(validate(Some(&"x".repeat(96001))), Err(ContentError::Invalid));
    }

    #[test]
    fn content_is_preserved_for_application_protocol_validation() {
        for value in ["{\"reply\":\"hello\"}", "not JSON", "  reply  "] {
            assert_eq!(validate(Some(value)), Ok(value));
        }
    }
}
