import { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, FileUp, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import { StudyBook, StudyChunk } from '../types/schemas';

interface Props {
  onToast: (msg: string) => void;
}

export function StudyCompanionView({ onToast }: Props) {
  const [books, setBooks] = useState<StudyBook[]>([]);
  const [selectedBook, setSelectedBook] = useState<StudyBook | null>(null);
  const [chunks, setChunks] = useState<StudyChunk[]>([]);
  const [newSubject, setNewSubject] = useState('');
  const [showAddBook, setShowAddBook] = useState(false);

  // Markdown ingest state
  const [showIngest, setShowIngest] = useState(false);
  const [mdDraft, setMdDraft] = useState('');

  // RAG Search & MinerU guide state
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<StudyChunk[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [showMineruGuide, setShowMineruGuide] = useState(false);
  const [mineruInfo, setMineruInfo] = useState<{ installed: boolean; command?: string | null } | null>(null);

  const loadBooks = async () => {
    try {
      const list = await api.studyListBooks();
      setBooks(list);
    } catch {}
  };

  useEffect(() => {
    void loadBooks();
  }, []);

  const openBook = async (b: StudyBook) => {
    setSelectedBook(b);
    setShowIngest(false);
    try {
      setChunks(await api.studyListChunks(b.id));
    } catch {}
  };

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject.trim()) return;
    const created = await api.studyCreateBook(newSubject.trim());
    setNewSubject('');
    setShowAddBook(false);
    await loadBooks();
    await openBook(created);
    onToast(`Added "${created.subject}" to your shelf!`);
  };

  const handleIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBook || !mdDraft.trim()) return;
    const n = await api.studyIngestMarkdown(selectedBook.id, mdDraft);
    setMdDraft('');
    setShowIngest(false);
    await loadBooks();
    setChunks(await api.studyListChunks(selectedBook.id));
    onToast(`Chunked & indexed ${n} sections into ${selectedBook.subject}!`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedBook) return;
    const text = await file.text();
    setMdDraft(text);
    setShowIngest(true);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await api.studySearch(query.trim(), selectedBook?.id);
    setHits(res);
    setHasSearched(true);
  };

  const askAgentWithContext = async (target: 'chatgpt' | 'claude' | 'antigravity') => {
    const context = hits
      .map((h, i) => `[${i + 1}] ${h.book_subject} — ${h.heading}:\n${h.content}`)
      .join('\n\n');
    const fullPrompt = `Question: ${query.trim()}\n\nContext from my study notes:\n${context}`;
    try {
      await navigator.clipboard.writeText(fullPrompt);
    } catch {}
    await api.openExternalAi(target, target === 'chatgpt' ? fullPrompt : null);
    onToast(
      target === 'chatgpt'
        ? 'Opened ChatGPT with your notes context!'
        : `Context copied! Opened ${target === 'claude' ? 'Claude' : 'Antigravity'} — press Ctrl+V.`
    );
  };

  return (
    <div className="shiro-page">
      <div className="shiro-page-header">
        <div>
          <h1 className="heading-display" style={{ fontSize: '1.65rem' }}>Study Companion</h1>
          <p className="greeting-sub">Click a book spine on your wall shelf to browse notes, ingest Markdown, or search with local RAG.</p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => setShowAddBook((v) => !v)}>
          <Plus size={14} /> Add Subject Book
        </button>
      </div>

      {showAddBook && (
        <form
          className="glass-card"
          onSubmit={handleAddBook}
          style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: '10px 14px' }}
        >
          <input
            className="input"
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
            placeholder="Subject name (e.g. Operating Systems, DSA, DBMS)…"
            required
          />
          <button className="btn btn-primary" type="submit">Add to Shelf</button>
          <button className="btn btn-icon" type="button" onClick={() => setShowAddBook(false)}><X size={14} /></button>
        </form>
      )}

      {/* Wall-Mounted Bookshelf */}
      <section className="bookshelf-rack" aria-label="Wall mounted bookshelf">
        <div className="bookshelf-spines">
          {books.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '26px 14px' }}>
              Your wall shelf is empty — click <strong>Add Subject Book</strong> to place your first subject.
            </div>
          ) : (
            books.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`book-spine ${selectedBook?.id === b.id ? 'is-selected' : ''}`}
                style={{ background: b.color }}
                onClick={() => void openBook(b)}
                title={`${b.subject} (${b.chunk_count} sections)`}
              >
                <span className="book-spine-label">{b.subject}</span>
                <span className="book-spine-count">{b.chunk_count}</span>
              </button>
            ))
          )}
        </div>
        <div className="bookshelf-plank" />
      </section>

      {/* Local RAG Search Bar + Agent Handoff */}
      <section className="glass-card" style={{ gap: 10 }}>
        <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Search size={15} color="var(--sky)" style={{ flexShrink: 0 }} />
          <input
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              selectedBook
                ? `Search inside "${selectedBook.subject}"…`
                : 'Ask a question across all your ingested study notes…'
            }
          />
          <button className="btn btn-primary" type="submit">Find Top 3</button>
        </form>

        {hasSearched && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {hits.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No matching chunks found. Try ingesting more Markdown notes first.</div>
            ) : (
              <>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)' }}>
                    <Sparkles size={12} /> Top {hits.length} matching note chunks
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button className="btn" type="button" onClick={() => void askAgentWithContext('chatgpt')}>
                      <ExternalLink size={12} /> Ask ChatGPT
                    </button>
                    <button className="btn" type="button" onClick={() => void askAgentWithContext('claude')}>
                      <ExternalLink size={12} /> Ask Claude
                    </button>
                    <button className="btn" type="button" onClick={() => void askAgentWithContext('antigravity')}>
                      <ExternalLink size={12} /> Ask Antigravity
                    </button>
                  </div>
                </div>
                {hits.map((h) => (
                  <div key={h.id} className="rag-chunk-card">
                    <div className="rag-chunk-heading">
                      {h.book_subject} · {h.heading}
                    </div>
                    <div className="rag-chunk-body">
                      {h.content}
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </section>

      {/* Open Book Contents & Markdown Ingest */}
      {selectedBook && (
        <section className="glass-card" style={{ gap: 10, flex: 1, minHeight: 0 }}>
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div className="card-title-group">
              <BookOpen size={16} color={selectedBook.color} />
              <h2 className="card-title">{selectedBook.subject}</h2>
              <span className="badge" style={{ background: 'var(--pill-bg)' }}>
                {chunks.length} chunks
              </span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <label className="btn" style={{ cursor: 'pointer' }}>
                <FileUp size={13} /> Upload .md
                <input type="file" accept=".md,.txt" hidden onChange={(e) => void handleFileUpload(e)} />
              </label>
              <button
                className="btn"
                type="button"
                onClick={async () => {
                  try {
                    const status = await api.studyCheckMineru();
                    setMineruInfo(status);
                    setShowMineruGuide(true);
                  } catch {
                    setMineruInfo({ installed: false });
                    setShowMineruGuide(true);
                  }
                }}
              >
                PDF → Markdown (MinerU)
              </button>
              <button className="btn btn-primary" type="button" onClick={() => setShowIngest((v) => !v)}>
                Ingest Markdown
              </button>
              <button
                className="btn btn-icon"
                type="button"
                title="Hide book"
                aria-label="Hide book"
                onClick={() => {
                  setSelectedBook(null);
                  setChunks([]);
                  setShowIngest(false);
                  setShowMineruGuide(false);
                }}
              >
                <X size={14} />
              </button>
              <button
                className="btn btn-icon"
                type="button"
                title="Delete book"
                onClick={async () => {
                  await api.studyDeleteBook(selectedBook.id);
                  setSelectedBook(null);
                  setChunks([]);
                  await loadBooks();
                  onToast('Book removed from shelf.');
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          {showMineruGuide && (
            <div className="rag-chunk-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="rag-chunk-heading">
                  {mineruInfo?.installed
                    ? `MinerU detected (${mineruInfo.command}) ✓`
                    : 'Convert PDFs to Markdown with MinerU (optional)'}
                </span>
                <button className="btn btn-icon" type="button" style={{ padding: 3 }} onClick={() => setShowMineruGuide(false)}>
                  <X size={12} />
                </button>
              </div>
              <div className="rag-chunk-body" style={{ marginTop: 0 }}>
                {mineruInfo?.installed ? (
                  <>
                    Run this command on any PDF, then upload the generated <code>.md</code> file above:
                    <br />
                    <code>{mineruInfo.command} parse notes.pdf -o notes.md --tier standard</code>
                  </>
                ) : (
                  <>
                    To keep Shiro lightweight (~7 MB), PDF conversion is powered by{' '}
                    <strong>opendatalab/MinerU</strong> (not bundled).
                    <br />
                    1. Repo: <code>https://github.com/opendatalab/MinerU</code>
                    <br />
                    2. Install: <code>pip install -U mineru</code>
                    <br />
                    3. Convert: <code>mineru-kit parse notes.pdf -o notes.md --tier standard</code>
                    <br />
                    4. Click <strong>Upload .md</strong> above to ingest it into this book.
                  </>
                )}
              </div>
            </div>
          )}

          {showIngest && (
            <form onSubmit={handleIngest} style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <textarea
                className="journal-textarea"
                rows={6}
                value={mdDraft}
                onChange={(e) => setMdDraft(e.target.value)}
                placeholder={'# Topic Heading\nPaste your Markdown notes here. Shiro splits them into searchable chunks automatically!'}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <button className="btn" type="button" onClick={() => setShowIngest(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit">Chunk & Save</button>
              </div>
            </form>
          )}

          <div className="card-scroll">
            {chunks.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '8px 2px' }}>
                No notes in this book yet. Click <strong>Ingest Markdown</strong> or upload a <code>.md</code> file.
              </div>
            ) : (
              chunks.map((c) => (
                <div key={c.id} className="rag-chunk-card" style={{ marginBottom: 7 }}>
                  <div className="rag-chunk-heading">{c.heading}</div>
                  <div className="rag-chunk-body">
                    {c.content}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
