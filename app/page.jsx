"use client";

import { useEffect, useRef, useState } from "react";

const STORAGE_KEY = "notebooklm.session.v1";
const MAX_FILE_BYTES = 4 * 1024 * 1024;

export default function Page() {
  const [session, setSession] = useState(null); // { collectionName, filename }
  const [messages, setMessages] = useState([]); // { role, content, sources? }
  const [input, setInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef(null);
  const threadRef = useRef(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setSession(JSON.parse(raw));
    } catch {}
  }, []);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, asking]);

  async function handleFile(file) {
    setError("");
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError("File too large. Max 4 MB.");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      const next = { collectionName: data.collectionName, filename: data.filename };
      setSession(next);
      setMessages([]);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {
      setError(e.message);
    } finally {
      setUploading(false);
    }
  }

  async function ask(e) {
    e?.preventDefault?.();
    const q = input.trim();
    if (!q || !session || asking) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: q }]);
    setAsking(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collectionName: session.collectionName, question: q }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to answer");
      setMessages((m) => [
        ...m,
        { role: "assistant", content: data.answer, sources: data.sources || [] },
      ]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: `Error: ${e.message}`, sources: [] },
      ]);
    } finally {
      setAsking(false);
    }
  }

  function newDocument() {
    setSession(null);
    setMessages([]);
    setError("");
    localStorage.removeItem(STORAGE_KEY);
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  }

  return (
    <main className="app">
      <header className="header">
        <div>
          <div className="title">NotebookLM RAG</div>
          <div className="subtitle">
            Upload a PDF or text file, then ask grounded questions about it.
          </div>
        </div>
        {session && (
          <div className="doc-pill">
            <span title={session.filename}>📄 {truncate(session.filename, 28)}</span>
            <button onClick={newDocument}>× new doc</button>
          </div>
        )}
      </header>

      {!session ? (
        <section
          className={`upload-card ${dragging ? "dragging" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <h2>{uploading ? "Indexing your document…" : "Drop a PDF or .txt file here"}</h2>
          <p>
            Max 4&nbsp;MB. The file is chunked, embedded with{" "}
            <code>gemini-embedding-001</code>, and stored in Qdrant Cloud. Then you can
            chat with it via <code>gemini-2.5-flash</code>.
          </p>
          <input
            type="file"
            ref={fileInputRef}
            accept=".pdf,application/pdf,.txt,text/plain"
            onChange={(e) => handleFile(e.target.files?.[0])}
            disabled={uploading}
          />
          <button
            className="btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? <><span className="spinner" /> Uploading…</> : "Choose file"}
          </button>
          {error && <div className="error">{error}</div>}
        </section>
      ) : (
        <>
          <section className="chat" ref={threadRef}>
            {messages.length === 0 ? (
              <div className="empty-hint">
                Ask anything about <strong>{session.filename}</strong>. Answers will be
                grounded in the document and cite page numbers.
              </div>
            ) : (
              messages.map((m, i) => (
                <div key={i} className={`msg ${m.role}`}>
                  <div>{m.content}</div>
                  {m.role === "assistant" && m.sources && m.sources.length > 0 && (
                    <div className="sources">
                      <details>
                        <summary>Sources ({m.sources.length})</summary>
                        {m.sources.map((s, j) => (
                          <blockquote key={j}>
                            <strong>Page {s.page ?? "?"}:</strong> {s.snippet}…
                          </blockquote>
                        ))}
                      </details>
                    </div>
                  )}
                </div>
              ))
            )}
            {asking && (
              <div className="msg assistant">
                <span className="spinner" /> Thinking…
              </div>
            )}
          </section>

          <form className="composer" onSubmit={ask}>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) ask(e);
              }}
              placeholder="Ask a question about the document…"
              disabled={asking}
            />
            <button className="btn" type="submit" disabled={asking || !input.trim()}>
              {asking ? "…" : "Send"}
            </button>
          </form>
        </>
      )}
    </main>
  );
}

function truncate(s, n) {
  if (!s) return "";
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
