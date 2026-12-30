use crate::tasks::now_ist_date;
use chrono::{Duration, NaiveDate};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExerciseState {
    pub done_today: bool,
    pub streak: i64,
    pub total_days: i64,
}

pub fn get_exercise_state_at(conn: &Connection, today: NaiveDate) -> ExerciseState {
    let today_str = today.format("%Y-%m-%d").to_string();
    let done_today: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM exercise_logs WHERE exercise_date = ?1",
            params![today_str],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
        > 0;

    let total_days: i64 = conn
        .query_row("SELECT COUNT(*) FROM exercise_logs", [], |r| r.get(0))
        .unwrap_or(0);

    // Count consecutive days ending at today (or yesterday if not ticked yet today)
    let mut streak = 0i64;
    let mut cursor = if done_today {
        today
    } else {
        today - Duration::days(1)
    };
    loop {
        let ds = cursor.format("%Y-%m-%d").to_string();
        let exists: bool = conn
            .query_row(
                "SELECT COUNT(*) FROM exercise_logs WHERE exercise_date = ?1",
                params![ds],
                |r| r.get::<_, i64>(0),
            )
            .unwrap_or(0)
            > 0;
        if exists {
            streak += 1;
            cursor -= Duration::days(1);
        } else {
            break;
        }
    }

    ExerciseState {
        done_today,
        streak,
        total_days,
    }
}

pub fn toggle_exercise_today(conn: &Connection) -> Result<ExerciseState, String> {
    let today = now_ist_date();
    let today_str = today.format("%Y-%m-%d").to_string();
    let exists: bool = conn
        .query_row(
            "SELECT COUNT(*) FROM exercise_logs WHERE exercise_date = ?1",
            params![today_str],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
        > 0;

    if exists {
        conn.execute(
            "DELETE FROM exercise_logs WHERE exercise_date = ?1",
            params![today_str],
        )
        .map_err(|e| format!("Failed updating exercise log: {e}"))?;
    } else {
        conn.execute(
            "INSERT INTO exercise_logs (exercise_date) VALUES (?1)",
            params![today_str],
        )
        .map_err(|e| format!("Failed saving exercise log: {e}"))?;
    }

    Ok(get_exercise_state_at(conn, today))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_memory_db;

    #[test]
    fn counts_exercise_streak_across_days() {
        let conn = init_memory_db();
        conn.execute("INSERT INTO exercise_logs (exercise_date) VALUES ('2026-12-28')", [])
            .unwrap();
        conn.execute("INSERT INTO exercise_logs (exercise_date) VALUES ('2026-12-29')", [])
            .unwrap();
        let before = get_exercise_state_at(&conn, NaiveDate::from_ymd_opt(2026, 12, 30).unwrap());
        assert!(!before.done_today);
        assert_eq!(before.streak, 2);

        conn.execute("INSERT INTO exercise_logs (exercise_date) VALUES ('2026-12-30')", [])
            .unwrap();
        let after = get_exercise_state_at(&conn, NaiveDate::from_ymd_opt(2026, 12, 30).unwrap());
        assert!(after.done_today);
        assert_eq!(after.streak, 3);
    }
}
