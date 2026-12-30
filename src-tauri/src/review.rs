use crate::config::load_secrets;
use crate::tasks::{now_ist_date, now_utc_iso};
use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

/// Privacy-safe weekly stats. Strictly NO sleep logs and NO journal entries.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeeklyStats {
    pub week_start: String,
    pub week_end: String,
    pub college_done_on_time: i64,
    pub college_done_late: i64,
    pub college_missed: i64,
    pub self_study_done_on_time: i64,
    pub self_study_done_late: i64,
    pub self_study_missed: i64,
    pub completed_titles: Vec<String>,
    pub missed_titles: Vec<String>,
    pub reading_days: i64,
    pub active_book_title: Option<String>,
    pub active_book_progress_pct: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeeklyReviewContent {
    pub rating: i32,
    pub headline: String,
    pub praised: Vec<String>,
    pub improve: Vec<String>,
    pub book_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeeklyReviewRecord {
    pub week_start: String,
    pub stats: WeeklyStats,
    pub review: Option<WeeklyReviewContent>,
    pub created_at: String,
}

pub fn current_week_start(today: NaiveDate) -> NaiveDate {
    let offset = today.weekday().num_days_from_monday() as i64;
    today - Duration::days(offset)
}

/// Computes weekly statistics strictly from `tasks`, `books`, and `reading_log`.
/// Sleep and journal tables are NEVER queried here.
pub fn compute_weekly_stats(conn: &Connection, today_ist: NaiveDate) -> Result<WeeklyStats, String> {
    let start = current_week_start(today_ist);
    let end = start + Duration::days(6);
    let start_str = start.format("%Y-%m-%d").to_string();
    let end_str = end.format("%Y-%m-%d").to_string();

    let mut stmt = conn
        .prepare("SELECT section, title, due_at, status, completed_at FROM tasks")
        .map_err(|e| format!("Weekly stats query failed: {e}"))?;

    let mut c_on_time = 0i64;
    let mut c_late = 0i64;
    let mut c_missed = 0i64;
    let mut s_on_time = 0i64;
    let mut s_late = 0i64;
    let mut s_missed = 0i64;
    let mut completed_titles = Vec::new();
    let mut missed_titles = Vec::new();

    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    for r in rows {
        let (section, title, due_at, status, completed_at) = r.map_err(|e| e.to_string())?;
        let due_date = due_at
            .as_deref()
            .and_then(|s| s.get(0..10))
            .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok());
        let done_date = completed_at
            .as_deref()
            .and_then(|s| s.get(0..10))
            .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok());

        if status == "done" {
            if let Some(dd) = done_date {
                if dd >= start && dd <= end {
                    let is_late = due_date.map(|due| dd > due).unwrap_or(false);
                    if section == "college" {
                        if is_late {
                            c_late += 1;
                        } else {
                            c_on_time += 1;
                        }
                    } else if is_late {
                        s_late += 1;
                    } else {
                        s_on_time += 1;
                    }
                    completed_titles.push(title);
                }
            }
        } else if let Some(due) = due_date {
            if due >= start && due <= today_ist && due < today_ist {
                if section == "college" {
                    c_missed += 1;
                } else {
                    s_missed += 1;
                }
                missed_titles.push(title);
            }
        }
    }

    let reading_days: i64 = conn
        .query_row(
            "SELECT COUNT(DISTINCT read_date) FROM reading_log WHERE read_date >= ?1 AND read_date <= ?2",
            params![start_str, end_str],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let active_book: Option<(String, i32, Option<i32>)> = conn
        .query_row(
            "SELECT title, current_page, pages FROM books WHERE status = 'reading' LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .ok();

    let (active_book_title, active_book_progress_pct) = match active_book {
        Some((title, cur, Some(total))) if total > 0 => {
            let pct = ((cur as f64 / total as f64) * 100.0).round().clamp(0.0, 100.0) as i64;
            (Some(title), Some(pct))
        }
        Some((title, _, _)) => (Some(title), None),
        None => (None, None),
    };

    Ok(WeeklyStats {
        week_start: start_str,
        week_end: end_str,
        college_done_on_time: c_on_time,
        college_done_late: c_late,
        college_missed: c_missed,
        self_study_done_on_time: s_on_time,
        self_study_done_late: s_late,
        self_study_missed: s_missed,
        completed_titles,
        missed_titles,
        reading_days,
        active_book_title,
        active_book_progress_pct,
    })
}

pub fn build_weekly_review_payload(stats: &WeeklyStats) -> serde_json::Value {
    let stats_json = serde_json::to_string(stats).unwrap_or_else(|_| "{}".to_string());
    serde_json::json!({
        "system_instruction": {
            "parts": [{
                "text": "You are Hari giving Bhavyaa a kind, honest weekly planner review. \
Celebrate real wins plainly, name missed tasks gently with one concrete next step each, and never shame. \
Return ONLY JSON matching the schema. If the week is empty, encourage a gentle fresh start."
            }]
        },
        "contents": [{
            "role": "user",
            "parts": [{
                "text": format!("Weekly planner stats (no sleep or journal data included): {stats_json}")
            }]
        }],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "properties": {
                    "rating": { "type": "INTEGER" },
                    "headline": { "type": "STRING" },
                    "praised": { "type": "ARRAY", "items": { "type": "STRING" } },
                    "improve": { "type": "ARRAY", "items": { "type": "STRING" } },
                    "book_note": { "type": "STRING" }
                },
                "required": ["rating", "headline", "praised", "improve", "book_note"]
            },
            "temperature": 0.4
        }
    })
}

pub fn list_reviews(conn: &Connection) -> Result<Vec<WeeklyReviewRecord>, String> {
    let mut stmt = conn
        .prepare("SELECT week_start, stats_json, review_json, created_at FROM weekly_reviews ORDER BY week_start DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            let week_start: String = row.get(0)?;
            let stats_json: String = row.get(1)?;
            let review_json: Option<String> = row.get(2)?;
            let created_at: String = row.get(3)?;
            Ok((week_start, stats_json, review_json, created_at))
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        let (week_start, stats_json, review_json, created_at) = r.map_err(|e| e.to_string())?;
        if let Ok(stats) = serde_json::from_str::<WeeklyStats>(&stats_json) {
            let review = review_json
                .as_deref()
                .and_then(|j| serde_json::from_str::<WeeklyReviewContent>(j).ok());
            out.push(WeeklyReviewRecord {
                week_start,
                stats,
                review,
                created_at,
            });
        }
    }
    Ok(out)
}

pub fn save_review(
    conn: &Connection,
    stats: &WeeklyStats,
    review: Option<&WeeklyReviewContent>,
) -> Result<WeeklyReviewRecord, String> {
    let stats_json = serde_json::to_string(stats).map_err(|e| e.to_string())?;
    let review_json = review.map(|r| serde_json::to_string(r).unwrap_or_default());
    let created_at = now_utc_iso();
    conn.execute(
        "INSERT OR REPLACE INTO weekly_reviews (week_start, stats_json, review_json, created_at)
         VALUES (?1, ?2, ?3, ?4)",
        params![stats.week_start, stats_json, review_json, created_at],
    )
    .map_err(|e| e.to_string())?;
    Ok(WeeklyReviewRecord {
        week_start: stats.week_start.clone(),
        stats: stats.clone(),
        review: review.cloned(),
        created_at,
    })
}

pub fn has_review_for_current_week(conn: &Connection) -> bool {
    let ws = current_week_start(now_ist_date()).format("%Y-%m-%d").to_string();
    conn.query_row(
        "SELECT COUNT(*) FROM weekly_reviews WHERE week_start = ?1",
        params![ws],
        |r| r.get::<_, i64>(0),
    )
    .unwrap_or(0)
        > 0
}

pub async fn generate_review_with_gemini(stats: &WeeklyStats) -> Option<WeeklyReviewContent> {
    let secrets = load_secrets();
    let api_key = secrets.gemini_api_key?;
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        secrets.gemini_model
    );
    let payload = build_weekly_review_payload(stats);
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .ok()?;
    let resp = client
        .post(&url)
        .header("x-goog-api-key", &api_key)
        .json(&payload)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body: serde_json::Value = resp.json().await.ok()?;
    let raw = body["candidates"][0]["content"]["parts"][0]["text"].as_str()?;
    serde_json::from_str::<WeeklyReviewContent>(raw).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_memory_db;
    use crate::journal::{save_entry, setup_password, JournalSession};
    use crate::sleep::upsert_sleep_log;
    use std::sync::Mutex;

    #[test]
    fn outgoing_payload_never_contains_sleep_or_journal_data() {
        let conn = init_memory_db();
        let session = JournalSession(Mutex::new(None));
        setup_password(&conn, &session, "throwaway-pw-2").unwrap();
        save_entry(&conn, &session, None, Some("2026-12-29".into()), "ULTRA_PRIVATE_JOURNAL_TEXT").unwrap();
        upsert_sleep_log(&conn, Some("2026-12-29".into()), 390).unwrap();

        let stats = compute_weekly_stats(&conn, NaiveDate::from_ymd_opt(2026, 12, 29).unwrap()).unwrap();
        let payload_str = build_weekly_review_payload(&stats).to_string();

        assert!(!payload_str.contains("ULTRA_PRIVATE_JOURNAL_TEXT"));
        assert!(!payload_str.contains("sleep_logs"));
        assert!(!payload_str.contains("journal_entries"));
        assert!(!payload_str.contains("390"));
    }

    #[test]
    fn empty_week_stats_work_cleanly() {
        let conn = init_memory_db();
        let stats = compute_weekly_stats(&conn, NaiveDate::from_ymd_opt(2026, 12, 29).unwrap()).unwrap();
        assert_eq!(stats.college_done_on_time, 0);
        assert_eq!(stats.reading_days, 0);
        assert!(stats.completed_titles.is_empty());
    }
}
