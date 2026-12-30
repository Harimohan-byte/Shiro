use crate::db::{get_setting, set_setting};
use chrono::NaiveDate;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContributionDay {
    pub date: String,
    pub count: i64,
    pub level: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubStats {
    pub username: String,
    pub profile_url: String,
    pub total_contributions: i64,
    pub today_contributions: i64,
    pub current_streak: i64,
    pub longest_streak: i64,
    pub recent_days: Vec<ContributionDay>,
    pub fetched_at: String,
    pub cached_offline: bool,
}

/// Extracts a clean GitHub username from a full URL (`https://github.com/user/...`),
/// `github.com/user`, or bare `user`.
pub fn parse_github_username(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Please paste a GitHub profile URL or username.".to_string());
    }
    let without_proto = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let path = without_proto
        .strip_prefix("www.github.com/")
        .or_else(|| without_proto.strip_prefix("github.com/"))
        .unwrap_or(without_proto);
    let username = path.split('/').next().unwrap_or("").trim();
    if username.is_empty()
        || !username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err("That doesn't look like a valid GitHub profile URL or username.".to_string());
    }
    Ok(username.to_string())
}

/// Computes total, today, current streak, and longest streak from sorted `ContributionDay` list.
pub fn summarize_days(days: &[ContributionDay], today: NaiveDate) -> (i64, i64, i64, i64) {
    let total: i64 = days.iter().map(|d| d.count).sum();
    let today_str = today.format("%Y-%m-%d").to_string();
    let today_count = days
        .iter()
        .find(|d| d.date == today_str)
        .map(|d| d.count)
        .unwrap_or(0);

    let mut longest = 0i64;
    let mut run = 0i64;
    for d in days {
        if d.count > 0 {
            run += 1;
            if run > longest {
                longest = run;
            }
        } else {
            run = 0;
        }
    }

    // Current streak: walk backward from today (allow skipping today if count == 0 and yesterday > 0)
    let mut current = 0i64;
    let mut started = false;
    for d in days.iter().rev() {
        if let Ok(parsed) = NaiveDate::parse_from_str(&d.date, "%Y-%m-%d") {
            if parsed > today {
                continue;
            }
        }
        if !started {
            if d.count > 0 {
                started = true;
                current += 1;
            } else if d.date == today_str {
                continue;
            } else {
                break;
            }
        } else if d.count > 0 {
            current += 1;
        } else {
            break;
        }
    }

    (total, today_count, current, longest)
}

fn parse_contributions_html(html: &str) -> Vec<ContributionDay> {
    let mut by_date: std::collections::BTreeMap<String, ContributionDay> =
        std::collections::BTreeMap::new();

    // Parse table cells containing `data-date="YYYY-MM-DD"` and `data-level="0..4"`
    for chunk in html.split("data-date=\"").skip(1) {
        let Some(date_end) = chunk.find('"') else {
            continue;
        };
        let date = chunk[..date_end].to_string();
        if date.len() != 10 {
            continue;
        }
        let window = &chunk[..chunk.len().min(320)];
        let level = window
            .split("data-level=\"")
            .nth(1)
            .and_then(|s| s.chars().next())
            .and_then(|c| c.to_digit(10))
            .map(|d| d as i32)
            .unwrap_or(0);
        by_date.insert(
            date.clone(),
            ContributionDay {
                date,
                count: if level > 0 { level as i64 } else { 0 },
                level,
            },
        );
    }

    // Parse exact counts from `<tool-tip ... for="contribution-day-component-...">N contributions on ...`
    for tip in html.split("<tool-tip").skip(1) {
        let Some(for_part) = tip.split("for=\"").nth(1) else {
            continue;
        };
        let Some(for_end) = for_part.find('"') else {
            continue;
        };
        let elem_id = &for_part[..for_end];
        let Some(gt) = tip.find('>') else {
            continue;
        };
        let Some(end) = tip[gt + 1..].find("</tool-tip>") else {
            continue;
        };
        let text = tip[gt + 1..gt + 1 + end].trim();
        let exact_count: Option<i64> = if text.starts_with("No contributions") {
            Some(0)
        } else {
            text.split_whitespace().next().and_then(|w| w.parse::<i64>().ok())
        };
        if let Some(cnt) = exact_count {
            // Find matching element id in html to extract its data-date
            let needle = format!("id=\"{elem_id}\"");
            if let Some(pos) = html.find(&needle) {
                let start = pos.saturating_sub(140);
                let end_slice = (pos + 220).min(html.len());
                let slice = &html[start..end_slice];
                if let Some(dd) = slice.split("data-date=\"").nth(1) {
                    if let Some(dend) = dd.find('"') {
                        let date_key = &dd[..dend];
                        if let Some(entry) = by_date.get_mut(date_key) {
                            entry.count = cnt;
                        }
                    }
                }
            }
        }
    }

    by_date.into_values().collect()
}

pub fn load_cached_stats(conn: &Connection) -> Option<GitHubStats> {
    let raw = get_setting(conn, "github_cache_json")?;
    serde_json::from_str::<GitHubStats>(&raw).ok()
}

pub async fn fetch_github_stats(username: &str) -> Result<GitHubStats, String> {
    let url = format!("https://github.com/users/{username}/contributions");
    let client = reqwest::Client::builder()
        .user_agent("Planner-2027")
        .timeout(std::time::Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Network setup error: {e}"))?;

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|_| "Could not reach GitHub right now.".to_string())?;
    if resp.status().as_u16() == 404 {
        return Err(format!("GitHub user '{username}' was not found."));
    }
    if !resp.status().is_success() {
        return Err(format!("GitHub returned HTTP {}.", resp.status().as_u16()));
    }

    let html = resp
        .text()
        .await
        .map_err(|_| "Could not read GitHub response.".to_string())?;
    let all_days = parse_contributions_html(&html);
    if all_days.is_empty() {
        return Err("No contribution graph data found for this user.".to_string());
    }

    let today = chrono::Utc::now()
        .with_timezone(&chrono_tz::Asia::Kolkata)
        .date_naive();
    let (total, today_count, current, longest) = summarize_days(&all_days, today);

    // Keep last 84 days (12 weeks) for the compact heatmap
    let skip = all_days.len().saturating_sub(84);
    let recent_days = all_days[skip..].to_vec();

    Ok(GitHubStats {
        username: username.to_string(),
        profile_url: format!("https://github.com/{username}"),
        total_contributions: total,
        today_contributions: today_count,
        current_streak: current,
        longest_streak: longest,
        recent_days,
        fetched_at: chrono::Utc::now().to_rfc3339(),
        cached_offline: false,
    })
}

pub fn save_cached_stats(conn: &Connection, stats: &GitHubStats) -> Result<(), String> {
    set_setting(conn, "github_username", &stats.username)?;
    let json = serde_json::to_string(stats).map_err(|e| e.to_string())?;
    set_setting(conn, "github_cache_json", &json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_github_urls_and_bare_usernames() {
        assert_eq!(parse_github_username("https://github.com/Harimohan-byte").unwrap(), "Harimohan-byte");
        assert_eq!(parse_github_username("https://github.com/octocat/").unwrap(), "octocat");
        assert_eq!(parse_github_username("github.com/bhavyaa12").unwrap(), "bhavyaa12");
        assert_eq!(parse_github_username("octocat").unwrap(), "octocat");
        assert!(parse_github_username("https://example.com/bad user").is_err());
    }

    #[test]
    fn computes_streaks_accurately() {
        let days = vec![
            ContributionDay { date: "2026-12-25".into(), count: 2, level: 1 },
            ContributionDay { date: "2026-12-26".into(), count: 5, level: 2 },
            ContributionDay { date: "2026-12-27".into(), count: 0, level: 0 },
            ContributionDay { date: "2026-12-28".into(), count: 1, level: 1 },
            ContributionDay { date: "2026-12-29".into(), count: 3, level: 2 },
        ];
        let today = NaiveDate::from_ymd_opt(2026, 12, 29).unwrap();
        let (total, today_c, current, longest) = summarize_days(&days, today);
        assert_eq!(total, 11);
        assert_eq!(today_c, 3);
        assert_eq!(current, 2);
        assert_eq!(longest, 2);
    }
}
