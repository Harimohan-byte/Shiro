use crate::db::{get_setting, set_setting};
use crate::tasks::{now_ist_date, now_utc_iso};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

const OPEN_LIBRARY_UA: &str = "Planner-2027 (https://github.com/Harimohan-byte/Planner-2027)";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookRecord {
    pub ol_key: String,
    pub title: String,
    pub author: Option<String>,
    pub cover_url: Option<String>,
    pub pages: Option<i32>,
    pub current_page: i32,
    pub status: String,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReadingState {
    pub active_book: Option<BookRecord>,
    pub suggestions: Vec<BookRecord>,
    pub completed_books: Vec<BookRecord>,
    pub read_today: bool,
    pub reading_days_this_week: i64,
    pub genres: Vec<String>,
    pub offline_fallback: bool,
}

#[derive(Debug, Deserialize)]
struct OlSubjectResponse {
    works: Option<Vec<OlWork>>,
}

#[derive(Debug, Deserialize)]
struct OlWork {
    key: Option<String>,
    title: Option<String>,
    authors: Option<Vec<OlAuthor>>,
    cover_id: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct OlAuthor {
    name: Option<String>,
}

pub fn get_genres(conn: &Connection) -> Vec<String> {
    let raw = get_setting(conn, "favourite_genres")
        .unwrap_or_else(|| "[\"fiction\",\"mystery\",\"romance\"]".to_string());
    serde_json::from_str(&raw).unwrap_or_else(|_| vec!["fiction".to_string()])
}

pub fn set_genres(conn: &Connection, genres: Vec<String>) -> Result<Vec<String>, String> {
    let cleaned: Vec<String> = genres
        .into_iter()
        .map(|g| g.trim().to_lowercase().replace(' ', "_"))
        .filter(|g| !g.is_empty())
        .collect();
    let final_genres = if cleaned.is_empty() {
        vec!["fiction".to_string()]
    } else {
        cleaned
    };
    let json = serde_json::to_string(&final_genres).map_err(|e| e.to_string())?;
    set_setting(conn, "favourite_genres", &json)?;
    Ok(final_genres)
}

fn load_books_by_status(conn: &Connection, status: &str) -> Result<Vec<BookRecord>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT ol_key, title, author, cover_url, pages, current_page, status, started_at, completed_at
             FROM books WHERE status = ?1
             ORDER BY COALESCE(completed_at, started_at, ol_key) DESC",
        )
        .map_err(|e| format!("Failed preparing books query: {e}"))?;

    let rows = stmt
        .query_map(params![status], |row| {
            Ok(BookRecord {
                ol_key: row.get(0)?,
                title: row.get(1)?,
                author: row.get(2)?,
                cover_url: row.get(3)?,
                pages: row.get(4)?,
                current_page: row.get(5)?,
                status: row.get(6)?,
                started_at: row.get(7)?,
                completed_at: row.get(8)?,
            })
        })
        .map_err(|e| format!("Books row error: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| format!("Book read error: {e}"))?);
    }
    Ok(out)
}

pub fn get_reading_state(conn: &Connection) -> Result<ReadingState, String> {
    let active_book = load_books_by_status(conn, "reading")?.into_iter().next();
    let suggestions = load_books_by_status(conn, "suggested")?;
    let completed_books = load_books_by_status(conn, "completed")?;
    let today = now_ist_date().format("%Y-%m-%d").to_string();

    let read_today: bool = if let Some(ref book) = active_book {
        conn.query_row(
            "SELECT COUNT(*) FROM reading_log WHERE read_date = ?1 AND ol_key = ?2",
            params![today, book.ol_key],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
            > 0
    } else {
        false
    };

    let week_start = (now_ist_date() - chrono::Duration::days(6))
        .format("%Y-%m-%d")
        .to_string();
    let reading_days_this_week: i64 = conn
        .query_row(
            "SELECT COUNT(DISTINCT read_date) FROM reading_log WHERE read_date >= ?1",
            params![week_start],
            |r| r.get(0),
        )
        .unwrap_or(0);

    Ok(ReadingState {
        active_book,
        suggestions,
        completed_books,
        read_today,
        reading_days_this_week,
        genres: get_genres(conn),
        offline_fallback: false,
    })
}

pub async fn fetch_open_library_candidates(genres: &[String]) -> Result<Vec<BookRecord>, String> {
    let client = reqwest::Client::builder()
        .user_agent(OPEN_LIBRARY_UA)
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let mut candidates = Vec::new();
    for genre in genres.iter().take(3) {
        let url = format!("https://openlibrary.org/subjects/{genre}.json?limit=10");
        let resp = match client.get(&url).send().await {
            Ok(r) if r.status().is_success() => r,
            _ => continue,
        };
        let parsed: OlSubjectResponse = match resp.json().await {
            Ok(p) => p,
            Err(_) => continue,
        };
        if let Some(works) = parsed.works {
            for w in works {
                let (Some(key), Some(title)) = (w.key, w.title) else {
                    continue;
                };
                let author = w
                    .authors
                    .and_then(|list| list.into_iter().next())
                    .and_then(|a| a.name);
                let cover_url = w
                    .cover_id
                    .map(|id| format!("https://covers.openlibrary.org/b/id/{id}-M.jpg"));
                candidates.push(BookRecord {
                    ol_key: key,
                    title,
                    author,
                    cover_url,
                    pages: Some(300),
                    current_page: 0,
                    status: "suggested".to_string(),
                    started_at: None,
                    completed_at: None,
                });
            }
        }
    }
    Ok(candidates)
}

pub fn save_suggestions(conn: &Connection, candidates: Vec<BookRecord>) -> Result<Vec<BookRecord>, String> {
    // Load excluded keys (completed, skipped, reading) so we never repeat them
    let mut stmt = conn
        .prepare("SELECT ol_key FROM books WHERE status IN ('completed', 'skipped', 'reading')")
        .map_err(|e| e.to_string())?;
    let excluded: std::collections::HashSet<String> = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    // Clear old suggestions
    conn.execute("DELETE FROM books WHERE status = 'suggested'", [])
        .map_err(|e| e.to_string())?;

    let mut chosen = Vec::new();
    for c in candidates {
        if excluded.contains(&c.ol_key) || chosen.iter().any(|x: &BookRecord| x.ol_key == c.ol_key) {
            continue;
        }
        conn.execute(
            "INSERT OR IGNORE INTO books (ol_key, title, author, cover_url, pages, current_page, status)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, 'suggested')",
            params![c.ol_key, c.title, c.author, c.cover_url, c.pages],
        )
        .map_err(|e| e.to_string())?;
        chosen.push(c);
        if chosen.len() >= 3 {
            break;
        }
    }
    Ok(chosen)
}

pub fn choose_book(conn: &Connection, ol_key: &str) -> Result<(), String> {
    let now = now_utc_iso();
    // Move any previously reading book back to skipped only if caller didn't complete it
    conn.execute(
        "UPDATE books SET status = 'suggested' WHERE status = 'reading'",
        [],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE books SET status = 'reading', started_at = COALESCE(started_at, ?1) WHERE ol_key = ?2",
        params![now, ol_key],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn skip_book(conn: &Connection, ol_key: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE books SET status = 'skipped' WHERE ol_key = ?1",
        params![ol_key],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn log_read_today(
    conn: &Connection,
    ol_key: &str,
    current_page: Option<i32>,
    total_pages: Option<i32>,
) -> Result<(), String> {
    let today = now_ist_date().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT OR IGNORE INTO reading_log (read_date, ol_key) VALUES (?1, ?2)",
        params![today, ol_key],
    )
    .map_err(|e| e.to_string())?;
    if let Some(p) = current_page {
        let safe_p = p.max(0);
        conn.execute(
            "UPDATE books SET current_page = ?1 WHERE ol_key = ?2",
            params![safe_p, ol_key],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(tp) = total_pages.filter(|t| *t > 0) {
        conn.execute(
            "UPDATE books SET pages = ?1 WHERE ol_key = ?2",
            params![tp, ol_key],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn complete_book(conn: &Connection, ol_key: &str) -> Result<(), String> {
    let now = now_utc_iso();
    let today = now_ist_date().format("%Y-%m-%d").to_string();
    conn.execute(
        "INSERT OR IGNORE INTO reading_log (read_date, ol_key) VALUES (?1, ?2)",
        params![today, ol_key],
    )
    .ok();
    conn.execute(
        "UPDATE books SET status = 'completed', completed_at = ?1, current_page = COALESCE(pages, current_page) WHERE ol_key = ?2",
        params![now, ol_key],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}
