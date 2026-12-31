use crate::config::{app_data_dir, audio_cache_dir, load_secrets};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

pub const PHRASES: &[(&str, &str)] = &[
    ("welcome_morning", "Good morning, {name}! Welcome back."),
    ("welcome_afternoon", "Good afternoon, {name}! Hope your day is going well."),
    ("welcome_evening", "Good evening, {name}! Time to wind down."),
    ("welcome_night", "Good night, {name}! Rest well."),
    ("open_chatgpt", "Okay {name}, opening ChatGPT."),
    ("open_claude", "Okay {name}, opening Claude."),
    ("open_antigravity", "Okay {name}, opening Antigravity."),
    ("time_to_read", "Time to read!"),
    ("coffee_chapter", "Coffee and one chapter?"),
    ("due_tomorrow", "You have something due tomorrow."),
    ("added", "Got it, added."),
    ("birthday", "Happy birthday! Hope you have an amazing day."),
];

fn render_phrase_text(template: &str, user_name: &str) -> String {
    let clean = user_name.trim();
    if clean.is_empty() {
        template.replace(", {name}", "").replace(" {name}", "")
    } else {
        template.replace("{name}", clean)
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct VoicePhraseInfo {
    pub id: String,
    pub text: String,
    pub cached: bool,
}

fn phrase_path(id: &str) -> Result<PathBuf, String> {
    Ok(audio_cache_dir()?.join(format!("{id}.mp3")))
}

pub fn log_diag(tag: &str, msg: &str) {
    let ts = chrono::Utc::now().format("%Y-%m-%d %H:%M:%S UTC");
    let line = format!("[{ts}] [{tag}] {msg}\n");
    eprint!("{line}");
    if let Ok(dir) = app_data_dir() {
        let log_path = dir.join("debug.log");
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_path) {
            let _ = f.write_all(line.as_bytes());
        }
    }
}

pub fn debug_log_path() -> Result<String, String> {
    let path = app_data_dir()?.join("debug.log");
    if !path.exists() {
        let _ = fs::write(&path, "Shiro diagnostic log (no API keys or private notes are recorded here)\n");
    }
    Ok(path.to_string_lossy().to_string())
}

pub fn list_cached_phrases() -> Result<Vec<VoicePhraseInfo>, String> {
    let mut list = Vec::new();
    for (id, text) in PHRASES {
        let cached = phrase_path(id).map(|p| p.exists()).unwrap_or(false);
        list.push(VoicePhraseInfo {
            id: (*id).to_string(),
            text: (*text).to_string(),
            cached,
        });
    }
    Ok(list)
}

pub fn get_phrase_audio_base64(id: &str) -> Result<Option<String>, String> {
    if !PHRASES.iter().any(|(pid, _)| *pid == id) {
        return Err("Unknown voice phrase.".to_string());
    }
    let path = phrase_path(id)?;
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(&path).map_err(|e| format!("Failed reading cached audio: {e}"))?;
    Ok(Some(B64.encode(bytes)))
}

fn format_elevenlabs_error(status: reqwest::StatusCode, body: &str) -> String {
    let parsed_detail = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| {
            let detail = v.get("detail")?;
            let msg = detail.get("message").and_then(|m| m.as_str());
            let code = detail.get("status").and_then(|c| c.as_str());
            match (code, msg) {
                (Some(c), Some(m)) => Some(format!("{c}: {m}")),
                (None, Some(m)) => Some(m.to_string()),
                _ => detail.as_str().map(|s| s.to_string()),
            }
        })
        .unwrap_or_else(|| body.chars().take(180).collect());

    match status.as_u16() {
        401 => format!("ElevenLabs rejected the API key (HTTP 401): {parsed_detail}"),
        402 => format!("This voice requires a paid ElevenLabs plan via API (HTTP 402): {parsed_detail}"),
        403 => format!("Permission denied by ElevenLabs (HTTP 403): {parsed_detail}"),
        404 => format!("Voice ID not found on ElevenLabs (HTTP 404): {parsed_detail}"),
        429 => format!("ElevenLabs rate limit hit (HTTP 429): {parsed_detail}"),
        _ => format!("ElevenLabs error (HTTP {}): {parsed_detail}", status.as_u16()),
    }
}

pub async fn ensure_phrases_cached(user_name: &str) -> Result<usize, String> {
    let secrets = load_secrets();
    let (Some(api_key), Some(voice_id)) = (secrets.elevenlabs_api_key, secrets.elevenlabs_voice_id)
    else {
        return Err("Please add both your ElevenLabs key and Voice ID in the key file first.".to_string());
    };

    log_diag("VOICE", &format!("Downloading voice clips for voice_id={voice_id}"));
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(25))
        .build()
        .map_err(|e| format!("Network setup error: {e}"))?;

    let mut generated = 0usize;
    for (id, template) in PHRASES {
        let path = phrase_path(id)?;
        if path.exists() {
            continue;
        }
        let text = render_phrase_text(template, user_name);
        let url = format!("https://api.elevenlabs.io/v1/text-to-speech/{voice_id}");
        let body = serde_json::json!({
            "text": text,
            "model_id": "eleven_multilingual_v2",
            "voice_settings": { "stability": 0.55, "similarity_boost": 0.75 }
        });
        let resp = client
            .post(&url)
            .header("xi-api-key", &api_key)
            .header("Accept", "audio/mpeg")
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Could not reach ElevenLabs: {e}"))?;
        let status = resp.status();
        if !status.is_success() {
            let err_body = resp.text().await.unwrap_or_default();
            let friendly = format_elevenlabs_error(status, &err_body);
            log_diag("VOICE", &friendly);
            return Err(friendly);
        }
        let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
        fs::write(&path, &bytes).map_err(|e| e.to_string())?;
        generated += 1;
    }
    Ok(generated)
}
