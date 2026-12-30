use crate::db::{get_setting, set_setting};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CodeforcesStats {
    pub handle: String,
    pub profile_url: String,
    pub rating: Option<i64>,
    pub max_rating: Option<i64>,
    pub rank: Option<String>,
    pub max_rank: Option<String>,
    pub solved_count: i64,
    pub fetched_at: String,
    pub cached_offline: bool,
}

pub fn parse_cf_handle(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Please paste a Codeforces profile URL or handle.".to_string());
    }
    let without_proto = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    if without_proto.contains('/')
        && !without_proto.starts_with("codeforces.com/profile/")
        && !without_proto.starts_with("www.codeforces.com/profile/")
    {
        return Err("Please paste a valid Codeforces profile URL or handle.".to_string());
    }
    let path = without_proto
        .strip_prefix("www.codeforces.com/profile/")
        .or_else(|| without_proto.strip_prefix("codeforces.com/profile/"))
        .unwrap_or(without_proto);
    let handle = path.split('/').next().unwrap_or("").trim();
    if handle.is_empty()
        || !handle
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err("That doesn't look like a valid Codeforces handle.".to_string());
    }
    Ok(handle.to_string())
}

pub fn load_cached_cf(conn: &Connection) -> Option<CodeforcesStats> {
    let raw = get_setting(conn, "codeforces_cache_json")?;
    serde_json::from_str::<CodeforcesStats>(&raw).ok()
}

pub fn save_cached_cf(conn: &Connection, stats: &CodeforcesStats) -> Result<(), String> {
    set_setting(conn, "codeforces_handle", &stats.handle)?;
    let json = serde_json::to_string(stats).map_err(|e| e.to_string())?;
    set_setting(conn, "codeforces_cache_json", &json)
}

pub async fn fetch_codeforces_stats(handle: &str) -> Result<CodeforcesStats, String> {
    let client = reqwest::Client::builder()
        .user_agent("Shiro-Planner")
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Network setup error: {e}"))?;

    let info_url = format!("https://codeforces.com/api/user.info?handles={handle}");
    let info_resp = client
        .get(&info_url)
        .send()
        .await
        .map_err(|_| "Could not reach Codeforces right now.".to_string())?;
    if !info_resp.status().is_success() {
        return Err(format!("Codeforces returned HTTP {}.", info_resp.status().as_u16()));
    }
    let info_json: serde_json::Value = info_resp
        .json()
        .await
        .map_err(|_| "Could not read Codeforces profile response.".to_string())?;
    if info_json["status"].as_str() != Some("OK") {
        return Err(format!("Codeforces user '{handle}' was not found."));
    }
    let user = &info_json["result"][0];
    let rating = user["rating"].as_i64();
    let max_rating = user["maxRating"].as_i64();
    let rank = user["rank"].as_str().map(|s| s.to_string());
    let max_rank = user["maxRank"].as_str().map(|s| s.to_string());
    let canonical = user["handle"].as_str().unwrap_or(handle).to_string();

    // Count distinct accepted problems
    let mut solved_set: HashSet<String> = HashSet::new();
    let status_url = format!("https://codeforces.com/api/user.status?handle={canonical}&from=1&count=1000");
    if let Ok(sr) = client.get(&status_url).send().await {
        if sr.status().is_success() {
            if let Ok(sj) = sr.json::<serde_json::Value>().await {
                if let Some(arr) = sj["result"].as_array() {
                    for sub in arr {
                        if sub["verdict"].as_str() == Some("OK") {
                            let cid = sub["problem"]["contestId"].as_i64().unwrap_or(0);
                            let idx = sub["problem"]["index"].as_str().unwrap_or("");
                            let name = sub["problem"]["name"].as_str().unwrap_or("");
                            solved_set.insert(format!("{cid}-{idx}-{name}"));
                        }
                    }
                }
            }
        }
    }

    Ok(CodeforcesStats {
        handle: canonical.clone(),
        profile_url: format!("https://codeforces.com/profile/{canonical}"),
        rating,
        max_rating,
        rank,
        max_rank,
        solved_count: solved_set.len() as i64,
        fetched_at: chrono::Utc::now().to_rfc3339(),
        cached_offline: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cf_urls_and_handles() {
        assert_eq!(parse_cf_handle("https://codeforces.com/profile/tourist").unwrap(), "tourist");
        assert_eq!(parse_cf_handle("codeforces.com/profile/benq/").unwrap(), "benq");
        assert_eq!(parse_cf_handle("harimohan_dev").unwrap(), "harimohan_dev");
        assert!(parse_cf_handle("https://example.com/bad handle").is_err());
    }
}
