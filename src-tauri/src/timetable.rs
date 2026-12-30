use crate::tasks::now_utc_iso;
use chrono::{DateTime, Datelike, Timelike, Utc, Weekday};
use chrono_tz::Asia::Kolkata;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub const TIME_SLOTS: &[(&str, &str, bool)] = &[
    ("09:00", "10:00", false),
    ("10:00", "11:00", false),
    ("11:00", "12:00", false),
    ("12:00", "13:00", false),
    ("13:00", "14:00", true), // Lunch break
    ("14:00", "15:00", false),
    ("15:00", "16:00", false),
    ("16:00", "17:00", false),
    ("17:00", "18:00", false),
];

pub const DAYS: &[&str] = &["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimetableSlot {
    pub day: String,
    pub slot_index: i32,
    pub start_time: String,
    pub end_time: String,
    pub subject: String,
    pub room: Option<String>,
    pub teacher: Option<String>,
    pub is_lunch: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemesterGrade {
    pub semester: i32,
    pub cgpa: Option<f64>,
    pub completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimetableState {
    pub has_timetable: bool,
    pub course: String,
    pub semester: i32,
    pub current_cgpa: Option<f64>,
    pub grades: Vec<SemesterGrade>,
    pub display_day: String,
    pub display_label: String, // "Today · Wednesday" or "Tomorrow · Thursday"
    pub is_next_day: bool,
    pub day_slots: Vec<TimetableSlot>,
    pub all_slots: Vec<TimetableSlot>,
}

#[derive(Debug, Deserialize)]
struct ImportPayload {
    course: Option<String>,
    semester: Option<i32>,
    days: serde_json::Map<String, serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct RawImportSlot {
    start_time: Option<String>,
    start: Option<String>,
    subject: Option<String>,
    room: Option<String>,
    teacher: Option<String>,
}

fn normalize_day_name(raw: &str) -> Option<&'static str> {
    match raw.trim().to_lowercase().as_str() {
        "mon" | "monday" => Some("Monday"),
        "tue" | "tues" | "tuesday" => Some("Tuesday"),
        "wed" | "wednesday" => Some("Wednesday"),
        "thu" | "thur" | "thurs" | "thursday" => Some("Thursday"),
        "fri" | "friday" => Some("Friday"),
        "sat" | "saturday" => Some("Saturday"),
        _ => None,
    }
}

fn find_slot_index_by_start(start_raw: &str) -> Option<usize> {
    let cleaned = start_raw.trim().to_uppercase();
    // Accept "09:00", "9:00", "09:00 AM", "14:00", "2:00 PM", etc.
    let hour: u32 = if let Some(h_str) = cleaned.split(':').next() {
        let digits: String = h_str.chars().filter(|c| c.is_ascii_digit()).collect();
        let mut h = digits.parse::<u32>().ok()?;
        if cleaned.contains("PM") && h < 12 {
            h += 12;
        }
        if cleaned.contains("AM") && h == 12 {
            h = 0;
        }
        h
    } else {
        return None;
    };
    let hh = format!("{hour:02}:00");
    TIME_SLOTS.iter().position(|(s, _, _)| *s == hh)
}

fn ensure_default_slots_for_day(conn: &Connection, day: &str) -> Result<(), String> {
    for (idx, (start, end, is_lunch)) in TIME_SLOTS.iter().enumerate() {
        let subject = if *is_lunch { "Lunch Break" } else { "" };
        conn.execute(
            "INSERT OR IGNORE INTO timetable_slots (day, slot_index, start_time, end_time, subject, room, teacher, is_lunch)
             VALUES (?1, ?2, ?3, ?4, ?5, NULL, NULL, ?6)",
            params![day, idx as i32, *start, *end, subject, *is_lunch as i32],
        )
        .map_err(|e| format!("Failed creating slot: {e}"))?;
    }
    Ok(())
}

pub fn pick_display_day(now_utc: DateTime<Utc>, has_saturday: bool) -> (String, String, bool) {
    let ist = now_utc.with_timezone(&Kolkata);
    let is_evening = ist.hour() >= 18;
    let target_wd = if is_evening {
        ist.weekday().succ()
    } else {
        ist.weekday()
    };

    let (day_name, label_prefix) = match target_wd {
        Weekday::Mon => ("Monday", if is_evening { "Tomorrow" } else { "Today" }),
        Weekday::Tue => ("Tuesday", if is_evening { "Tomorrow" } else { "Today" }),
        Weekday::Wed => ("Wednesday", if is_evening { "Tomorrow" } else { "Today" }),
        Weekday::Thu => ("Thursday", if is_evening { "Tomorrow" } else { "Today" }),
        Weekday::Fri => ("Friday", if is_evening { "Tomorrow" } else { "Today" }),
        Weekday::Sat => {
            if has_saturday {
                ("Saturday", if is_evening { "Tomorrow" } else { "Today" })
            } else {
                ("Monday", "Next class")
            }
        }
        Weekday::Sun => ("Monday", "Next class"),
    };

    (
        day_name.to_string(),
        format!("{label_prefix} · {day_name}"),
        is_evening || matches!(target_wd, Weekday::Sun) || (target_wd == Weekday::Sat && !has_saturday),
    )
}

pub fn get_state_at(conn: &Connection, now_utc: DateTime<Utc>) -> Result<TimetableState, String> {
    let (course, semester): (String, i32) = conn
        .query_row(
            "SELECT course, semester FROM timetable_meta WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or_else(|_| ("CSE".to_string(), 4));

    let mut g_stmt = conn
        .prepare("SELECT semester, cgpa, completed FROM semester_grades ORDER BY semester ASC")
        .map_err(|e| e.to_string())?;
    let grades: Vec<SemesterGrade> = g_stmt
        .query_map([], |r| {
            Ok(SemesterGrade {
                semester: r.get(0)?,
                cgpa: r.get(1)?,
                completed: r.get::<_, i32>(2)? != 0,
            })
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    let graded_vals: Vec<f64> = grades.iter().filter_map(|g| g.cgpa).collect();
    let current_cgpa = if graded_vals.is_empty() {
        None
    } else {
        let sum: f64 = graded_vals.iter().sum();
        Some(((sum / graded_vals.len() as f64) * 100.0).round() / 100.0)
    };

    let mut s_stmt = conn
        .prepare(
            "SELECT day, slot_index, start_time, end_time, subject, room, teacher, is_lunch
             FROM timetable_slots ORDER BY day ASC, slot_index ASC",
        )
        .map_err(|e| e.to_string())?;
    let all_slots: Vec<TimetableSlot> = s_stmt
        .query_map([], |r| {
            Ok(TimetableSlot {
                day: r.get(0)?,
                slot_index: r.get(1)?,
                start_time: r.get(2)?,
                end_time: r.get(3)?,
                subject: r.get(4)?,
                room: r.get(5)?,
                teacher: r.get(6)?,
                is_lunch: r.get::<_, i32>(7)? != 0,
            })
        })
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    let has_timetable = all_slots.iter().any(|s| !s.is_lunch && !s.subject.trim().is_empty());
    let has_saturday = all_slots
        .iter()
        .any(|s| s.day == "Saturday" && !s.is_lunch && !s.subject.trim().is_empty());

    let (display_day, display_label, is_next_day) = pick_display_day(now_utc, has_saturday);
    let mut day_slots: Vec<TimetableSlot> = all_slots
        .iter()
        .filter(|s| s.day == display_day)
        .cloned()
        .collect();

    // Always ensure the 9 AM - 6 PM + Lunch grid is returned if empty
    if day_slots.is_empty() {
        for (idx, (start, end, is_lunch)) in TIME_SLOTS.iter().enumerate() {
            day_slots.push(TimetableSlot {
                day: display_day.clone(),
                slot_index: idx as i32,
                start_time: (*start).to_string(),
                end_time: (*end).to_string(),
                subject: if *is_lunch { "Lunch Break".to_string() } else { String::new() },
                room: None,
                teacher: None,
                is_lunch: *is_lunch,
            });
        }
    }

    Ok(TimetableState {
        has_timetable,
        course,
        semester,
        current_cgpa,
        grades,
        display_day,
        display_label,
        is_next_day,
        day_slots,
        all_slots,
    })
}

pub fn import_json(conn: &Connection, raw_json: &str) -> Result<TimetableState, String> {
    let trimmed = raw_json.trim();
    // Allow pasting inside ```json ... ``` fences from ChatGPT/Gemini
    let cleaned = trimmed
        .strip_prefix("```json")
        .or_else(|| trimmed.strip_prefix("```"))
        .map(|s| s.trim_end().strip_suffix("```").unwrap_or(s).trim())
        .unwrap_or(trimmed);

    let payload: ImportPayload = serde_json::from_str(cleaned)
        .map_err(|e| format!("Invalid timetable JSON. Please paste the JSON generated by the prompt. ({e})"))?;

    if let Some(c) = payload.course {
        let cu = c.trim().to_uppercase();
        if matches!(cu.as_str(), "CSE" | "DSAI" | "ECE") {
            conn.execute(
                "UPDATE timetable_meta SET course = ?1, updated_at = ?2 WHERE id = 1",
                params![cu, now_utc_iso()],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    if let Some(sem) = payload.semester {
        if (1..=8).contains(&sem) {
            update_profile(conn, None, Some(sem))?;
        }
    }

    for day in DAYS {
        ensure_default_slots_for_day(conn, day)?;
    }

    for (raw_day, val) in payload.days {
        let Some(day) = normalize_day_name(&raw_day) else {
            continue;
        };
        let Some(arr) = val.as_array() else {
            continue;
        };
        // Reset non-lunch slots for days included in JSON
        conn.execute(
            "UPDATE timetable_slots SET subject = '', room = NULL, teacher = NULL WHERE day = ?1 AND is_lunch = 0",
            params![day],
        )
        .map_err(|e| e.to_string())?;

        for item in arr {
            let Ok(slot) = serde_json::from_value::<RawImportSlot>(item.clone()) else {
                continue;
            };
            let start = slot.start_time.or(slot.start).unwrap_or_default();
            let Some(idx) = find_slot_index_by_start(&start) else {
                continue;
            };
            if TIME_SLOTS[idx].2 {
                continue; // Always keep 1 PM - 2 PM as Lunch Break
            }
            let subject = slot.subject.unwrap_or_default().trim().to_string();
            let room = slot.room.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            let teacher = slot.teacher.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            conn.execute(
                "UPDATE timetable_slots SET subject = ?1, room = ?2, teacher = ?3 WHERE day = ?4 AND slot_index = ?5",
                params![subject, room, teacher, day, idx as i32],
            )
            .map_err(|e| e.to_string())?;
        }
    }

    get_state_at(conn, Utc::now())
}

pub fn update_slot(
    conn: &Connection,
    day: &str,
    slot_index: i32,
    subject: &str,
    room: Option<String>,
    teacher: Option<String>,
) -> Result<TimetableState, String> {
    let norm_day = normalize_day_name(day).ok_or_else(|| "Invalid day name.".to_string())?;
    if !(0..TIME_SLOTS.len() as i32).contains(&slot_index) {
        return Err("Invalid time slot.".to_string());
    }
    ensure_default_slots_for_day(conn, norm_day)?;
    let is_lunch = TIME_SLOTS[slot_index as usize].2;
    let final_subject = if is_lunch {
        "Lunch Break".to_string()
    } else {
        subject.trim().to_string()
    };
    let clean_room = room.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let clean_teacher = teacher.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    conn.execute(
        "UPDATE timetable_slots SET subject = ?1, room = ?2, teacher = ?3 WHERE day = ?4 AND slot_index = ?5",
        params![final_subject, clean_room, clean_teacher, norm_day, slot_index],
    )
    .map_err(|e| format!("Failed updating slot: {e}"))?;

    get_state_at(conn, Utc::now())
}

pub fn update_profile(
    conn: &Connection,
    course: Option<String>,
    semester: Option<i32>,
) -> Result<TimetableState, String> {
    if let Some(c) = course {
        let cu = c.trim().to_uppercase();
        if !matches!(cu.as_str(), "CSE" | "DSAI" | "ECE") {
            return Err("Course must be CSE, DSAI, or ECE.".to_string());
        }
        conn.execute(
            "UPDATE timetable_meta SET course = ?1, updated_at = ?2 WHERE id = 1",
            params![cu, now_utc_iso()],
        )
        .map_err(|e| e.to_string())?;
    }
    if let Some(sem) = semester {
        if !(1..=8).contains(&sem) {
            return Err("Semester must be between 1 and 8.".to_string());
        }
        conn.execute(
            "UPDATE timetable_meta SET semester = ?1, updated_at = ?2 WHERE id = 1",
            params![sem, now_utc_iso()],
        )
        .map_err(|e| e.to_string())?;
        // Mark semesters prior to current (and always 1-3) as completed
        for s in 1..=8 {
            let completed = s <= 3 || s < sem;
            conn.execute(
                "INSERT INTO semester_grades (semester, cgpa, completed) VALUES (?1, NULL, ?2)
                 ON CONFLICT(semester) DO UPDATE SET completed = excluded.completed",
                params![s, completed as i32],
            )
            .ok();
        }
    }
    get_state_at(conn, Utc::now())
}

pub fn save_semester_grade(
    conn: &Connection,
    semester: i32,
    cgpa: Option<f64>,
) -> Result<TimetableState, String> {
    if !(1..=8).contains(&semester) {
        return Err("Semester must be between 1 and 8.".to_string());
    }
    if let Some(val) = cgpa {
        if !(0.0..=10.0).contains(&val) {
            return Err("CGPA must be between 0.0 and 10.0.".to_string());
        }
    }
    conn.execute(
        "UPDATE semester_grades SET cgpa = ?1 WHERE semester = ?2",
        params![cgpa, semester],
    )
    .map_err(|e| format!("Failed saving grade: {e}"))?;

    get_state_at(conn, Utc::now())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_memory_db;
    use chrono::TimeZone;

    #[test]
    fn imports_timetable_json_and_keeps_lunch_break() {
        let conn = init_memory_db();
        let sample = r#"```json
        {
          "course": "DSAI",
          "semester": 4,
          "days": {
            "Monday": [
              { "start_time": "09:00", "subject": "DSA", "room": "LT-1" },
              { "start_time": "13:00", "subject": "Should Be Ignored" },
              { "start_time": "14:00", "subject": "Machine Learning", "room": "Lab-2" }
            ]
          }
        }
        ```"#;
        let state = import_json(&conn, sample).unwrap();
        assert!(state.has_timetable);
        assert_eq!(state.course, "DSAI");
        assert_eq!(state.semester, 4);
        let mon_lunch = state
            .all_slots
            .iter()
            .find(|s| s.day == "Monday" && s.slot_index == 4)
            .unwrap();
        assert!(mon_lunch.is_lunch);
        assert_eq!(mon_lunch.subject, "Lunch Break");
        let mon_2pm = state
            .all_slots
            .iter()
            .find(|s| s.day == "Monday" && s.slot_index == 5)
            .unwrap();
        assert_eq!(mon_2pm.subject, "Machine Learning");
    }

    #[test]
    fn switches_to_next_day_after_6pm_ist() {
        // 13:00 UTC == 18:30 IST on Tuesday 29 Dec 2026 -> should show Wednesday
        let t_eve = Utc.with_ymd_and_hms(2026, 12, 29, 13, 0, 0).unwrap();
        let (day, label, is_next) = pick_display_day(t_eve, false);
        assert_eq!(day, "Wednesday");
        assert!(is_next);
        assert!(label.starts_with("Tomorrow"));

        // 04:00 UTC == 09:30 IST on Tuesday 29 Dec 2026 -> should show Tuesday
        let t_morn = Utc.with_ymd_and_hms(2026, 12, 29, 4, 0, 0).unwrap();
        let (day2, label2, is_next2) = pick_display_day(t_morn, false);
        assert_eq!(day2, "Tuesday");
        assert!(!is_next2);
        assert!(label2.starts_with("Today"));
    }

    #[test]
    fn semesters_1_to_3_completed_and_cgpa_validated() {
        let conn = init_memory_db();
        let s0 = get_state_at(&conn, Utc::now()).unwrap();
        assert!(s0.grades[0].completed && s0.grades[1].completed && s0.grades[2].completed);
        assert!(!s0.grades[3].completed);
        assert!(save_semester_grade(&conn, 1, Some(10.5)).is_err());
        let s1 = save_semester_grade(&conn, 1, Some(8.6)).unwrap();
        let s2 = save_semester_grade(&conn, 2, Some(9.0)).unwrap();
        assert_eq!(s1.current_cgpa, Some(8.6));
        assert_eq!(s2.current_cgpa, Some(8.8));
    }
}
