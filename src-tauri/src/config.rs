use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

pub const APP_IDENTIFIER: &str = "com.harimohan.shiro";
pub const DEFAULT_GEMINI_MODEL: &str = "gemini-3.1-flash-lite";

const ENV_TEMPLATE: &str = "\
# Required for Shiro AI Assistant
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.1-flash-lite
# Optional, for spoken reminders
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=
";

/// Public-safe status returned to the web view. NEVER contains any key value.
#[derive(Debug, Clone, Serialize)]
pub struct ApiKeyStatus {
    pub has_gemini_key: bool,
    pub has_elevenlabs_key: bool,
    pub gemini_model: String,
    pub status_line: String,
}

#[derive(Debug, Clone, Default)]
pub struct BackendSecrets {
    pub gemini_api_key: Option<String>,
    pub gemini_model: String,
    pub elevenlabs_api_key: Option<String>,
    pub elevenlabs_voice_id: Option<String>,
}

pub fn app_data_dir() -> Result<PathBuf, String> {
    let base = dirs::config_dir()
        .or_else(dirs::data_dir)
        .ok_or_else(|| "Could not locate Windows app data directory.".to_string())?;
    let dir = base.join(APP_IDENTIFIER);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data folder: {e}"))?;
    Ok(dir)
}

pub fn env_file_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join(".env"))
}

pub fn audio_cache_dir() -> Result<PathBuf, String> {
    let dir = app_data_dir()?.join("audio-cache");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create audio cache folder: {e}"))?;
    Ok(dir)
}

pub fn ensure_env_file_exists() -> Result<PathBuf, String> {
    let path = env_file_path()?;
    if !path.exists() {
        fs::write(&path, ENV_TEMPLATE)
            .map_err(|e| format!("Failed to create key file template: {e}"))?;
    }
    Ok(path)
}

fn parse_env_contents(contents: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for raw_line in contents.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            let key = k.trim().to_string();
            let mut val = v.trim().to_string();
            if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
                || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
            {
                val = val[1..val.len() - 1].to_string();
            }
            if !key.is_empty() && !val.is_empty() {
                map.insert(key, val);
            }
        }
    }
    map
}

pub fn load_secrets() -> BackendSecrets {
    let path = match env_file_path() {
        Ok(p) => p,
        Err(_) => {
            return BackendSecrets {
                gemini_model: DEFAULT_GEMINI_MODEL.to_string(),
                ..Default::default()
            }
        }
    };
    let map = fs::read_to_string(&path)
        .map(|s| parse_env_contents(&s))
        .unwrap_or_default();

    let gemini_api_key = map
        .get("GEMINI_API_KEY")
        .cloned()
        .filter(|s| !s.trim().is_empty());
    let gemini_model = map
        .get("GEMINI_MODEL")
        .cloned()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_GEMINI_MODEL.to_string());
    let elevenlabs_api_key = map
        .get("ELEVENLABS_API_KEY")
        .cloned()
        .filter(|s| !s.trim().is_empty());
    let elevenlabs_voice_id = map
        .get("ELEVENLABS_VOICE_ID")
        .cloned()
        .filter(|s| !s.trim().is_empty());

    BackendSecrets {
        gemini_api_key,
        gemini_model,
        elevenlabs_api_key,
        elevenlabs_voice_id,
    }
}

pub fn get_key_status() -> ApiKeyStatus {
    let secrets = load_secrets();
    let has_gemini = secrets.gemini_api_key.is_some();
    let has_elevenlabs =
        secrets.elevenlabs_api_key.is_some() && secrets.elevenlabs_voice_id.is_some();
    let status_line = if has_gemini {
        "Shiro Waiting for Your Orders".to_string()
    } else {
        "Place API key to have Shiro".to_string()
    };

    ApiKeyStatus {
        has_gemini_key: has_gemini,
        has_elevenlabs_key: has_elevenlabs,
        gemini_model: secrets.gemini_model,
        status_line,
    }
}

pub fn open_key_file_in_notepad() -> Result<String, String> {
    let path = ensure_env_file_exists()?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("notepad.exe")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed to open Notepad: {e}"))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = &path;
    }
    Ok(path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_env_ignoring_comments_and_blanks() {
        let sample = "\n# comment\nGEMINI_API_KEY=   \nGEMINI_MODEL=\"gemini-3.1-flash-lite\"\n";
        let map = parse_env_contents(sample);
        assert!(!map.contains_key("GEMINI_API_KEY"));
        assert_eq!(map.get("GEMINI_MODEL").unwrap(), "gemini-3.1-flash-lite");
    }
}
