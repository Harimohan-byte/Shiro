mod backup;
mod books;
mod codeforces;
mod config;
mod cycle;
mod db;
mod dsa;
mod exercise;
mod github;
mod hari;
mod journal;
mod review;
mod sleep;
mod study;
mod tasks;
mod timetable;
mod voice;

use crate::books::{
    choose_book, complete_book, fetch_open_library_candidates, get_genres, get_reading_state,
    log_read_today, save_suggestions, set_genres, skip_book, ReadingState,
};
use crate::codeforces::{
    fetch_codeforces_stats, load_cached_cf, parse_cf_handle, save_cached_cf, CodeforcesStats,
};
use crate::config::{get_key_status, open_key_file_in_notepad, ApiKeyStatus};
use crate::cycle::{get_cycle_state_at, log_period_start, update_cycle_settings, CycleState};
use crate::db::{get_setting, init_db, set_setting, DbState};
use crate::dsa::{
    fetch_leetcode_stats, load_cached_dsa, parse_leetcode_username, save_cached_dsa, DsaStats,
};
use crate::exercise::{get_exercise_state_at, toggle_exercise_today, ExerciseState};
use crate::github::{
    fetch_github_stats, load_cached_stats, parse_github_username, save_cached_stats, GitHubStats,
};
use crate::hari::{
    get_daily_ai_count, increment_daily_ai_counter, parse_command_with_gemini, HariResponse,
};
use crate::journal::{
    delete_entry, get_status as get_journal_status_inner, list_entries, lock as lock_journal_inner,
    save_entry, setup_password, unlock as unlock_journal_inner, JournalEntryDecrypted,
    JournalSession, JournalStatus,
};
use crate::review::{
    compute_weekly_stats, generate_review_with_gemini, has_review_for_current_week, list_reviews,
    save_review, WeeklyReviewRecord,
};
use crate::sleep::{get_recent_sleep_logs, upsert_sleep_log, SleepLogEntry};
use crate::study::{
    check_mineru_status, create_book as study_create_book_inner,
    delete_book as study_delete_book_inner, ingest_markdown as study_ingest_md_inner,
    list_book_chunks as study_list_chunks_inner, list_books as study_list_books_inner,
    search_top_chunks as study_search_inner, MineruStatus, StudyBook, StudyChunk,
};
use crate::tasks::{
    create_task, delete_task, find_due_reminders, list_tasks_with_date, mark_task_reminded,
    now_ist_date, restore_task, update_task, CreateTaskInput, TaskRecord, UpdateTaskInput,
};
use crate::timetable::{
    get_state_at as timetable_get_state_at, import_json as timetable_import_json_inner,
    save_semester_grade as timetable_save_grade_inner,
    update_profile as timetable_update_profile_inner,
    update_slot as timetable_update_slot_inner, TimetableState,
};
use crate::voice::{debug_log_path, ensure_phrases_cached, get_phrase_audio_base64, list_cached_phrases, VoicePhraseInfo};

use chrono::Utc;
use chrono_tz::Asia::Kolkata;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt as AutostartExt;
use tauri_plugin_notification::NotificationExt;

fn fit_window_to_work_area(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.current_monitor().or_else(|_| window.primary_monitor()) {
        let work_area = monitor.work_area();
        let _ = window.set_position(PhysicalPosition::new(
            work_area.position.x,
            work_area.position.y,
        ));
        let _ = window.set_size(PhysicalSize::new(
            work_area.size.width,
            work_area.size.height,
        ));
    }
    let _ = window.set_always_on_bottom(true);
    let _ = window.set_skip_taskbar(true);
}

#[tauri::command]
fn get_api_key_status() -> ApiKeyStatus {
    get_key_status()
}

#[tauri::command]
fn open_key_file() -> Result<String, String> {
    open_key_file_in_notepad()
}

#[tauri::command]
fn list_tasks(db: State<'_, DbState>) -> Result<Vec<TaskRecord>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    list_tasks_with_date(&conn, now_ist_date())
}

#[tauri::command]
fn add_task(db: State<'_, DbState>, input: CreateTaskInput) -> Result<TaskRecord, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    create_task(&conn, input)
}

#[tauri::command]
fn edit_task(db: State<'_, DbState>, input: UpdateTaskInput) -> Result<TaskRecord, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    update_task(&conn, input)
}

#[tauri::command]
fn remove_task(db: State<'_, DbState>, id: String) -> Result<Option<TaskRecord>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    delete_task(&conn, &id)
}

#[tauri::command]
fn undo_remove_task(db: State<'_, DbState>, task: TaskRecord) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    restore_task(&conn, task)
}

#[tauri::command]
async fn hari_parse_text(db: State<'_, DbState>, text: String) -> Result<HariResponse, String> {
    let res = parse_command_with_gemini(Some(text), None, None).await;
    if res.error_kind.is_none() {
        if let Ok(conn) = db.0.lock() {
            let _ = increment_daily_ai_counter(&conn);
        }
    }
    Ok(res)
}

#[tauri::command]
async fn hari_parse_audio(
    db: State<'_, DbState>,
    audio_base64: String,
    mime_type: Option<String>,
) -> Result<HariResponse, String> {
    let res = parse_command_with_gemini(None, Some(audio_base64), mime_type).await;
    if res.error_kind.is_none() {
        if let Ok(conn) = db.0.lock() {
            let _ = increment_daily_ai_counter(&conn);
        }
    }
    // `audio_base64` is dropped here and never persisted to disk
    Ok(res)
}

#[tauri::command]
fn get_ai_calls_today(db: State<'_, DbState>) -> Result<i64, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    Ok(get_daily_ai_count(&conn))
}

#[tauri::command]
fn save_sleep(
    db: State<'_, DbState>,
    wake_date: Option<String>,
    minutes: i32,
) -> Result<SleepLogEntry, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    upsert_sleep_log(&conn, wake_date, minutes)
}

#[tauri::command]
fn list_sleep(db: State<'_, DbState>) -> Result<Vec<SleepLogEntry>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    get_recent_sleep_logs(&conn)
}

#[tauri::command]
fn get_journal_status(
    db: State<'_, DbState>,
    session: State<'_, JournalSession>,
) -> Result<JournalStatus, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    get_journal_status_inner(&conn, &session)
}

#[tauri::command]
fn setup_journal_password(
    db: State<'_, DbState>,
    session: State<'_, JournalSession>,
    password: String,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    setup_password(&conn, &session, &password)
}

#[tauri::command]
fn unlock_journal(
    db: State<'_, DbState>,
    session: State<'_, JournalSession>,
    password: String,
) -> Result<bool, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    unlock_journal_inner(&conn, &session, &password)
}

#[tauri::command]
fn lock_journal(session: State<'_, JournalSession>) {
    lock_journal_inner(&session);
}

#[tauri::command]
fn list_journal_entries(
    db: State<'_, DbState>,
    session: State<'_, JournalSession>,
) -> Result<Vec<JournalEntryDecrypted>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    list_entries(&conn, &session)
}

#[tauri::command]
fn save_journal_entry(
    db: State<'_, DbState>,
    session: State<'_, JournalSession>,
    id: Option<String>,
    entry_date: Option<String>,
    text: String,
) -> Result<JournalEntryDecrypted, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    save_entry(&conn, &session, id, entry_date, &text)
}

#[tauri::command]
fn delete_journal_entry(
    db: State<'_, DbState>,
    session: State<'_, JournalSession>,
    id: String,
) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    delete_entry(&conn, &session, &id)
}

#[tauri::command]
fn reading_get_state(db: State<'_, DbState>) -> Result<ReadingState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    get_reading_state(&conn)
}

#[tauri::command]
fn reading_set_genres(db: State<'_, DbState>, genres: Vec<String>) -> Result<Vec<String>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    set_genres(&conn, genres)
}

#[tauri::command]
async fn reading_refresh_suggestions(db: State<'_, DbState>) -> Result<ReadingState, String> {
    let genres = {
        let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
        get_genres(&conn)
    };
    let candidates = fetch_open_library_candidates(&genres).await.unwrap_or_default();
    let offline_fallback = candidates.is_empty();
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    if !candidates.is_empty() {
        let _ = save_suggestions(&conn, candidates);
    }
    let mut state = get_reading_state(&conn)?;
    state.offline_fallback = offline_fallback;
    Ok(state)
}

#[tauri::command]
fn reading_choose_book(db: State<'_, DbState>, ol_key: String) -> Result<ReadingState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    choose_book(&conn, &ol_key)?;
    get_reading_state(&conn)
}

#[tauri::command]
fn reading_skip_book(db: State<'_, DbState>, ol_key: String) -> Result<ReadingState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    skip_book(&conn, &ol_key)?;
    get_reading_state(&conn)
}

#[tauri::command]
fn reading_log_today(
    db: State<'_, DbState>,
    ol_key: String,
    current_page: Option<i32>,
    total_pages: Option<i32>,
) -> Result<ReadingState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    log_read_today(&conn, &ol_key, current_page, total_pages)?;
    get_reading_state(&conn)
}

#[tauri::command]
async fn reading_complete_book(
    db: State<'_, DbState>,
    ol_key: String,
) -> Result<ReadingState, String> {
    let genres = {
        let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
        complete_book(&conn, &ol_key)?;
        get_genres(&conn)
    };
    let candidates = fetch_open_library_candidates(&genres).await.unwrap_or_default();
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    if !candidates.is_empty() {
        let _ = save_suggestions(&conn, candidates);
    }
    get_reading_state(&conn)
}

#[tauri::command]
fn voice_list_phrases() -> Result<Vec<VoicePhraseInfo>, String> {
    list_cached_phrases()
}

#[tauri::command]
async fn voice_sync_phrases(db: State<'_, DbState>) -> Result<usize, String> {
    let user_name = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        get_setting(&conn, "user_name").unwrap_or_default()
    };
    ensure_phrases_cached(&user_name).await
}

#[tauri::command]
fn voice_get_phrase_audio(id: String) -> Result<Option<String>, String> {
    get_phrase_audio_base64(&id)
}

#[tauri::command]
fn open_debug_log() -> Result<String, String> {
    let path = debug_log_path()?;
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("notepad.exe").arg(&path).spawn();
    }
    Ok(path)
}

#[tauri::command]
fn review_list(db: State<'_, DbState>) -> Result<Vec<WeeklyReviewRecord>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    list_reviews(&conn)
}

#[tauri::command]
async fn review_generate_now(
    db: State<'_, DbState>,
    force: Option<bool>,
) -> Result<WeeklyReviewRecord, String> {
    let stats = {
        let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
        if !force.unwrap_or(false) && has_review_for_current_week(&conn) {
            if let Some(existing) = list_reviews(&conn)?.into_iter().next() {
                return Ok(existing);
            }
        }
        compute_weekly_stats(&conn, now_ist_date())?
    };
    let generated = generate_review_with_gemini(&stats).await;
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    save_review(&conn, &stats, generated.as_ref())
}

#[tauri::command]
fn settings_get_all(db: State<'_, DbState>) -> Result<HashMap<String, String>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    let keys = [
        "user_name",
        "dob",
        "birthday",
        "reminder_day_before",
        "reminder_same_day",
        "reminder_reading",
        "favourite_genres",
        "voice_muted",
        "welcome_completed",
        "user_gender",
        "cycle_length_days",
        "period_length_days",
        "github_username",
        "leetcode_username",
    ];
    let mut map = HashMap::new();
    for k in keys {
        if let Some(v) = get_setting(&conn, k) {
            map.insert(k.to_string(), v);
        }
    }
    Ok(map)
}

#[tauri::command]
fn settings_set(db: State<'_, DbState>, key: String, value: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    set_setting(&conn, &key, &value)
}

#[tauri::command]
fn backup_export(db: State<'_, DbState>) -> Result<String, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    backup::export_backup_json(&conn)
}

#[tauri::command]
fn backup_import(db: State<'_, DbState>, json: String) -> Result<usize, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    backup::import_backup_json(&conn, &json)
}

#[tauri::command]
fn autostart_is_enabled(app: tauri::AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn autostart_set_enabled(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    if enabled {
        app.autolaunch()
            .enable()
            .map_err(|e| format!("Failed enabling autostart: {e}"))?;
    } else {
        app.autolaunch()
            .disable()
            .map_err(|e| format!("Failed disabling autostart: {e}"))?;
    }
    Ok(app.autolaunch().is_enabled().unwrap_or(enabled))
}

#[tauri::command]
fn exercise_get_state(db: State<'_, DbState>) -> Result<ExerciseState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    Ok(get_exercise_state_at(&conn, now_ist_date()))
}

#[tauri::command]
fn exercise_toggle_today(db: State<'_, DbState>) -> Result<ExerciseState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    toggle_exercise_today(&conn)
}

#[tauri::command]
fn cf_get_cached(db: State<'_, DbState>) -> Result<Option<CodeforcesStats>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    Ok(load_cached_cf(&conn))
}

#[tauri::command]
async fn cf_set_and_fetch(
    db: State<'_, DbState>,
    url_or_handle: String,
) -> Result<CodeforcesStats, String> {
    let handle = parse_cf_handle(&url_or_handle)?;
    let stats = fetch_codeforces_stats(&handle).await?;
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    save_cached_cf(&conn, &stats)?;
    Ok(stats)
}

#[tauri::command]
async fn cf_refresh(db: State<'_, DbState>) -> Result<Option<CodeforcesStats>, String> {
    let handle = {
        let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
        get_setting(&conn, "codeforces_handle").unwrap_or_default()
    };
    if handle.trim().is_empty() {
        return Ok(None);
    }
    match fetch_codeforces_stats(&handle).await {
        Ok(stats) => {
            let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
            save_cached_cf(&conn, &stats)?;
            Ok(Some(stats))
        }
        Err(e) => {
            let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
            if let Some(mut cached) = load_cached_cf(&conn) {
                cached.cached_offline = true;
                Ok(Some(cached))
            } else {
                Err(e)
            }
        }
    }
}

#[tauri::command]
fn study_list_books(db: State<'_, DbState>) -> Result<Vec<StudyBook>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    study_list_books_inner(&conn)
}

#[tauri::command]
fn study_create_book(
    db: State<'_, DbState>,
    subject: String,
    color: Option<String>,
) -> Result<StudyBook, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    study_create_book_inner(&conn, &subject, color)
}

#[tauri::command]
fn study_delete_book(db: State<'_, DbState>, book_id: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    study_delete_book_inner(&conn, &book_id)
}

#[tauri::command]
fn study_ingest_markdown(
    db: State<'_, DbState>,
    book_id: String,
    markdown: String,
) -> Result<usize, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    study_ingest_md_inner(&conn, &book_id, &markdown)
}

#[tauri::command]
fn study_list_chunks(db: State<'_, DbState>, book_id: String) -> Result<Vec<StudyChunk>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    study_list_chunks_inner(&conn, &book_id)
}

#[tauri::command]
fn study_check_mineru() -> MineruStatus {
    check_mineru_status()
}

#[tauri::command]
fn study_search(
    db: State<'_, DbState>,
    query: String,
    book_id: Option<String>,
) -> Result<Vec<StudyChunk>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    study_search_inner(&conn, &query, book_id.as_deref(), 3)
}

#[cfg(target_os = "windows")]
fn find_windows_app_id(name_prefix: &str) -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let ps = format!(
        "(Get-StartApps | Where-Object {{ $_.Name -eq '{name_prefix}' -or $_.Name -like '{name_prefix} *' }} | Select-Object -First 1 -ExpandProperty AppID)"
    );
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let id = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if id.is_empty() { None } else { Some(id) }
}

#[cfg(target_os = "windows")]
fn has_runnable_uri_handler(scheme: &str) -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let key = format!("HKCR\\{scheme}\\shell\\open\\command");
    std::process::Command::new("reg")
        .args(["query", &key])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(target_os = "windows")]
fn copy_to_windows_clipboard(text: &str) -> bool {
    use std::io::Write;
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let Ok(mut child) = std::process::Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); Set-Clipboard -Value ([Console]::In.ReadToEnd())",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    else {
        return false;
    };
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes());
    }
    child.wait().map(|s| s.success()).unwrap_or(false)
}

#[tauri::command]
fn open_external_ai(
    app: tauri::AppHandle,
    target: String,
    prompt: Option<String>,
) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let clean_prompt = prompt.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let has_prompt = clean_prompt.is_some();

    // Always copy prompt/context natively to the Windows clipboard so Ctrl+V always works
    // (even for Unicode/multiline RAG chunks or if a desktop app doesn't accept URL queries).
    if let Some(p) = clean_prompt {
        #[cfg(target_os = "windows")]
        let _ = copy_to_windows_clipboard(p);
    }

    let (app_name, desktop_uri, web_url) = match target.as_str() {
        "chatgpt" => {
            let web = match clean_prompt {
                Some(p) if p.len() <= 1800 => {
                    format!("https://chatgpt.com/?q={}", urlencoding_simple(p))
                }
                _ => "https://chatgpt.com/".to_string(),
            };
            ("ChatGPT", "chatgpt://", web)
        }
        "claude" => ("Claude", "claude://", "https://claude.ai/new".to_string()),
        "antigravity" => ("Antigravity", "antigravity://", "https://antigravity.google/".to_string()),
        _ => return Err("Unsupported assistant target.".to_string()),
    };

    // For ChatGPT with a prompt, open the browser directly so `?q=` pre-fills the question.
    if !(target == "chatgpt" && has_prompt) {
        #[cfg(target_os = "windows")]
        {
            if let Some(app_id) = find_windows_app_id(app_name) {
                let target_arg = format!("shell:AppsFolder\\{app_id}");
                if std::process::Command::new("explorer.exe")
                    .arg(&target_arg)
                    .spawn()
                    .is_ok()
                {
                    return Ok(target_arg);
                }
            }
            if has_runnable_uri_handler(target.as_str()) {
                if app.opener().open_url(desktop_uri, None::<&str>).is_ok() {
                    return Ok(desktop_uri.to_string());
                }
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            if app.opener().open_url(desktop_uri, None::<&str>).is_ok() {
                return Ok(desktop_uri.to_string());
            }
        }
    }

    app.opener()
        .open_url(&web_url, None::<&str>)
        .map_err(|e| format!("Failed opening browser: {e}"))?;
    Ok(web_url)
}

fn urlencoding_simple(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

#[tauri::command]
fn show_desktop_window(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        fit_window_to_work_area(&win);
    }
}

#[tauri::command]
fn hide_desktop_window(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

#[tauri::command]
fn timetable_get_state(db: State<'_, DbState>) -> Result<TimetableState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    timetable_get_state_at(&conn, Utc::now())
}

#[tauri::command]
fn timetable_import_json(db: State<'_, DbState>, json: String) -> Result<TimetableState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    timetable_import_json_inner(&conn, &json)
}

#[tauri::command]
fn timetable_update_slot(
    db: State<'_, DbState>,
    day: String,
    slot_index: i32,
    subject: String,
    room: Option<String>,
    teacher: Option<String>,
) -> Result<TimetableState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    timetable_update_slot_inner(&conn, &day, slot_index, &subject, room, teacher)
}

#[tauri::command]
fn timetable_update_profile(
    db: State<'_, DbState>,
    course: Option<String>,
    semester: Option<i32>,
) -> Result<TimetableState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    timetable_update_profile_inner(&conn, course, semester)
}

#[tauri::command]
fn timetable_save_grade(
    db: State<'_, DbState>,
    semester: i32,
    cgpa: Option<f64>,
) -> Result<TimetableState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    timetable_save_grade_inner(&conn, semester, cgpa)
}

#[tauri::command]
fn github_get_cached(db: State<'_, DbState>) -> Result<Option<GitHubStats>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    Ok(load_cached_stats(&conn))
}

#[tauri::command]
async fn github_set_and_fetch(
    db: State<'_, DbState>,
    url_or_username: String,
) -> Result<GitHubStats, String> {
    let username = parse_github_username(&url_or_username)?;
    let stats = fetch_github_stats(&username).await?;
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    save_cached_stats(&conn, &stats)?;
    Ok(stats)
}

#[tauri::command]
async fn github_refresh(db: State<'_, DbState>) -> Result<Option<GitHubStats>, String> {
    let username = {
        let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
        get_setting(&conn, "github_username").unwrap_or_default()
    };
    if username.trim().is_empty() {
        return Ok(None);
    }
    match fetch_github_stats(&username).await {
        Ok(stats) => {
            let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
            save_cached_stats(&conn, &stats)?;
            Ok(Some(stats))
        }
        Err(e) => {
            let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
            if let Some(mut cached) = load_cached_stats(&conn) {
                cached.cached_offline = true;
                Ok(Some(cached))
            } else {
                Err(e)
            }
        }
    }
}

#[tauri::command]
fn cycle_get_state(db: State<'_, DbState>) -> Result<CycleState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    Ok(get_cycle_state_at(&conn, now_ist_date()))
}

#[tauri::command]
fn cycle_log_start(db: State<'_, DbState>, start_date: String) -> Result<CycleState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    log_period_start(&conn, &start_date)
}

#[tauri::command]
fn cycle_update_settings(
    db: State<'_, DbState>,
    cycle_length_days: Option<i64>,
    period_length_days: Option<i64>,
) -> Result<CycleState, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    update_cycle_settings(&conn, cycle_length_days, period_length_days)
}

#[tauri::command]
fn dsa_get_cached(db: State<'_, DbState>) -> Result<Option<DsaStats>, String> {
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    Ok(load_cached_dsa(&conn))
}

#[tauri::command]
async fn dsa_set_and_fetch(
    db: State<'_, DbState>,
    url_or_username: String,
) -> Result<DsaStats, String> {
    let username = parse_leetcode_username(&url_or_username)?;
    let stats = fetch_leetcode_stats(&username).await?;
    let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
    save_cached_dsa(&conn, &stats)?;
    Ok(stats)
}

#[tauri::command]
async fn dsa_refresh(db: State<'_, DbState>) -> Result<Option<DsaStats>, String> {
    let username = {
        let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
        get_setting(&conn, "leetcode_username").unwrap_or_default()
    };
    if username.trim().is_empty() {
        return Ok(None);
    }
    match fetch_leetcode_stats(&username).await {
        Ok(stats) => {
            let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
            save_cached_dsa(&conn, &stats)?;
            Ok(Some(stats))
        }
        Err(e) => {
            let conn = db.0.lock().map_err(|_| "DB lock error".to_string())?;
            if let Some(mut cached) = load_cached_dsa(&conn) {
                cached.cached_offline = true;
                Ok(Some(cached))
            } else {
                Err(e)
            }
        }
    }
}

pub fn run() {
    let conn = init_db().expect("failed to initialize Planner-2027 SQLite database");

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                fit_window_to_work_area(&win);
            }
        }))
        .manage(DbState(Mutex::new(conn)))
        .manage(JournalSession(Mutex::new(None)))
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                fit_window_to_work_area(&win);
            }

            // Build system tray menu
            let show_i = MenuItem::with_id(app, "show", "Show Shiro", true, None::<&str>)?;
            let hide_i = MenuItem::with_id(app, "hide", "Hide (desktop icons)", true, None::<&str>)?;
            let key_i = MenuItem::with_id(app, "open_key", "Open key file", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &hide_i, &key_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Shiro · Built by Harimohan Mishra")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            fit_window_to_work_area(&win);
                        }
                    }
                    "hide" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.hide();
                        }
                    }
                    "open_key" => {
                        let _ = open_key_file_in_notepad();
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            if win.is_visible().unwrap_or(false) {
                                let _ = win.hide();
                            } else {
                                let _ = win.show();
                                fit_window_to_work_area(&win);
                            }
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            // Background scheduler: due reminders, reading reminder (21:00 IST), birthday check
            let app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut reading_reminded_date = String::new();
                loop {
                    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
                    let now_utc = Utc::now();
                    let now_ist = now_utc.with_timezone(&Kolkata);
                    let today_str = now_ist.format("%Y-%m-%d").to_string();
                    let hm = now_ist.format("%H:%M").to_string();

                    let db = app_handle.state::<DbState>();
                    let (due_alerts, should_remind_reading) = match db.0.lock() {
                        Ok(conn) => {
                            let alerts = find_due_reminders(&conn, now_utc).unwrap_or_default();
                            for (id, _, _) in &alerts {
                                let _ = mark_task_reminded(&conn, id);
                            }
                            let reading_time = get_setting(&conn, "reminder_reading")
                                .unwrap_or_else(|| "21:00".to_string());
                            let reading_state = get_reading_state(&conn).ok();
                            let remind_read = reading_reminded_date != today_str
                                && hm >= reading_time
                                && reading_state
                                    .map(|rs| rs.active_book.is_some() && !rs.read_today)
                                    .unwrap_or(false);
                            (alerts, remind_read)
                        }
                        Err(_) => (vec![], false),
                    };

                    for (_, kind, body) in due_alerts {
                        let _ = app_handle
                            .notification()
                            .builder()
                            .title("Planner-2027 · College Reminder")
                            .body(&body)
                            .show();
                        if kind == "tomorrow" {
                            let _ = app_handle.emit("voice-phrase", "due_tomorrow");
                        }
                    }

                    if should_remind_reading {
                        reading_reminded_date = today_str;
                        let _ = app_handle
                            .notification()
                            .builder()
                            .title("Planner-2027 · Reading Corner")
                            .body("Time to read, Bhavyaa. Coffee and one chapter?")
                            .show();
                        let _ = app_handle.emit("voice-phrase", "time_to_read");
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            // Auto-lock encrypted journal whenever window loses focus
            if let WindowEvent::Focused(false) = event {
                let session = window.app_handle().state::<JournalSession>();
                lock_journal_inner(&session);
                let _ = window.app_handle().emit("journal-locked", true);
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_api_key_status,
            open_key_file,
            list_tasks,
            add_task,
            edit_task,
            remove_task,
            undo_remove_task,
            hari_parse_text,
            hari_parse_audio,
            get_ai_calls_today,
            save_sleep,
            list_sleep,
            get_journal_status,
            setup_journal_password,
            unlock_journal,
            lock_journal,
            list_journal_entries,
            save_journal_entry,
            delete_journal_entry,
            reading_get_state,
            reading_set_genres,
            reading_refresh_suggestions,
            reading_choose_book,
            reading_skip_book,
            reading_log_today,
            reading_complete_book,
            voice_list_phrases,
            voice_sync_phrases,
            voice_get_phrase_audio,
            open_debug_log,
            review_list,
            review_generate_now,
            settings_get_all,
            settings_set,
            backup_export,
            backup_import,
            autostart_is_enabled,
            autostart_set_enabled,
            show_desktop_window,
            hide_desktop_window,
            timetable_get_state,
            timetable_import_json,
            timetable_update_slot,
            timetable_update_profile,
            timetable_save_grade,
            github_get_cached,
            github_set_and_fetch,
            github_refresh,
            cycle_get_state,
            cycle_log_start,
            cycle_update_settings,
            dsa_get_cached,
            dsa_set_and_fetch,
            dsa_refresh,
            exercise_get_state,
            exercise_toggle_today,
            cf_get_cached,
            cf_set_and_fetch,
            cf_refresh,
            study_list_books,
            study_create_book,
            study_delete_book,
            study_ingest_markdown,
            study_list_chunks,
            study_search,
            study_check_mineru,
            open_external_ai,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Planner-2027");
}
