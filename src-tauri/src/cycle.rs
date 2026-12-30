use crate::db::{get_setting, set_setting};
use crate::tasks::now_ist_date;
use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CycleState {
    pub enabled: bool,
    pub last_start_date: Option<String>,
    pub cycle_length_days: i64,
    pub period_length_days: i64,
    pub next_start_date: Option<String>,
    pub days_until_next: Option<i64>,
    pub cycle_day: Option<i64>,
    pub phase: Option<String>,
    pub has_update: bool, // true when period active, due within 3 days, or overdue
}

pub fn get_cycle_state_at(conn: &Connection, today: NaiveDate) -> CycleState {
    let gender = get_setting(conn, "user_gender").unwrap_or_else(|| "prefer_not_to_say".to_string());
    let enabled = gender.eq_ignore_ascii_case("female");
    let cycle_length_days = get_setting(conn, "cycle_length_days")
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|d| (20..=45).contains(d))
        .unwrap_or(28);
    let period_length_days = get_setting(conn, "period_length_days")
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|d| (2..=10).contains(d))
        .unwrap_or(5);

    let last_start_date: Option<String> = conn
        .query_row(
            "SELECT start_date FROM period_logs ORDER BY start_date DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .ok();

    let Some(ref last_str) = last_start_date else {
        return CycleState {
            enabled,
            last_start_date: None,
            cycle_length_days,
            period_length_days,
            next_start_date: None,
            days_until_next: None,
            cycle_day: None,
            phase: None,
            has_update: false,
        };
    };

    let Ok(last_date) = NaiveDate::parse_from_str(last_str, "%Y-%m-%d") else {
        return CycleState {
            enabled,
            last_start_date,
            cycle_length_days,
            period_length_days,
            next_start_date: None,
            days_until_next: None,
            cycle_day: None,
            phase: None,
            has_update: false,
        };
    };

    let next_date = last_date + Duration::days(cycle_length_days);
    let days_until_next = (next_date - today).num_days();
    let cycle_day = (today - last_date).num_days().max(0) + 1;

    let phase = if cycle_day <= period_length_days {
        "Period"
    } else if cycle_day <= (cycle_length_days - 16).max(period_length_days + 1) {
        "Follicular"
    } else if cycle_day <= (cycle_length_days - 11).max(period_length_days + 2) {
        "Fertile window"
    } else if days_until_next < 0 {
        "Late / update date"
    } else {
        "Luteal"
    };

    let has_update = enabled && (cycle_day <= period_length_days || days_until_next <= 3);

    CycleState {
        enabled,
        last_start_date,
        cycle_length_days,
        period_length_days,
        next_start_date: Some(next_date.format("%Y-%m-%d").to_string()),
        days_until_next: Some(days_until_next),
        cycle_day: Some(cycle_day),
        phase: Some(phase.to_string()),
        has_update,
    }
}

pub fn log_period_start(conn: &Connection, start_date: &str) -> Result<CycleState, String> {
    NaiveDate::parse_from_str(start_date.trim(), "%Y-%m-%d")
        .map_err(|_| "Please pick a valid date (YYYY-MM-DD).".to_string())?;
    conn.execute(
        "INSERT OR IGNORE INTO period_logs (start_date) VALUES (?1)",
        params![start_date.trim()],
    )
    .map_err(|e| format!("Failed saving period date: {e}"))?;
    Ok(get_cycle_state_at(conn, now_ist_date()))
}

pub fn update_cycle_settings(
    conn: &Connection,
    cycle_length_days: Option<i64>,
    period_length_days: Option<i64>,
) -> Result<CycleState, String> {
    if let Some(cl) = cycle_length_days {
        if !(20..=45).contains(&cl) {
            return Err("Cycle length must be between 20 and 45 days.".to_string());
        }
        set_setting(conn, "cycle_length_days", &cl.to_string())?;
    }
    if let Some(pl) = period_length_days {
        if !(2..=10).contains(&pl) {
            return Err("Period duration must be between 2 and 10 days.".to_string());
        }
        set_setting(conn, "period_length_days", &pl.to_string())?;
    }
    Ok(get_cycle_state_at(conn, now_ist_date()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_memory_db;

    #[test]
    fn predicts_next_cycle_across_year_end() {
        let conn = init_memory_db();
        set_setting(&conn, "user_gender", "female").unwrap();
        log_period_start(&conn, "2026-12-10").unwrap();
        let state = get_cycle_state_at(&conn, NaiveDate::from_ymd_opt(2027, 1, 5).unwrap());
        assert!(state.enabled);
        assert_eq!(state.next_start_date.as_deref(), Some("2027-01-07"));
        assert_eq!(state.days_until_next, Some(2));
        assert!(state.has_update); // due within 3 days
    }
}
