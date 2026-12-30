use crate::db::{get_setting, set_setting};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DsaStats {
    pub username: String,
    pub profile_url: String,
    pub total_solved: i64,
    pub easy_solved: i64,
    pub medium_solved: i64,
    pub hard_solved: i64,
    pub ranking: Option<i64>,
    pub streak: i64,
    pub total_active_days: i64,
    pub fetched_at: String,
    pub cached_offline: bool,
}

/// Extracts a clean LeetCode username from `https://leetcode.com/u/user/`,
/// `https://leetcode.com/user/`, or bare `user`.
pub fn parse_leetcode_username(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Please paste a LeetCode profile URL or username.".to_string());
    }
    let without_proto = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let path = without_proto
        .strip_prefix("www.leetcode.com/")
        .or_else(|| without_proto.strip_prefix("leetcode.com/"))
        .unwrap_or(without_proto);
    let path = path.strip_prefix("u/").unwrap_or(path);
    let username = path.split('/').next().unwrap_or("").trim();
    if username.is_empty()
        || !username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("That doesn't look like a valid LeetCode profile URL or username.".to_string());
    }
    Ok(username.to_string())
}

pub fn load_cached_dsa(conn: &Connection) -> Option<DsaStats> {
    let raw = get_setting(conn, "leetcode_cache_json")?;
    serde_json::from_str::<DsaStats>(&raw).ok()
}

pub fn save_cached_dsa(conn: &Connection, stats: &DsaStats) -> Result<(), String> {
    set_setting(conn, "leetcode_username", &stats.username)?;
    let json = serde_json::to_string(stats).map_err(|e| e.to_string())?;
    set_setting(conn, "leetcode_cache_json", &json)
}

pub async fn fetch_leetcode_stats(username: &str) -> Result<DsaStats, String> {
    let client = reqwest::Client::builder()
        .user_agent("Planner-2027")
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Network setup error: {e}"))?;

    let query = r#"
    query getUserProfile($username: String!) {
      matchedUser(username: $username) {
        username
        profile {
          ranking
        }
        userCalendar {
          streak
          totalActiveDays
        }
        submitStatsGlobal {
          acSubmissionNum {
            difficulty
            count
          }
        }
      }
    }
    "#;

    let body = serde_json::json!({
        "query": query,
        "variables": { "username": username }
    });

    let resp = client
        .post("https://leetcode.com/graphql")
        .header("Content-Type", "application/json")
        .header("Referer", format!("https://leetcode.com/u/{username}/"))
        .json(&body)
        .send()
        .await
        .map_err(|_| "Could not reach LeetCode right now.".to_string())?;

    if !resp.status().is_success() {
        return Err(format!("LeetCode returned HTTP {}.", resp.status().as_u16()));
    }

    let json: serde_json::Value = resp
        .json()
        .await
        .map_err(|_| "Could not read LeetCode response.".to_string())?;

    let user = &json["data"]["matchedUser"];
    if user.is_null() {
        return Err(format!("LeetCode user '{username}' was not found."));
    }

    let mut total_solved = 0i64;
    let mut easy_solved = 0i64;
    let mut medium_solved = 0i64;
    let mut hard_solved = 0i64;

    if let Some(arr) = user["submitStatsGlobal"]["acSubmissionNum"].as_array() {
        for item in arr {
            let diff = item["difficulty"].as_str().unwrap_or("");
            let cnt = item["count"].as_i64().unwrap_or(0);
            match diff {
                "All" => total_solved = cnt,
                "Easy" => easy_solved = cnt,
                "Medium" => medium_solved = cnt,
                "Hard" => hard_solved = cnt,
                _ => {}
            }
        }
    }

    let ranking = user["profile"]["ranking"].as_i64();
    let streak = user["userCalendar"]["streak"].as_i64().unwrap_or(0);
    let total_active_days = user["userCalendar"]["totalActiveDays"].as_i64().unwrap_or(0);

    Ok(DsaStats {
        username: user["username"].as_str().unwrap_or(username).to_string(),
        profile_url: format!("https://leetcode.com/u/{username}/"),
        total_solved,
        easy_solved,
        medium_solved,
        hard_solved,
        ranking,
        streak,
        total_active_days,
        fetched_at: chrono::Utc::now().to_rfc3339(),
        cached_offline: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_leetcode_urls_and_usernames() {
        assert_eq!(parse_leetcode_username("https://leetcode.com/u/bhavyaa_dev/").unwrap(), "bhavyaa_dev");
        assert_eq!(parse_leetcode_username("https://leetcode.com/harimohan-1").unwrap(), "harimohan-1");
        assert_eq!(parse_leetcode_username("leetcode.com/u/alice").unwrap(), "alice");
        assert_eq!(parse_leetcode_username("bob_codes").unwrap(), "bob_codes");
        assert!(parse_leetcode_username("https://leetcode.com/u/bad user").is_err());
    }
}
