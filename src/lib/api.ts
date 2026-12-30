import { invoke } from '@tauri-apps/api/core';
import {
  ApiKeyStatus,
  ApiKeyStatusSchema,
  CodeforcesStats,
  CycleState,
  DsaStats,
  ExerciseState,
  GitHubStats,
  HariResponse,
  HariResponseSchema,
  JournalEntryDecrypted,
  JournalStatus,
  ReadingState,
  SleepLogEntry,
  StudyBook,
  StudyChunk,
  TaskRecord,
  TaskSection,
  TimetableState,
  VoicePhraseInfo,
  WeeklyReviewRecord,
} from '../types/schemas';

export const api = {
  async getApiKeyStatus(): Promise<ApiKeyStatus> {
    const raw = await invoke('get_api_key_status');
    return ApiKeyStatusSchema.parse(raw);
  },
  openKeyFile: () => invoke<string>('open_key_file'),
  listTasks: () => invoke<TaskRecord[]>('list_tasks'),
  addTask: (input: {
    section: TaskSection;
    title: string;
    subject?: string | null;
    due_at?: string | null;
    source?: 'typed' | 'voice' | 'manual';
  }) => invoke<TaskRecord>('add_task', { input }),
  editTask: (input: {
    id: string;
    section?: TaskSection;
    title?: string;
    subject?: string | null;
    due_at?: string | null;
    status?: 'open' | 'done';
  }) => invoke<TaskRecord>('edit_task', { input }),
  removeTask: (id: string) => invoke<TaskRecord | null>('remove_task', { id }),
  undoRemoveTask: (task: TaskRecord) => invoke<void>('undo_remove_task', { task }),

  async hariParseText(text: string): Promise<HariResponse> {
    const raw = await invoke('hari_parse_text', { text });
    return HariResponseSchema.parse(raw);
  },
  async hariParseAudio(audioBase64: string, mimeType: string): Promise<HariResponse> {
    const raw = await invoke('hari_parse_audio', {
      audioBase64,
      mimeType,
    });
    return HariResponseSchema.parse(raw);
  },
  getAiCallsToday: () => invoke<number>('get_ai_calls_today'),

  saveSleep: (minutes: number, wakeDate?: string) =>
    invoke<SleepLogEntry>('save_sleep', { wakeDate: wakeDate ?? null, minutes }),
  listSleep: () => invoke<SleepLogEntry[]>('list_sleep'),

  getJournalStatus: () => invoke<JournalStatus>('get_journal_status'),
  setupJournalPassword: (password: string) =>
    invoke<void>('setup_journal_password', { password }),
  unlockJournal: (password: string) =>
    invoke<boolean>('unlock_journal', { password }),
  lockJournal: () => invoke<void>('lock_journal'),
  listJournalEntries: () => invoke<JournalEntryDecrypted[]>('list_journal_entries'),
  saveJournalEntry: (input: { id?: string | null; entryDate?: string | null; text: string }) =>
    invoke<JournalEntryDecrypted>('save_journal_entry', {
      id: input.id ?? null,
      entryDate: input.entryDate ?? null,
      text: input.text,
    }),
  deleteJournalEntry: (id: string) => invoke<void>('delete_journal_entry', { id }),

  readingGetState: () => invoke<ReadingState>('reading_get_state'),
  readingSetGenres: (genres: string[]) => invoke<string[]>('reading_set_genres', { genres }),
  readingRefreshSuggestions: () => invoke<ReadingState>('reading_refresh_suggestions'),
  readingChooseBook: (olKey: string) => invoke<ReadingState>('reading_choose_book', { olKey }),
  readingSkipBook: (olKey: string) => invoke<ReadingState>('reading_skip_book', { olKey }),
  readingLogToday: (olKey: string, currentPage?: number, totalPages?: number) =>
    invoke<ReadingState>('reading_log_today', {
      olKey,
      currentPage: currentPage ?? null,
      totalPages: totalPages ?? null,
    }),
  readingCompleteBook: (olKey: string) =>
    invoke<ReadingState>('reading_complete_book', { olKey }),

  voiceListPhrases: () => invoke<VoicePhraseInfo[]>('voice_list_phrases'),
  voiceSyncPhrases: () => invoke<number>('voice_sync_phrases'),
  voiceGetPhraseAudio: (id: string) => invoke<string | null>('voice_get_phrase_audio', { id }),
  openDebugLog: () => invoke<string>('open_debug_log'),

  reviewList: () => invoke<WeeklyReviewRecord[]>('review_list'),
  reviewGenerateNow: (force = false) =>
    invoke<WeeklyReviewRecord>('review_generate_now', { force }),

  settingsGetAll: () => invoke<Record<string, string>>('settings_get_all'),
  settingsSet: (key: string, value: string) => invoke<void>('settings_set', { key, value }),

  backupExport: () => invoke<string>('backup_export'),
  backupImport: (json: string) => invoke<number>('backup_import', { json }),

  autostartIsEnabled: () => invoke<boolean>('autostart_is_enabled'),
  autostartSetEnabled: (enabled: boolean) => invoke<boolean>('autostart_set_enabled', { enabled }),
  hideDesktopWindow: () => invoke<void>('hide_desktop_window'),

  timetableGetState: () => invoke<TimetableState>('timetable_get_state'),
  timetableImportJson: (json: string) => invoke<TimetableState>('timetable_import_json', { json }),
  timetableUpdateSlot: (input: {
    day: string;
    slotIndex: number;
    subject: string;
    room?: string | null;
    teacher?: string | null;
  }) =>
    invoke<TimetableState>('timetable_update_slot', {
      day: input.day,
      slotIndex: input.slotIndex,
      subject: input.subject,
      room: input.room ?? null,
      teacher: input.teacher ?? null,
    }),
  timetableUpdateProfile: (course?: string, semester?: number) =>
    invoke<TimetableState>('timetable_update_profile', {
      course: course ?? null,
      semester: semester ?? null,
    }),
  timetableSaveGrade: (semester: number, cgpa: number | null) =>
    invoke<TimetableState>('timetable_save_grade', { semester, cgpa }),

  githubGetCached: () => invoke<GitHubStats | null>('github_get_cached'),
  githubSetAndFetch: (urlOrUsername: string) =>
    invoke<GitHubStats>('github_set_and_fetch', { urlOrUsername }),
  githubRefresh: () => invoke<GitHubStats | null>('github_refresh'),

  cycleGetState: () => invoke<CycleState>('cycle_get_state'),
  cycleLogStart: (startDate: string) => invoke<CycleState>('cycle_log_start', { startDate }),
  cycleUpdateSettings: (cycleLengthDays?: number, periodLengthDays?: number) =>
    invoke<CycleState>('cycle_update_settings', {
      cycleLengthDays: cycleLengthDays ?? null,
      periodLengthDays: periodLengthDays ?? null,
    }),

  dsaGetCached: () => invoke<DsaStats | null>('dsa_get_cached'),
  dsaSetAndFetch: (urlOrUsername: string) =>
    invoke<DsaStats>('dsa_set_and_fetch', { urlOrUsername }),
  dsaRefresh: () => invoke<DsaStats | null>('dsa_refresh'),

  exerciseGetState: () => invoke<ExerciseState>('exercise_get_state'),
  exerciseToggleToday: () => invoke<ExerciseState>('exercise_toggle_today'),

  cfGetCached: () => invoke<CodeforcesStats | null>('cf_get_cached'),
  cfSetAndFetch: (urlOrHandle: string) =>
    invoke<CodeforcesStats>('cf_set_and_fetch', { urlOrHandle }),
  cfRefresh: () => invoke<CodeforcesStats | null>('cf_refresh'),

  studyListBooks: () => invoke<StudyBook[]>('study_list_books'),
  studyCreateBook: (subject: string, color?: string) =>
    invoke<StudyBook>('study_create_book', { subject, color: color ?? null }),
  studyDeleteBook: (bookId: string) => invoke<void>('study_delete_book', { bookId }),
  studyIngestMarkdown: (bookId: string, markdown: string) =>
    invoke<number>('study_ingest_markdown', { bookId, markdown }),
  studyListChunks: (bookId: string) => invoke<StudyChunk[]>('study_list_chunks', { bookId }),
  studySearch: (query: string, bookId?: string) =>
    invoke<StudyChunk[]>('study_search', { query, bookId: bookId ?? null }),
  studyCheckMineru: () => invoke<{ installed: boolean; command?: string | null }>('study_check_mineru'),

  openExternalAi: (target: 'claude' | 'chatgpt' | 'antigravity', prompt?: string | null) =>
    invoke<string>('open_external_ai', { target, prompt: prompt ?? null }),
};

export async function playCachedPhraseIfUnmuted(id: string): Promise<void> {
  try {
    const settings = await api.settingsGetAll();
    if (settings.voice_muted === 'true') return;
    const b64 = await api.voiceGetPhraseAudio(id);
    if (!b64) return;
    const audio = new Audio(`data:audio/mpeg;base64,${b64}`);
    await audio.play();
  } catch {
    // Stay silent if unconfigured or playback blocked
  }
}
