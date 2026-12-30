use crate::tasks::now_utc_iso;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyBook {
    pub id: String,
    pub subject: String,
    pub color: String,
    pub chunk_count: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyChunk {
    pub id: String,
    pub book_id: String,
    pub book_subject: String,
    pub heading: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MineruStatus {
    pub installed: bool,
    pub command: Option<String>,
}

/// Detects whether `mineru-kit` or `mineru` CLI is installed on this machine.
pub fn check_mineru_status() -> MineruStatus {
    for cmd in ["mineru-kit", "mineru"] {
        if let Ok(output) = std::process::Command::new(cmd).arg("--version").output() {
            if output.status.success() {
                return MineruStatus {
                    installed: true,
                    command: Some(cmd.to_string()),
                };
            }
        }
    }
    MineruStatus {
        installed: false,
        command: None,
    }
}

/// Splits Markdown by `#`, `##`, `###` headings and caps each chunk at ~450 words.
pub fn chunk_markdown(markdown: &str) -> Vec<(String, String)> {
    let mut sections: Vec<(String, Vec<String>)> = Vec::new();
    let mut cur_heading = "Overview".to_string();
    let mut cur_lines: Vec<String> = Vec::new();

    for line in markdown.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('#') {
            let level_stripped = trimmed.trim_start_matches('#').trim();
            if !cur_lines.is_empty() {
                sections.push((cur_heading.clone(), std::mem::take(&mut cur_lines)));
            }
            if !level_stripped.is_empty() {
                cur_heading = level_stripped.to_string();
            }
        } else {
            cur_lines.push(line.to_string());
        }
    }
    if !cur_lines.is_empty() {
        sections.push((cur_heading, cur_lines));
    }

    let mut chunks = Vec::new();
    for (heading, lines) in sections {
        let text = lines.join("\n").trim().to_string();
        if text.is_empty() {
            continue;
        }
        let words: Vec<&str> = text.split_whitespace().collect();
        if words.len() <= 450 {
            chunks.push((heading, text));
        } else {
            let mut start = 0usize;
            let mut part = 1usize;
            while start < words.len() {
                let end = (start + 450).min(words.len());
                let slice = words[start..end].join(" ");
                chunks.push((format!("{heading} (part {part})"), slice));
                if end == words.len() {
                    break;
                }
                start += 400; // 50-word overlap for smoother RAG context
                part += 1;
            }
        }
    }

    chunks
}

pub fn list_books(conn: &Connection) -> Result<Vec<StudyBook>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT b.id, b.subject, b.color, b.created_at,
                    (SELECT COUNT(*) FROM study_chunks c WHERE c.book_id = b.id) AS cnt
             FROM study_books b
             ORDER BY b.created_at ASC",
        )
        .map_err(|e| format!("Failed listing study books: {e}"))?;

    let rows = stmt
        .query_map([], |r| {
            Ok(StudyBook {
                id: r.get(0)?,
                subject: r.get(1)?,
                color: r.get(2)?,
                created_at: r.get(3)?,
                chunk_count: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn create_book(conn: &Connection, subject: &str, color: Option<String>) -> Result<StudyBook, String> {
    let clean = subject.trim();
    if clean.is_empty() {
        return Err("Book subject name cannot be empty.".to_string());
    }
    let palette = ["#E87D6A", "#5A96D8", "#58B071", "#D8C764", "#A98CE8", "#8B5E4A"];
    let count: usize = conn
        .query_row("SELECT COUNT(*) FROM study_books", [], |r| r.get::<_, i64>(0))
        .unwrap_or(0) as usize;
    let chosen_color = color
        .filter(|c| !c.trim().is_empty())
        .unwrap_or_else(|| palette[count % palette.len()].to_string());

    let id = Uuid::new_v4().to_string();
    let created_at = now_utc_iso();
    conn.execute(
        "INSERT INTO study_books (id, subject, color, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, clean, chosen_color, created_at],
    )
    .map_err(|e| format!("Failed creating study book: {e}"))?;

    Ok(StudyBook {
        id,
        subject: clean.to_string(),
        color: chosen_color,
        chunk_count: 0,
        created_at,
    })
}

pub fn delete_book(conn: &Connection, book_id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM study_chunks_fts WHERE book_id = ?1", params![book_id])
        .ok();
    conn.execute("DELETE FROM study_chunks WHERE book_id = ?1", params![book_id])
        .ok();
    conn.execute("DELETE FROM study_books WHERE id = ?1", params![book_id])
        .map_err(|e| format!("Failed deleting book: {e}"))?;
    Ok(())
}

pub fn ingest_markdown(conn: &Connection, book_id: &str, markdown: &str) -> Result<usize, String> {
    let subject: String = conn
        .query_row("SELECT subject FROM study_books WHERE id = ?1", params![book_id], |r| r.get(0))
        .map_err(|_| "Study book not found.".to_string())?;
    let chunks = chunk_markdown(markdown);
    if chunks.is_empty() {
        return Err("No readable text found in Markdown content.".to_string());
    }
    let count = chunks.len();
    for (heading, content) in chunks {
        let cid = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO study_chunks (id, book_id, heading, content) VALUES (?1, ?2, ?3, ?4)",
            params![cid, book_id, heading, content],
        )
        .map_err(|e| format!("Failed saving chunk: {e}"))?;
        conn.execute(
            "INSERT INTO study_chunks_fts (chunk_id, book_id, book_subject, heading, content)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![cid, book_id, subject, heading, content],
        )
        .map_err(|e| format!("Failed indexing chunk: {e}"))?;
    }
    Ok(count)
}

pub fn list_book_chunks(conn: &Connection, book_id: &str) -> Result<Vec<StudyChunk>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT c.id, c.book_id, b.subject, c.heading, c.content
             FROM study_chunks c
             JOIN study_books b ON b.id = c.book_id
             WHERE c.book_id = ?1
             ORDER BY c.rowid ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![book_id], |r| {
            Ok(StudyChunk {
                id: r.get(0)?,
                book_id: r.get(1)?,
                book_subject: r.get(2)?,
                heading: r.get(3)?,
                content: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

/// Sanitize natural-language question into safe FTS5 OR terms.
fn build_fts_query(raw: &str) -> String {
    let words: Vec<String> = raw
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 2)
        .map(|w| format!("\"{}\"", w.to_lowercase()))
        .collect();
    words.join(" OR ")
}

/// Returns top 3 matching chunks via SQLite FTS5 BM25 ranking (instant, offline, local RAG).
pub fn search_top_chunks(
    conn: &Connection,
    query: &str,
    book_id: Option<&str>,
    limit: i64,
) -> Result<Vec<StudyChunk>, String> {
    let fts_q = build_fts_query(query);
    if fts_q.is_empty() {
        return Ok(vec![]);
    }

    let sql = if book_id.is_some() {
        "SELECT chunk_id, book_id, book_subject, heading, content
         FROM study_chunks_fts
         WHERE study_chunks_fts MATCH ?1 AND book_id = ?2
         ORDER BY bm25(study_chunks_fts)
         LIMIT ?3"
    } else {
        "SELECT chunk_id, book_id, book_subject, heading, content
         FROM study_chunks_fts
         WHERE study_chunks_fts MATCH ?1
         ORDER BY bm25(study_chunks_fts)
         LIMIT ?2"
    };

    let map_row = |r: &rusqlite::Row<'_>| {
        Ok(StudyChunk {
            id: r.get(0)?,
            book_id: r.get(1)?,
            book_subject: r.get(2)?,
            heading: r.get(3)?,
            content: r.get(4)?,
        })
    };

    let mut stmt = conn.prepare(sql).map_err(|e| format!("RAG search error: {e}"))?;
    let rows = if let Some(bid) = book_id {
        stmt.query_map(params![fts_q, bid, limit], map_row)
    } else {
        stmt.query_map(params![fts_q, limit], map_row)
    }
    .map_err(|e| format!("RAG query failed: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_memory_db;

    #[test]
    fn chunks_markdown_and_retrieves_top_3_via_fts5() {
        let conn = init_memory_db();
        let book = create_book(&conn, "Operating Systems", None).unwrap();
        let md = "\
# Deadlocks
A deadlock happens when processes wait forever for each other's resources.

# Thrashing
Thrashing occurs when a system spends more time paging than executing instructions.

# Scheduling
Round robin scheduling gives every ready process a fixed time quantum.

# Semaphores
Semaphores are integer variables used for synchronization and mutual exclusion.";

        let n = ingest_markdown(&conn, &book.id, md).unwrap();
        assert_eq!(n, 4);

        let hits = search_top_chunks(&conn, "what is thrashing paging", Some(&book.id), 3).unwrap();
        assert!(!hits.is_empty());
        assert_eq!(hits[0].heading, "Thrashing");
        assert!(hits.len() <= 3);
    }
}
