use chrono::{DateTime, NaiveDate, Utc};
use chrono_tz::Asia::Kolkata;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TaskRecord {
    pub id: String,
    pub section: String,
    pub title: String,
    pub subject: Option<String>,
    pub due_at: Option<String>,
    pub status: String,
    pub source: String,
    pub created_at: String,
    pub completed_at: Option<String>,
    pub last_reminded_at: Option<String>,
    pub due_badge: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateTaskInput {
    pub section: String,
    pub title: String,
    pub subject: Option<String>,
    pub due_at: Option<String>,
    pub source: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateTaskInput {
    pub id: String,
    pub section: Option<String>,
    pub title: Option<String>,
    pub subject: Option<String>,
    pub due_at: Option<String>,
    pub status: Option<String>,
}

/// Computes `overdue`, `today`, `tomorrow`, or `None` relative to `today_ist`.
pub fn compute_due_badge(due_at: Option<&str>, status: &str, today_ist: NaiveDate) -> Option<String> {
    if status == "done" {
        return None;
    }
    let raw = due_at?;
    let date_part = raw.get(0..10)?;
    let due_date = NaiveDate::parse_from_str(date_part, "%Y-%m-%d").ok()?;
    let tomorrow = today_ist.succ_opt()?;

    if due_date < today_ist {
        Some("overdue".to_string())
    } else if due_date == today_ist {
        Some("today".to_string())
    } else if due_date == tomorrow {
        Some("tomorrow".to_string())
    } else {
        None
    }
}

pub fn now_ist_date() -> NaiveDate {
    Utc::now().with_timezone(&Kolkata).date_naive()
}

pub fn now_utc_iso() -> String {
    Utc::now().to_rfc3339()
}

pub fn list_tasks_with_date(conn: &Connection, today_ist: NaiveDate) -> Result<Vec<TaskRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at
             FROM tasks
             ORDER BY
               CASE WHEN status = 'open' THEN 0 ELSE 1 END,
               CASE WHEN due_at IS NULL THEN 1 ELSE 0 END,
               due_at ASC,
               created_at DESC",
        )
        .map_err(|e| format!("Failed preparing tasks query: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            let due_at: Option<String> = row.get(4)?;
            let status: String = row.get(5)?;
            let badge = compute_due_badge(due_at.as_deref(), &status, today_ist);
            Ok(TaskRecord {
                id: row.get(0)?,
                section: row.get(1)?,
                title: row.get(2)?,
                subject: row.get(3)?,
                due_at,
                status,
                source: row.get(6)?,
                created_at: row.get(7)?,
                completed_at: row.get(8)?,
                last_reminded_at: row.get(9)?,
                due_badge: badge,
            })
        })
        .map_err(|e| format!("Failed reading tasks: {e}"))?;

    let mut result = Vec::new();
    for r in rows {
        result.push(r.map_err(|e| format!("Row error: {e}"))?);
    }
    Ok(result)
}

pub fn create_task(conn: &Connection, input: CreateTaskInput) -> Result<TaskRecord, String> {
    let section = match input.section.as_str() {
        "college" | "self_study" | "everyday" => input.section,
        _ => return Err("Task section must be 'college', 'self_study', or 'everyday'.".to_string()),
    };
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err("Task title cannot be empty.".to_string());
    }
    let source = match input.source.as_deref() {
        Some("typed") => "typed",
        Some("voice") => "voice",
        _ => "manual",
    };
    let id = Uuid::new_v4().to_string();
    let created_at = now_utc_iso();
    let subject = input
        .subject
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let due_at = input
        .due_at
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    conn.execute(
        "INSERT INTO tasks (id, section, title, subject, due_at, status, source, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, 'open', ?6, ?7)",
        params![id, section, title, subject, due_at, source, created_at],
    )
    .map_err(|e| format!("Failed creating task: {e}"))?;

    let due_badge = compute_due_badge(due_at.as_deref(), "open", now_ist_date());
    Ok(TaskRecord {
        id,
        section,
        title,
        subject,
        due_at,
        status: "open".to_string(),
        source: source.to_string(),
        created_at,
        completed_at: None,
        last_reminded_at: None,
        due_badge,
    })
}

pub fn update_task(conn: &Connection, input: UpdateTaskInput) -> Result<TaskRecord, String> {
    let existing: TaskRecord = conn
        .query_row(
            "SELECT id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at
             FROM tasks WHERE id = ?1",
            params![input.id],
            |row| {
                Ok(TaskRecord {
                    id: row.get(0)?,
                    section: row.get(1)?,
                    title: row.get(2)?,
                    subject: row.get(3)?,
                    due_at: row.get(4)?,
                    status: row.get(5)?,
                    source: row.get(6)?,
                    created_at: row.get(7)?,
                    completed_at: row.get(8)?,
                    last_reminded_at: row.get(9)?,
                    due_badge: None,
                })
            },
        )
        .map_err(|_| "Task not found.".to_string())?;

    let section = input.section.unwrap_or(existing.section);
    if section != "college" && section != "self_study" && section != "everyday" {
        return Err("Invalid section.".to_string());
    }
    let title = input
        .title
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or(existing.title);
    let subject = match input.subject {
        Some(s) => {
            let trimmed = s.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }
        None => existing.subject,
    };
    let due_at = match input.due_at {
        Some(s) => {
            let trimmed = s.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }
        None => existing.due_at,
    };
    let status = input.status.unwrap_or(existing.status);
    let completed_at = if status == "done" {
        existing.completed_at.or_else(|| Some(now_utc_iso()))
    } else {
        None
    };

    conn.execute(
        "UPDATE tasks SET section = ?1, title = ?2, subject = ?3, due_at = ?4, status = ?5, completed_at = ?6
         WHERE id = ?7",
        params![section, title, subject, due_at, status, completed_at, existing.id],
    )
    .map_err(|e| format!("Failed updating task: {e}"))?;

    let due_badge = compute_due_badge(due_at.as_deref(), &status, now_ist_date());
    Ok(TaskRecord {
        id: existing.id,
        section,
        title,
        subject,
        due_at,
        status,
        source: existing.source,
        created_at: existing.created_at,
        completed_at,
        last_reminded_at: existing.last_reminded_at,
        due_badge,
    })
}

pub fn delete_task(conn: &Connection, id: &str) -> Result<Option<TaskRecord>, String> {
    let existing = conn
        .query_row(
            "SELECT id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at
             FROM tasks WHERE id = ?1",
            params![id],
            |row| {
                Ok(TaskRecord {
                    id: row.get(0)?,
                    section: row.get(1)?,
                    title: row.get(2)?,
                    subject: row.get(3)?,
                    due_at: row.get(4)?,
                    status: row.get(5)?,
                    source: row.get(6)?,
                    created_at: row.get(7)?,
                    completed_at: row.get(8)?,
                    last_reminded_at: row.get(9)?,
                    due_badge: None,
                })
            },
        )
        .ok();

    conn.execute("DELETE FROM tasks WHERE id = ?1", params![id])
        .map_err(|e| format!("Failed deleting task: {e}"))?;
    Ok(existing)
}

pub fn restore_task(conn: &Connection, task: TaskRecord) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO tasks (id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            task.id,
            task.section,
            task.title,
            task.subject,
            task.due_at,
            task.status,
            task.source,
            task.created_at,
            task.completed_at,
            task.last_reminded_at
        ],
    )
    .map_err(|e| format!("Failed restoring task: {e}"))?;
    Ok(())
}

/// Checks open college assignments due tomorrow (at >= 18:00 IST) or today (at >= 09:00 IST).
pub fn find_due_reminders(conn: &Connection, now_utc: DateTime<Utc>) -> Result<Vec<(String, String, String)>, String> {
    let now_ist = now_utc.with_timezone(&Kolkata);
    let today = now_ist.date_naive();
    let tomorrow = today.succ_opt().unwrap_or(today);
    let hm = now_ist.format("%H:%M").to_string();
    let day_stamp = today.format("%Y-%m-%d").to_string();

    let tasks = list_tasks_with_date(conn, today)?;
    let mut alerts = Vec::new();
    for t in tasks {
        if t.status != "open" || t.section != "college" {
            continue;
        }
        let Some(ref due_at) = t.due_at else {
            continue;
        };
        let Some(due_date_str) = due_at.get(0..10) else {
            continue;
        };
        let Ok(due_date) = NaiveDate::parse_from_str(due_date_str, "%Y-%m-%d") else {
            continue;
        };
        let already_reminded_today = t
            .last_reminded_at
            .as_deref()
            .and_then(|s| s.get(0..10))
            .map(|d| d == day_stamp)
            .unwrap_or(false);
        if already_reminded_today {
            continue;
        }
        if due_date == tomorrow && hm >= "18:00".to_string() {
            alerts.push((
                t.id.clone(),
                "tomorrow".to_string(),
                format!("You have something due tomorrow: {}", t.title),
            ));
        } else if due_date == today && hm >= "09:00".to_string() {
            alerts.push((
                t.id.clone(),
                "today".to_string(),
                format!("Due today: {}", t.title),
            ));
        }
    }
    Ok(alerts)
}

pub fn mark_task_reminded(conn: &Connection, id: &str) -> Result<(), String> {
    let today = now_ist_date().format("%Y-%m-%d").to_string();
    conn.execute(
        "UPDATE tasks SET last_reminded_at = ?1 WHERE id = ?2",
        params![today, id],
    )
    .map_err(|e| format!("Failed updating last_reminded_at: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_memory_db;

    #[test]
    fn due_badge_across_year_end() {
        let dec31 = NaiveDate::from_ymd_opt(2026, 12, 31).unwrap();
        assert_eq!(compute_due_badge(Some("2026-12-30T23:59"), "open", dec31).as_deref(), Some("overdue"));
        assert_eq!(compute_due_badge(Some("2026-12-31T23:59"), "open", dec31).as_deref(), Some("today"));
        assert_eq!(compute_due_badge(Some("2027-01-01T23:59"), "open", dec31).as_deref(), Some("tomorrow"));
        assert_eq!(compute_due_badge(Some("2027-01-02T23:59"), "open", dec31), None);
        assert_eq!(compute_due_badge(Some("2026-12-30T23:59"), "done", dec31), None);
    }

    #[test]
    fn due_badge_across_feb_leap_and_non_leap() {
        let feb28_2027 = NaiveDate::from_ymd_opt(2027, 2, 28).unwrap();
        assert_eq!(compute_due_badge(Some("2027-03-01T18:00"), "open", feb28_2027).as_deref(), Some("tomorrow"));
        let feb28_2028 = NaiveDate::from_ymd_opt(2028, 2, 28).unwrap();
        assert_eq!(compute_due_badge(Some("2028-02-29T18:00"), "open", feb28_2028).as_deref(), Some("tomorrow"));
    }

    #[test]
    fn crud_and_undo_restore() {
        let conn = init_memory_db();
        let task = create_task(
            &conn,
            CreateTaskInput {
                section: "college".into(),
                title: "Maths assignment".into(),
                subject: Some("Maths".into()),
                due_at: Some("2027-01-01T23:59".into()),
                source: Some("manual".into()),
            },
        )
        .unwrap();
        assert_eq!(list_tasks_with_date(&conn, NaiveDate::from_ymd_opt(2026, 12, 29).unwrap()).unwrap().len(), 1);
        let deleted = delete_task(&conn, &task.id).unwrap().unwrap();
        assert_eq!(list_tasks_with_date(&conn, NaiveDate::from_ymd_opt(2026, 12, 29).unwrap()).unwrap().len(), 0);
        restore_task(&conn, deleted).unwrap();
        assert_eq!(list_tasks_with_date(&conn, NaiveDate::from_ymd_opt(2026, 12, 29).unwrap()).unwrap().len(), 1);
    }
}
