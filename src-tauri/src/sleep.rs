use crate::tasks::{now_ist_date, now_utc_iso};
use chrono::Duration;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SleepLogEntry {
    pub wake_date: String,
    pub minutes: i32,
    pub updated_at: String,
}

pub fn upsert_sleep_log(conn: &Connection, wake_date: Option<String>, minutes: i32) -> Result<SleepLogEntry, String> {
    if !(0..=720).contains(&minutes) || minutes % 15 != 0 {
        return Err("Sleep duration must be between 0 and 720 minutes in 15-minute steps.".to_string());
    }
    let date = wake_date
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| now_ist_date().format("%Y-%m-%d").to_string());
    let updated_at = now_utc_iso();

    conn.execute(
        "INSERT INTO sleep_logs (wake_date, minutes, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(wake_date) DO UPDATE SET minutes = excluded.minutes, updated_at = excluded.updated_at",
        params![date, minutes, updated_at],
    )
    .map_err(|e| format!("Failed saving sleep log: {e}"))?;

    Ok(SleepLogEntry {
        wake_date: date,
        minutes,
        updated_at,
    })
}

pub fn get_recent_sleep_logs(conn: &Connection) -> Result<Vec<SleepLogEntry>, String> {
    let today = now_ist_date();
    let start = today - Duration::days(6);
    let mut results = Vec::with_capacity(7);

    for i in 0..7 {
        let day = start + Duration::days(i);
        let date_str = day.format("%Y-%m-%d").to_string();
        let entry = conn
            .query_row(
                "SELECT wake_date, minutes, updated_at FROM sleep_logs WHERE wake_date = ?1",
                params![date_str],
                |row| {
                    Ok(SleepLogEntry {
                        wake_date: row.get(0)?,
                        minutes: row.get(1)?,
                        updated_at: row.get(2)?,
                    })
                },
            )
            .unwrap_or(SleepLogEntry {
                wake_date: date_str,
                minutes: 0,
                updated_at: String::new(),
            });
        results.push(entry);
    }

    Ok(results)
}
