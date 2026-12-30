use crate::tasks::{now_ist_date, now_utc_iso};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chacha20poly1305::{
    aead::{Aead, KeyInit},
    XChaCha20Poly1305, XNonce,
};
use rand::RngCore;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use uuid::Uuid;

const VERIFIER_PLAINTEXT: &[u8] = b"planner-2027-journal-verified-v1";
const KDF_M_COST: u32 = 19_456; // 19 MiB OWASP Argon2id baseline
const KDF_T_COST: u32 = 2;
const KDF_P_COST: u32 = 1;

pub struct JournalSession(pub Mutex<Option<[u8; 32]>>);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalStatus {
    pub has_password: bool,
    pub is_unlocked: bool,
    pub entry_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JournalEntryDecrypted {
    pub id: String,
    pub entry_date: String,
    pub text: String,
    pub created_at: String,
    pub updated_at: String,
}

fn derive_key(password: &str, salt: &[u8]) -> Result<[u8; 32], String> {
    let params = Params::new(KDF_M_COST, KDF_T_COST, KDF_P_COST, Some(32))
        .map_err(|e| format!("Argon2 params error: {e}"))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; 32];
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| format!("Key derivation failed: {e}"))?;
    Ok(key)
}

fn encrypt_bytes(key: &[u8; 32], plaintext: &[u8]) -> Result<(String, String), String> {
    let cipher = XChaCha20Poly1305::new(key.into());
    let mut nonce_bytes = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut nonce_bytes);
    let nonce = XNonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext)
        .map_err(|_| "Encryption failed.".to_string())?;
    Ok((B64.encode(nonce_bytes), B64.encode(ciphertext)))
}

fn decrypt_bytes(key: &[u8; 32], nonce_b64: &str, ct_b64: &str) -> Result<Vec<u8>, String> {
    let nonce_bytes = B64
        .decode(nonce_b64)
        .map_err(|_| "Corrupted nonce.".to_string())?;
    if nonce_bytes.len() != 24 {
        return Err("Invalid nonce length.".to_string());
    }
    let ciphertext = B64
        .decode(ct_b64)
        .map_err(|_| "Corrupted ciphertext.".to_string())?;
    let cipher = XChaCha20Poly1305::new(key.into());
    let nonce = XNonce::from_slice(&nonce_bytes);
    cipher
        .decrypt(nonce, ciphertext.as_ref())
        .map_err(|_| "Incorrect password or corrupted journal entry.".to_string())
}

pub fn get_status(conn: &Connection, session: &JournalSession) -> Result<JournalStatus, String> {
    let has_password: bool = conn
        .query_row("SELECT COUNT(*) FROM journal_meta WHERE id = 1", [], |row| {
            row.get::<_, i64>(0)
        })
        .unwrap_or(0)
        > 0;
    let entry_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM journal_entries", [], |row| row.get(0))
        .unwrap_or(0);
    let is_unlocked = session.0.lock().map(|g| g.is_some()).unwrap_or(false);
    Ok(JournalStatus {
        has_password,
        is_unlocked,
        entry_count,
    })
}

pub fn setup_password(
    conn: &Connection,
    session: &JournalSession,
    password: &str,
) -> Result<(), String> {
    if password.chars().count() < 4 {
        return Err("Password must be at least 4 characters.".to_string());
    }
    let exists: i64 = conn
        .query_row("SELECT COUNT(*) FROM journal_meta WHERE id = 1", [], |row| {
            row.get(0)
        })
        .unwrap_or(0);
    if exists > 0 {
        return Err("Journal password is already set.".to_string());
    }

    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    let key = derive_key(password, &salt)?;
    let (v_nonce, v_ct) = encrypt_bytes(&key, VERIFIER_PLAINTEXT)?;
    let verifier = format!("{v_nonce}:{v_ct}");
    let kdf_params = format!("argon2id:m={KDF_M_COST},t={KDF_T_COST},p={KDF_P_COST}");

    conn.execute(
        "INSERT INTO journal_meta (id, salt, kdf_params, verifier) VALUES (1, ?1, ?2, ?3)",
        params![B64.encode(salt), kdf_params, verifier],
    )
    .map_err(|e| format!("Failed saving journal metadata: {e}"))?;

    if let Ok(mut guard) = session.0.lock() {
        *guard = Some(key);
    }
    Ok(())
}

pub fn unlock(conn: &Connection, session: &JournalSession, password: &str) -> Result<bool, String> {
    let (salt_b64, verifier): (String, String) = conn
        .query_row(
            "SELECT salt, verifier FROM journal_meta WHERE id = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|_| "No journal password set yet.".to_string())?;

    let salt = B64
        .decode(salt_b64)
        .map_err(|_| "Corrupted journal salt.".to_string())?;
    let (v_nonce, v_ct) = verifier
        .split_once(':')
        .ok_or_else(|| "Corrupted journal verifier.".to_string())?;
    let key = derive_key(password, &salt)?;
    match decrypt_bytes(&key, v_nonce, v_ct) {
        Ok(plain) if plain == VERIFIER_PLAINTEXT => {
            if let Ok(mut guard) = session.0.lock() {
                *guard = Some(key);
            }
            Ok(true)
        }
        _ => Ok(false),
    }
}

pub fn lock(session: &JournalSession) {
    if let Ok(mut guard) = session.0.lock() {
        if let Some(mut key) = guard.take() {
            key.fill(0);
        }
    }
}

fn require_key(session: &JournalSession) -> Result<[u8; 32], String> {
    session
        .0
        .lock()
        .ok()
        .and_then(|g| *g)
        .ok_or_else(|| "Journal is locked.".to_string())
}

pub fn list_entries(
    conn: &Connection,
    session: &JournalSession,
) -> Result<Vec<JournalEntryDecrypted>, String> {
    let key = require_key(session)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, entry_date, nonce, ciphertext, created_at, updated_at
             FROM journal_entries
             ORDER BY entry_date DESC, updated_at DESC",
        )
        .map_err(|e| format!("Failed querying journal entries: {e}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })
        .map_err(|e| format!("Row map error: {e}"))?;

    let mut out = Vec::new();
    for r in rows {
        let (id, entry_date, nonce, ct, created_at, updated_at) =
            r.map_err(|e| format!("Journal row error: {e}"))?;
        let plain = decrypt_bytes(&key, &nonce, &ct)?;
        let text = String::from_utf8(plain).map_err(|_| "Invalid UTF-8 in entry.".to_string())?;
        out.push(JournalEntryDecrypted {
            id,
            entry_date,
            text,
            created_at,
            updated_at,
        });
    }
    Ok(out)
}

pub fn save_entry(
    conn: &Connection,
    session: &JournalSession,
    id: Option<String>,
    entry_date: Option<String>,
    text: &str,
) -> Result<JournalEntryDecrypted, String> {
    let key = require_key(session)?;
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Journal entry cannot be empty.".to_string());
    }
    let (nonce, ciphertext) = encrypt_bytes(&key, trimmed.as_bytes())?;
    let now = now_utc_iso();
    let date = entry_date
        .filter(|d| !d.trim().is_empty())
        .unwrap_or_else(|| now_ist_date().format("%Y-%m-%d").to_string());

    if let Some(existing_id) = id.filter(|s| !s.trim().is_empty()) {
        conn.execute(
            "UPDATE journal_entries SET entry_date = ?1, nonce = ?2, ciphertext = ?3, updated_at = ?4
             WHERE id = ?5",
            params![date, nonce, ciphertext, now, existing_id],
        )
        .map_err(|e| format!("Failed updating entry: {e}"))?;
        let created_at: String = conn
            .query_row(
                "SELECT created_at FROM journal_entries WHERE id = ?1",
                params![existing_id],
                |row| row.get(0),
            )
            .unwrap_or_else(|_| now.clone());
        Ok(JournalEntryDecrypted {
            id: existing_id,
            entry_date: date,
            text: trimmed.to_string(),
            created_at,
            updated_at: now,
        })
    } else {
        let new_id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO journal_entries (id, entry_date, nonce, ciphertext, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![new_id, date, nonce, ciphertext, now, now],
        )
        .map_err(|e| format!("Failed saving entry: {e}"))?;
        Ok(JournalEntryDecrypted {
            id: new_id,
            entry_date: date,
            text: trimmed.to_string(),
            created_at: now.clone(),
            updated_at: now,
        })
    }
}

pub fn delete_entry(
    conn: &Connection,
    session: &JournalSession,
    id: &str,
) -> Result<(), String> {
    let _ = require_key(session)?;
    conn.execute("DELETE FROM journal_entries WHERE id = ?1", params![id])
        .map_err(|e| format!("Failed deleting entry: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_memory_db;

    #[test]
    fn journal_encrypts_at_rest_and_rejects_wrong_password() {
        let conn = init_memory_db();
        let session = JournalSession(Mutex::new(None));
        let throwaway_pw = "test-throwaway-pass-1";
        let secret_note = "Secret latte thought that must never appear plaintext";

        setup_password(&conn, &session, throwaway_pw).unwrap();
        let saved = save_entry(&conn, &session, None, Some("2026-12-29".into()), secret_note).unwrap();

        // Check raw DB row has no readable text
        let raw_ct: String = conn
            .query_row(
                "SELECT ciphertext FROM journal_entries WHERE id = ?1",
                params![saved.id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(!raw_ct.contains("Secret latte"));
        assert!(!raw_ct.contains("plaintext"));

        // Lock and try wrong password
        lock(&session);
        assert!(!unlock(&conn, &session, "wrong-throwaway").unwrap());
        assert!(list_entries(&conn, &session).is_err());

        // Unlock with right password and verify round-trip
        assert!(unlock(&conn, &session, throwaway_pw).unwrap());
        let list = list_entries(&conn, &session).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].text, secret_note);
    }
}
