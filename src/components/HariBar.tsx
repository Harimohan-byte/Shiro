import { useRef, useState } from 'react';
import { Check, ExternalLink, Mic, MicOff, Send, Sparkles, X } from 'lucide-react';
import { api, playCachedPhraseIfUnmuted } from '../lib/api';
import { ApiKeyStatus, ExternalTarget, HariTaskCandidate, TaskSection } from '../types/schemas';
import { CompanionLayer, CompanionTestRequest } from './CompanionLayer';

interface ChatMessage {
  role: 'user' | 'shiro';
  text: string;
}

interface Props {
  keyStatus: ApiKeyStatus;
  theme: 'morning' | 'day' | 'evening' | 'night';
  showCompanions: boolean;
  periodDay: boolean;
  isModalOpen: boolean;
  companionTest: CompanionTestRequest | null;
  onCompanionTestDone: () => void;
  onTaskAdded: () => void;
  onOpenManualFallback: (prefillText: string) => void;
  onToast: (message: string) => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export function HariBar({
  keyStatus,
  theme,
  showCompanions,
  periodDay,
  isModalOpen,
  companionTest,
  onCompanionTestDone,
  onTaskAdded,
  onOpenManualFallback,
  onToast,
  inputRef,
}: Props) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [previewTasks, setPreviewTasks] = useState<HariTaskCandidate[]>([]);
  const [pendingExternal, setPendingExternal] = useState<ExternalTarget | null>(null);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const maxTimerRef = useRef<number | null>(null);

  const clearConversation = () => {
    setMessages([]);
    setPreviewTasks([]);
    setPendingExternal(null);
    setTranscript(null);
  };

  const handleResponse = (res: Awaited<ReturnType<typeof api.hariParseText>>, fallbackText: string) => {
    setTranscript(res.transcript ?? null);
    if (res.transcript) {
      setMessages((prev) => [...prev, { role: 'user', text: `🎤 ${res.transcript}` }]);
    }
    if (res.intent === 'open_external' && res.external) {
      setPendingExternal(res.external);
      setMessages((prev) => [
        ...prev,
        {
          role: 'shiro',
          text: res.external?.prompt
            ? `Open ${res.external.target} with: “${res.external.prompt}”?`
            : `Open ${res.external?.target}?`,
        },
      ]);
      return;
    }
    if (res.error_kind) {
      setMessages((prev) => [...prev, { role: 'shiro', text: res.message ?? "Shiro couldn't process that." }]);
      if (['no_key', 'offline', 'quota'].includes(res.error_kind) && fallbackText.trim()) {
        onOpenManualFallback(fallbackText.trim());
      }
      return;
    }
    if (res.intent === 'chat') {
      setMessages((prev) => [
        ...prev,
        { role: 'shiro', text: res.message ?? res.question ?? "Hey! I'm right here — how's your day going?" },
      ]);
      return;
    }
    if (res.intent === 'needs_clarification') {
      setMessages((prev) => [...prev, { role: 'shiro', text: res.question ?? res.message ?? 'Could you share the due date?' }]);
      return;
    }
    if (res.intent === 'unsupported' || res.tasks.length === 0) {
      setMessages((prev) => [
        ...prev,
        { role: 'shiro', text: res.question ?? res.message ?? "I'm here if you want to chat, add a task, or ask me to open Claude/ChatGPT." },
      ]);
      return;
    }
    setMessages((prev) => [
      ...prev,
      { role: 'shiro', text: res.message ?? 'Here’s what I understood — confirm to save:' },
    ]);
    setPreviewTasks(res.tasks);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const submitted = input.trim();
    if (!submitted || loading) return;
    setInput('');
    setLoading(true);
    setPendingExternal(null);
    setMessages((prev) => [...prev, { role: 'user', text: submitted }]);
    try {
      const res = await api.hariParseText(submitted);
      handleResponse(res, submitted);
    } catch {
      setMessages((prev) => [...prev, { role: 'shiro', text: 'Something went wrong. Opened manual add instead.' }]);
      onOpenManualFallback(submitted);
    } finally {
      setLoading(false);
    }
  };

  const stopRecording = () => {
    if (maxTimerRef.current) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const startRecording = async () => {
    if (recording || loading) return;
    if (!keyStatus.has_gemini_key) {
      setMessages((prev) => [...prev, { role: 'shiro', text: 'Place API key to have Shiro before using voice.' }]);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        if (blob.size < 100) return;
        setLoading(true);
        try {
          const buf = await blob.arrayBuffer();
          let binary = '';
          const bytes = new Uint8Array(buf);
          for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
          const res = await api.hariParseAudio(btoa(binary), 'audio/webm');
          handleResponse(res, res.transcript ?? '');
        } catch {
          setMessages((prev) => [...prev, { role: 'shiro', text: "Couldn't hear that clearly. Try typing." }]);
        } finally {
          setLoading(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      maxTimerRef.current = window.setTimeout(stopRecording, 30_000);
    } catch {
      setMessages((prev) => [...prev, { role: 'shiro', text: 'Microphone permission denied.' }]);
    }
  };

  const confirmOpenExternal = async () => {
    if (!pendingExternal) return;
    if (pendingExternal.prompt) {
      try { await navigator.clipboard.writeText(pendingExternal.prompt); } catch {}
    }
    await api.openExternalAi(pendingExternal.target, pendingExternal.prompt ?? null);
    void playCachedPhraseIfUnmuted(`open_${pendingExternal.target}`);
    onToast(
      pendingExternal.prompt
        ? `Opened ${pendingExternal.target}! Prompt copied — press Ctrl+V if needed.`
        : `Opened ${pendingExternal.target}!`
    );
    clearConversation();
  };

  const confirmSaveAll = async () => {
    for (const t of previewTasks) {
      const due_at = t.due_date ? `${t.due_date}T${t.due_time || '23:59'}` : null;
      await api.addTask({
        section: t.section,
        title: t.title,
        subject: t.subject ?? null,
        due_at,
        source: transcript ? 'voice' : 'typed',
      });
    }
    onTaskAdded();
    onToast('Got it, added.');
    void playCachedPhraseIfUnmuted('added');
    clearConversation();
  };

  const updatePreview = (idx: number, patch: Partial<HariTaskCandidate>) => {
    setPreviewTasks((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const hasChat = messages.length > 0 || previewTasks.length > 0 || pendingExternal !== null;

  return (
    <div className="hari-dock-outer" aria-label="Ask Shiro assistant">
      <form className="hari-glow-ring" onSubmit={handleSubmit}>
        <CompanionLayer
          visible={showCompanions}
          theme={theme}
          periodDay={periodDay}
          isTyping={input.trim().length > 0}
          isRecording={recording}
          isModalOpen={isModalOpen}
          testRequest={companionTest}
          onTestDone={onCompanionTestDone}
        />
        <div className="hari-glow-clip">
          <div className="hari-pill-inner">
            <Sparkles size={16} color="var(--sky)" style={{ flexShrink: 0 }} />
            <input
              ref={inputRef}
              className="hari-pill-input"
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`${keyStatus.status_line} (Ctrl+K)`}
              aria-label="Command for Shiro"
            />
            <button
              className={`btn btn-icon btn-pill ${recording ? 'btn-mic-recording' : ''}`}
              type="button"
              onClick={() => (recording ? stopRecording() : void startRecording())}
              title="Click to talk (Tasks only)"
            >
              {recording ? <MicOff size={15} /> : <Mic size={15} />}
            </button>
            <button className="btn btn-primary btn-pill" type="submit" disabled={loading || !input.trim()}>
              <Send size={13} />
              {loading ? 'Asking…' : 'Ask Shiro'}
            </button>
          </div>
        </div>
      </form>

      {hasChat && (
        <div className="hari-chat-below" role="region" aria-label="Shiro conversation">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)' }}>Shiro Chat</span>
            <button className="btn btn-icon" type="button" style={{ padding: 3 }} onClick={clearConversation}>
              <X size={12} />
            </button>
          </div>

          <div className="hari-chat-scroll">
            {messages.map((m, i) => (
              <div key={i} className={`hari-bubble ${m.role === 'user' ? 'hari-bubble--user' : 'hari-bubble--hari'}`}>
                {m.text}
              </div>
            ))}
          </div>

          {pendingExternal && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" type="button" onClick={clearConversation}><X size={13} /> Cancel</button>
              <button className="btn btn-primary" type="button" onClick={() => void confirmOpenExternal()}>
                <ExternalLink size={13} /> Open {pendingExternal.target}
              </button>
            </div>
          )}

          {previewTasks.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {previewTasks.map((t, idx) => (
                <div
                  key={idx}
                  style={{ display: 'grid', gridTemplateColumns: '115px 1.4fr 0.85fr 126px 82px', gap: 6, alignItems: 'center' }}
                >
                  <select className="select" value={t.section} onChange={(e) => updatePreview(idx, { section: e.target.value as TaskSection })}>
                    <option value="college">College</option>
                    <option value="self_study">Self-Study</option>
                    <option value="everyday">Everyday</option>
                  </select>
                  <input className="input" value={t.title} onChange={(e) => updatePreview(idx, { title: e.target.value })} />
                  <input className="input" value={t.subject ?? ''} onChange={(e) => updatePreview(idx, { subject: e.target.value || null })} placeholder="Tag" />
                  <input className="input" type="date" value={t.due_date ?? ''} onChange={(e) => updatePreview(idx, { due_date: e.target.value || null })} />
                  <input className="input" type="time" value={t.due_time ?? '23:59'} onChange={(e) => updatePreview(idx, { due_time: e.target.value })} />
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" type="button" onClick={clearConversation}><X size={13} /> Cancel</button>
                <button className="btn btn-primary" type="button" onClick={() => void confirmSaveAll()}><Check size={13} /> Confirm & Save</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
