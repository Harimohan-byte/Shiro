import { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatDueShort } from '../lib/date';
import { TaskRecord, TaskSection } from '../types/schemas';

interface Props {
  section: TaskSection;
  title: string;
  accentColor: string;
  tasks: TaskRecord[];
  onChanged: () => void;
  onDeleted: (task: TaskRecord) => void;
  externalPrefill?: string | null;
  onClearPrefill?: () => void;
  className?: string;
}

export function TaskCard({
  section,
  title,
  accentColor,
  tasks,
  onChanged,
  onDeleted,
  externalPrefill,
  onClearPrefill,
  className = '',
}: Props) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('23:59');

  useEffect(() => {
    if (externalPrefill && section === 'college') {
      setEditingId(null);
      setTaskTitle(externalPrefill);
      setShowForm(true);
      onClearPrefill?.();
    }
  }, [externalPrefill, section, onClearPrefill]);

  const resetForm = () => {
    setShowForm(false);
    setEditingId(null);
    setTaskTitle('');
    setSubject('');
    setDueDate('');
    setDueTime('23:59');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const due_at = dueDate ? `${dueDate}T${dueTime || '23:59'}` : null;
    if (editingId) {
      await api.editTask({
        id: editingId,
        title: taskTitle.trim(),
        subject: subject.trim() || null,
        due_at,
      });
    } else {
      await api.addTask({
        section,
        title: taskTitle.trim(),
        subject: subject.trim() || null,
        due_at,
        source: 'manual',
      });
    }
    resetForm();
    onChanged();
  };

  const startEdit = (t: TaskRecord) => {
    setEditingId(t.id);
    setTaskTitle(t.title);
    setSubject(t.subject ?? '');
    setDueDate(t.due_at ? t.due_at.slice(0, 10) : '');
    setDueTime(t.due_at && t.due_at.length >= 16 ? t.due_at.slice(11, 16) : '23:59');
    setShowForm(true);
  };

  const toggleDone = async (t: TaskRecord) => {
    await api.editTask({ id: t.id, status: t.status === 'done' ? 'open' : 'done' });
    onChanged();
  };

  const handleDelete = async (t: TaskRecord) => {
    const removed = await api.removeTask(t.id);
    if (removed) onDeleted(removed);
    onChanged();
  };

  const openCount = tasks.filter((t) => t.status === 'open').length;

  return (
    <section className={`glass-card ${className}`} aria-label={title}>
      <div className="card-header">
        <div className="card-title-group">
          <span className="accent-dot" style={{ background: accentColor }} />
          <h2 className="card-title">{title}</h2>
          <span className="badge" style={{ background: 'var(--pill-bg)' }}>
            {openCount} open
          </span>
        </div>
        <button
          className="btn btn-icon"
          type="button"
          onClick={() => {
            if (showForm) resetForm();
            else setShowForm(true);
          }}
          aria-label={`Add task to ${title}`}
        >
          {showForm ? <X size={15} /> : <Plus size={15} />}
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSave}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 7,
            marginBottom: 10,
            padding: 10,
            borderRadius: 16,
            background: 'var(--card-bg-strong)',
            border: '1px solid var(--input-border)',
          }}
        >
          <input
            className="input"
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder={section === 'college' ? 'Assignment or lab title...' : 'Topic to learn...'}
            required
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 90px', gap: 6 }}>
            <input
              className="input"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Subject"
            />
            <input
              className="input"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
            <input
              className="input"
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <button className="btn" type="button" onClick={resetForm}>
              Cancel
            </button>
            <button className="btn btn-primary" type="submit">
              {editingId ? 'Save changes' : 'Add task'}
            </button>
          </div>
        </form>
      )}

      <div className="card-scroll">
        {tasks.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '14px 4px' }}>
            {section === 'college'
              ? 'All caught up on college submissions. Grab a coffee!'
              : 'Nothing queued yet. Pick something fun to explore today.'}
          </div>
        ) : (
          tasks.map((t) => (
            <div key={t.id} className={`task-item ${t.status === 'done' ? 'is-done' : ''}`}>
              <button
                className={`task-check ${t.status === 'done' ? 'checked' : ''}`}
                type="button"
                onClick={() => void toggleDone(t)}
                aria-label={t.status === 'done' ? 'Mark task open' : 'Complete task'}
              >
                {t.status === 'done' && <Check size={12} strokeWidth={3} />}
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="task-title">{t.title}</div>
                <div className="task-meta">
                  {t.subject && <span>{t.subject}</span>}
                  <span>{formatDueShort(t.due_at)}</span>
                  {t.due_badge === 'overdue' && <span className="badge badge-overdue">Overdue</span>}
                  {t.due_badge === 'today' && <span className="badge badge-today">Today</span>}
                  {t.due_badge === 'tomorrow' && <span className="badge badge-tomorrow">Tomorrow</span>}
                  {t.status === 'done' && <span className="badge badge-done">Done</span>}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 3 }}>
                <button
                  className="btn btn-icon"
                  type="button"
                  style={{ padding: 5 }}
                  onClick={() => startEdit(t)}
                  aria-label="Edit task"
                >
                  <Pencil size={12} />
                </button>
                <button
                  className="btn btn-icon"
                  type="button"
                  style={{ padding: 5 }}
                  onClick={() => void handleDelete(t)}
                  aria-label="Delete task"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
