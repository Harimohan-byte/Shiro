import { z } from 'zod';

export const TaskSectionSchema = z.enum(['college', 'self_study', 'everyday']);
export type TaskSection = z.infer<typeof TaskSectionSchema>;

export const TaskRecordSchema = z.object({
  id: z.string(),
  section: TaskSectionSchema,
  title: z.string(),
  subject: z.string().nullable().optional(),
  due_at: z.string().nullable().optional(),
  status: z.enum(['open', 'done']),
  source: z.enum(['typed', 'voice', 'manual']),
  created_at: z.string(),
  completed_at: z.string().nullable().optional(),
  last_reminded_at: z.string().nullable().optional(),
  due_badge: z.enum(['overdue', 'today', 'tomorrow']).nullable().optional(),
});
export type TaskRecord = z.infer<typeof TaskRecordSchema>;

export const ApiKeyStatusSchema = z.object({
  has_gemini_key: z.boolean(),
  has_elevenlabs_key: z.boolean(),
  gemini_model: z.string(),
  status_line: z.string(),
});
export type ApiKeyStatus = z.infer<typeof ApiKeyStatusSchema>;

export const HariTaskCandidateSchema = z.object({
  section: TaskSectionSchema,
  title: z.string().min(1),
  subject: z.string().nullable().optional(),
  due_date: z.string().nullable().optional(),
  due_time: z.string().nullable().optional(),
});
export type HariTaskCandidate = z.infer<typeof HariTaskCandidateSchema>;

export const ExternalTargetSchema = z.object({
  target: z.enum(['claude', 'chatgpt', 'antigravity']),
  prompt: z.string().nullable().optional(),
});
export type ExternalTarget = z.infer<typeof ExternalTargetSchema>;

export const HariResponseSchema = z.object({
  intent: z.enum(['add_task', 'open_external', 'chat', 'needs_clarification', 'unsupported']),
  transcript: z.string().nullable().optional(),
  tasks: z.array(HariTaskCandidateSchema).default([]),
  external: ExternalTargetSchema.nullable().optional(),
  question: z.string().nullable().optional(),
  error_kind: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
});
export type HariResponse = z.infer<typeof HariResponseSchema>;

export interface SleepLogEntry {
  wake_date: string;
  minutes: number;
  updated_at: string;
}

export interface JournalStatus {
  has_password: boolean;
  is_unlocked: boolean;
  entry_count: number;
}

export interface JournalEntryDecrypted {
  id: string;
  entry_date: string;
  text: string;
  created_at: string;
  updated_at: string;
}

export interface BookRecord {
  ol_key: string;
  title: string;
  author?: string | null;
  cover_url?: string | null;
  pages?: number | null;
  current_page: number;
  status: 'suggested' | 'reading' | 'completed' | 'skipped';
  started_at?: string | null;
  completed_at?: string | null;
}

export interface ReadingState {
  active_book?: BookRecord | null;
  suggestions: BookRecord[];
  completed_books: BookRecord[];
  read_today: boolean;
  reading_days_this_week: number;
  genres: string[];
  offline_fallback: boolean;
}

export interface WeeklyStats {
  week_start: string;
  week_end: string;
  college_done_on_time: number;
  college_done_late: number;
  college_missed: number;
  self_study_done_on_time: number;
  self_study_done_late: number;
  self_study_missed: number;
  completed_titles: string[];
  missed_titles: string[];
  reading_days: number;
  active_book_title?: string | null;
  active_book_progress_pct?: number | null;
}

export interface WeeklyReviewContent {
  rating: number;
  headline: string;
  praised: string[];
  improve: string[];
  book_note: string;
}

export interface WeeklyReviewRecord {
  week_start: string;
  stats: WeeklyStats;
  review?: WeeklyReviewContent | null;
  created_at: string;
}

export interface VoicePhraseInfo {
  id: string;
  text: string;
  cached: boolean;
}

export interface TimetableSlot {
  day: string;
  slot_index: number;
  start_time: string;
  end_time: string;
  subject: string;
  room?: string | null;
  teacher?: string | null;
  is_lunch: boolean;
}

export interface SemesterGrade {
  semester: number;
  cgpa?: number | null;
  completed: boolean;
}

export interface TimetableState {
  has_timetable: boolean;
  course: string;
  semester: number;
  current_cgpa?: number | null;
  grades: SemesterGrade[];
  display_day: string;
  display_label: string;
  is_next_day: boolean;
  day_slots: TimetableSlot[];
  all_slots: TimetableSlot[];
}

export interface ContributionDay {
  date: string;
  count: number;
  level: number;
}

export interface GitHubStats {
  username: string;
  profile_url: string;
  total_contributions: number;
  today_contributions: number;
  current_streak: number;
  longest_streak: number;
  recent_days: ContributionDay[];
  fetched_at: string;
  cached_offline: boolean;
}

export interface CycleState {
  enabled: boolean;
  last_start_date?: string | null;
  cycle_length_days: number;
  period_length_days: number;
  next_start_date?: string | null;
  days_until_next?: number | null;
  cycle_day?: number | null;
  phase?: string | null;
  has_update: boolean;
}

export interface DsaStats {
  username: string;
  profile_url: string;
  total_solved: number;
  easy_solved: number;
  medium_solved: number;
  hard_solved: number;
  ranking?: number | null;
  streak: number;
  total_active_days: number;
  fetched_at: string;
  cached_offline: boolean;
}

export interface ExerciseState {
  done_today: boolean;
  streak: number;
  total_days: number;
}

export interface CodeforcesStats {
  handle: string;
  profile_url: string;
  rating?: number | null;
  max_rating?: number | null;
  rank?: string | null;
  max_rank?: string | null;
  solved_count: number;
  fetched_at: string;
  cached_offline: boolean;
}

export interface StudyBook {
  id: string;
  subject: string;
  color: string;
  chunk_count: number;
  created_at: string;
}

export interface StudyChunk {
  id: string;
  book_id: string;
  book_subject: string;
  heading: string;
  content: string;
}
