use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupBundle {
    pub version: i32,
    pub exported_at: String,
    pub tasks: Vec<Value>,
    pub sleep_logs: Vec<Value>,
    pub journal_meta: Vec<Value>,
    pub journal_entries: Vec<Value>,
    pub books: Vec<Value>,
    pub reading_log: Vec<Value>,
    pub weekly_reviews: Vec<Value>,
    pub settings: Vec<Value>,
}

/// Exports database as JSON while keeping journal entries encrypted (ciphertext + nonce only).
pub fn export_backup_json(conn: &Connection) -> Result<String, String> {
    fn dump_table(conn: &Connection, sql: &str, cols: &[&str]) -> Result<Vec<Value>, String> {
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let mut map = serde_json::Map::new();
                for (i, col) in cols.iter().enumerate() {
                    let v = match row.get_ref(i)? {
                        rusqlite::types::ValueRef::Null => Value::Null,
                        rusqlite::types::ValueRef::Integer(n) => Value::from(n),
                        rusqlite::types::ValueRef::Real(f) => Value::from(f),
                        rusqlite::types::ValueRef::Text(t) => {
                            Value::from(String::from_utf8_lossy(t).to_string())
                        }
                        rusqlite::types::ValueRef::Blob(_) => Value::Null,
                    };
                    map.insert((*col).to_string(), v);
                }
                Ok(Value::Object(map))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    let bundle = BackupBundle {
        version: 1,
        exported_at: chrono::Utc::now().to_rfc3339(),
        tasks: dump_table(
            conn,
            "SELECT id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at FROM tasks",
            &["id", "section", "title", "subject", "due_at", "status", "source", "created_at", "completed_at", "last_reminded_at"],
        )?,
        sleep_logs: dump_table(
            conn,
            "SELECT wake_date, minutes, updated_at FROM sleep_logs",
            &["wake_date", "minutes", "updated_at"],
        )?,
        journal_meta: dump_table(
            conn,
            "SELECT id, salt, kdf_params, verifier FROM journal_meta",
            &["id", "salt", "kdf_params", "verifier"],
        )?,
        journal_entries: dump_table(
            conn,
            "SELECT id, entry_date, nonce, ciphertext, created_at, updated_at FROM journal_entries",
            &["id", "entry_date", "nonce", "ciphertext", "created_at", "updated_at"],
        )?,
        books: dump_table(
            conn,
            "SELECT ol_key, title, author, cover_url, pages, current_page, status, started_at, completed_at FROM books",
            &["ol_key", "title", "author", "cover_url", "pages", "current_page", "status", "started_at", "completed_at"],
        )?,
        reading_log: dump_table(
            conn,
            "SELECT read_date, ol_key FROM reading_log",
            &["read_date", "ol_key"],
        )?,
        weekly_reviews: dump_table(
            conn,
            "SELECT week_start, stats_json, review_json, created_at FROM weekly_reviews",
            &["week_start", "stats_json", "review_json", "created_at"],
        )?,
        settings: dump_table(
            conn,
            "SELECT key, value FROM settings",
            &["key", "value"],
        )?,
    };

    serde_json::to_string_pretty(&bundle).map_err(|e| format!("Failed serializing backup: {e}"))
}

pub fn import_backup_json(conn: &Connection, json: &str) -> Result<usize, String> {
    let bundle: BackupBundle =
        serde_json::from_str(json).map_err(|_| "Invalid backup file format.".to_string())?;
    if bundle.version != 1 {
        return Err("Unsupported backup version.".to_string());
    }

    let mut count = 0usize;
    let s = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_str()).map(|x| x.to_string());
    let i = |v: &Value, k: &str| v.get(k).and_then(|x| x.as_i64());

    for t in &bundle.tasks {
        if let (Some(id), Some(sec), Some(title), Some(status), Some(src), Some(ca)) = (
            s(t, "id"),
            s(t, "section"),
            s(t, "title"),
            s(t, "status"),
            s(t, "source"),
            s(t, "created_at"),
        ) {
            conn.execute(
                "INSERT OR REPLACE INTO tasks (id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![id, sec, title, s(t, "subject"), s(t, "due_at"), status, src, ca, s(t, "completed_at"), s(t, "last_reminded_at")],
            ).ok();
            count += 1;
        }
    }
    for sl in &bundle.sleep_logs {
        if let (Some(d), Some(m), Some(u)) = (s(sl, "wake_date"), i(sl, "minutes"), s(sl, "updated_at")) {
            conn.execute(
                "INSERT OR REPLACE INTO sleep_logs (wake_date, minutes, updated_at) VALUES (?1,?2,?3)",
                params![d, m, u],
            ).ok();
            count += 1;
        }
    }
    for jm in &bundle.journal_meta {
        if let (Some(salt), Some(kdf), Some(ver)) = (s(jm, "salt"), s(jm, "kdf_params"), s(jm, "verifier")) {
            conn.execute(
                "INSERT OR REPLACE INTO journal_meta (id, salt, kdf_params, verifier) VALUES (1,?1,?2,?3)",
                params![salt, kdf, ver],
            ).ok();
        }
    }
    for je in &bundle.journal_entries {
        if let (Some(id), Some(d), Some(n), Some(ct), Some(ca), Some(ua)) = (
            s(je, "id"),
            s(je, "entry_date"),
            s(je, "nonce"),
            s(je, "ciphertext"),
            s(je, "created_at"),
            s(je, "updated_at"),
        ) {
            conn.execute(
                "INSERT OR REPLACE INTO journal_entries (id, entry_date, nonce, ciphertext, created_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6)",
                params![id, d, n, ct, ca, ua],
            ).ok();
            count += 1;
        }
    }
    for b in &bundle.books {
        if let (Some(k), Some(title), Some(status)) = (s(b, "ol_key"), s(b, "title"), s(b, "status")) {
            conn.execute(
                "INSERT OR REPLACE INTO books (ol_key, title, author, cover_url, pages, current_page, status, started_at, completed_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                params![k, title, s(b, "author"), s(b, "cover_url"), i(b, "pages"), i(b, "current_page").unwrap_or(0), status, s(b, "started_at"), s(b, "completed_at")],
            ).ok();
            count += 1;
        }
    }
    for rl in &bundle.reading_log {
        if let (Some(d), Some(k)) = (s(rl, "read_date"), s(rl, "ol_key")) {
            conn.execute(
                "INSERT OR IGNORE INTO reading_log (read_date, ol_key) VALUES (?1,?2)",
                params![d, k],
            ).ok();
        }
    }
    for wr in &bundle.weekly_reviews {
        if let (Some(ws), Some(sj), Some(ca)) = (s(wr, "week_start"), s(wr, "stats_json"), s(wr, "created_at")) {
            conn.execute(
                "INSERT OR REPLACE INTO weekly_reviews (week_start, stats_json, review_json, created_at) VALUES (?1,?2,?3,?4)",
                params![ws, sj, s(wr, "review_json"), ca],
            ).ok();
        }
    }
    for st in &bundle.settings {
        if let (Some(k), Some(v)) = (s(st, "key"), s(st, "value")) {
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1,?2)",
                params![k, v],
            ).ok();
        }
    }
    Ok(count)
}
