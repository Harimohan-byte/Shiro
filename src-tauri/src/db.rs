use crate::config::app_data_dir;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct DbState(pub Mutex<Connection>);

pub fn db_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("shiro.db"))
}

pub fn init_db() -> Result<Connection, String> {
    let path = db_path()?;
    let conn =
        Connection::open(&path).map_err(|e| format!("Failed to open SQLite database: {e}"))?;
    conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
        .map_err(|e| format!("Failed to configure SQLite PRAGMAs: {e}"))?;
    run_migrations(&conn)?;
    Ok(conn)
}

#[cfg(test)]
pub fn init_memory_db() -> Connection {
    let conn = Connection::open_in_memory().expect("in-memory sqlite");
    conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
    run_migrations(&conn).expect("migrations");
    conn
}

pub fn run_migrations(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );",
    )
    .map_err(|e| format!("Migration table error: {e}"))?;

    let current_version: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);

    if current_version < 1 {
        conn.execute_batch(
            "BEGIN;

            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                section TEXT NOT NULL CHECK(section IN ('college', 'self_study', 'everyday')),
                title TEXT NOT NULL,
                subject TEXT,
                due_at TEXT,
                status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'done')),
                source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('typed', 'voice', 'manual')),
                created_at TEXT NOT NULL,
                completed_at TEXT,
                last_reminded_at TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_tasks_section_status ON tasks(section, status);
            CREATE INDEX IF NOT EXISTS idx_tasks_due_at ON tasks(due_at);

            CREATE TABLE IF NOT EXISTS sleep_logs (
                wake_date TEXT PRIMARY KEY,
                minutes INTEGER NOT NULL CHECK(minutes >= 0 AND minutes <= 720),
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS journal_meta (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                salt TEXT NOT NULL,
                kdf_params TEXT NOT NULL,
                verifier TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS journal_entries (
                id TEXT PRIMARY KEY,
                entry_date TEXT NOT NULL,
                nonce TEXT NOT NULL,
                ciphertext TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_journal_entries_date ON journal_entries(entry_date);

            CREATE TABLE IF NOT EXISTS books (
                ol_key TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                author TEXT,
                cover_url TEXT,
                pages INTEGER,
                current_page INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'suggested' CHECK(status IN ('suggested', 'reading', 'completed', 'skipped')),
                started_at TEXT,
                completed_at TEXT
            );

            CREATE TABLE IF NOT EXISTS reading_log (
                read_date TEXT NOT NULL,
                ol_key TEXT NOT NULL,
                PRIMARY KEY (read_date, ol_key),
                FOREIGN KEY (ol_key) REFERENCES books(ol_key) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS weekly_reviews (
                week_start TEXT PRIMARY KEY,
                stats_json TEXT NOT NULL,
                review_json TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            INSERT INTO schema_migrations (version) VALUES (1);

            COMMIT;",
        )
        .map_err(|e| format!("Migration v1 failed: {e}"))?;

        seed_default_settings(conn)?;
    }

    if current_version < 2 {
        // Safely widen tasks.section CHECK constraint to allow 'everyday'
        conn.execute_batch(
            "BEGIN;
            CREATE TABLE IF NOT EXISTS tasks_v2 (
                id TEXT PRIMARY KEY,
                section TEXT NOT NULL CHECK(section IN ('college', 'self_study', 'everyday')),
                title TEXT NOT NULL,
                subject TEXT,
                due_at TEXT,
                status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'done')),
                source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('typed', 'voice', 'manual')),
                created_at TEXT NOT NULL,
                completed_at TEXT,
                last_reminded_at TEXT
            );
            INSERT OR IGNORE INTO tasks_v2
                (id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at)
            SELECT id, section, title, subject, due_at, status, source, created_at, completed_at, last_reminded_at
            FROM tasks;
            DROP TABLE tasks;
            ALTER TABLE tasks_v2 RENAME TO tasks;
            CREATE INDEX IF NOT EXISTS idx_tasks_section_status ON tasks(section, status);
            CREATE INDEX IF NOT EXISTS idx_tasks_due_at ON tasks(due_at);
            INSERT INTO schema_migrations (version) VALUES (2);
            COMMIT;",
        )
        .map_err(|e| format!("Migration v2 failed: {e}"))?;
    }

    if current_version < 3 {
        conn.execute_batch(
            "BEGIN;
            CREATE TABLE IF NOT EXISTS timetable_meta (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                course TEXT NOT NULL DEFAULT 'CSE',
                semester INTEGER NOT NULL DEFAULT 4,
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            INSERT OR IGNORE INTO timetable_meta (id, course, semester) VALUES (1, 'CSE', 4);

            CREATE TABLE IF NOT EXISTS timetable_slots (
                day TEXT NOT NULL,
                slot_index INTEGER NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                subject TEXT NOT NULL DEFAULT '',
                room TEXT,
                teacher TEXT,
                is_lunch INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (day, slot_index)
            );

            CREATE TABLE IF NOT EXISTS semester_grades (
                semester INTEGER PRIMARY KEY,
                cgpa REAL,
                completed INTEGER NOT NULL DEFAULT 0
            );
            INSERT OR IGNORE INTO semester_grades (semester, cgpa, completed) VALUES
                (1, NULL, 1),
                (2, NULL, 1),
                (3, NULL, 1),
                (4, NULL, 0),
                (5, NULL, 0),
                (6, NULL, 0),
                (7, NULL, 0),
                (8, NULL, 0);

            INSERT INTO schema_migrations (version) VALUES (3);
            COMMIT;",
        )
        .map_err(|e| format!("Migration v3 failed: {e}"))?;
    }

    if current_version < 4 {
        conn.execute_batch(
            "BEGIN;
            CREATE TABLE IF NOT EXISTS period_logs (
                start_date TEXT PRIMARY KEY
            );
            INSERT OR IGNORE INTO settings (key, value) VALUES
                ('user_gender', 'prefer_not_to_say'),
                ('cycle_length_days', '28'),
                ('period_length_days', '5'),
                ('github_username', ''),
                ('github_cache_json', '');
            INSERT INTO schema_migrations (version) VALUES (4);
            COMMIT;",
        )
        .map_err(|e| format!("Migration v4 failed: {e}"))?;
    }

    if current_version < 5 {
        conn.execute_batch(
            "BEGIN;
            INSERT OR IGNORE INTO settings (key, value) VALUES
                ('leetcode_username', ''),
                ('leetcode_cache_json', '');
            INSERT INTO schema_migrations (version) VALUES (5);
            COMMIT;",
        )
        .map_err(|e| format!("Migration v5 failed: {e}"))?;
    }

    if current_version < 6 {
        conn.execute_batch(
            "BEGIN;
            CREATE TABLE IF NOT EXISTS exercise_logs (
                exercise_date TEXT PRIMARY KEY
            );
            INSERT INTO schema_migrations (version) VALUES (6);
            COMMIT;",
        )
        .map_err(|e| format!("Migration v6 failed: {e}"))?;
    }

    if current_version < 7 {
        conn.execute_batch(
            "BEGIN;
            CREATE TABLE IF NOT EXISTS study_books (
                id TEXT PRIMARY KEY,
                subject TEXT NOT NULL,
                color TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS study_chunks (
                id TEXT PRIMARY KEY,
                book_id TEXT NOT NULL,
                heading TEXT NOT NULL,
                content TEXT NOT NULL,
                FOREIGN KEY (book_id) REFERENCES study_books(id) ON DELETE CASCADE
            );
            CREATE VIRTUAL TABLE IF NOT EXISTS study_chunks_fts USING fts5(
                chunk_id UNINDEXED,
                book_id UNINDEXED,
                book_subject,
                heading,
                content
            );
            INSERT OR IGNORE INTO settings (key, value) VALUES
                ('codeforces_handle', ''),
                ('codeforces_cache_json', '');
            INSERT INTO schema_migrations (version) VALUES (7);
            COMMIT;",
        )
        .map_err(|e| format!("Migration v7 failed: {e}"))?;
    }

    Ok(())
}

fn seed_default_settings(conn: &Connection) -> Result<(), String> {
    let defaults = [
        ("user_name", "Friend"),
        ("birthday", ""),
        ("reminder_day_before", "18:00"),
        ("reminder_same_day", "09:00"),
        ("reminder_reading", "21:00"),
        ("favourite_genres", "[\"fiction\",\"mystery\",\"romance\"]"),
        ("voice_muted", "false"),
        ("welcome_completed", "false"),
        ("ai_calls_today_date", ""),
        ("ai_calls_today_count", "0"),
    ];
    for (k, v) in defaults {
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES (?1, ?2)",
            [k, v],
        )
        .map_err(|e| format!("Failed seeding setting {k}: {e}"))?;
    }
    Ok(())
}

pub fn get_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        [key],
        |row| row.get(0),
    )
    .ok()
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, value],
    )
    .map_err(|e| format!("Failed saving setting {key}: {e}"))?;
    Ok(())
}
