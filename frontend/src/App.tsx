import React, { useState, useRef, useCallback, useEffect } from 'react';
import './App.css';

const SSE_URL = 'http://localhost:3000/events';

// Shape of each token event the server pushes
interface TokenEvent {
  token: string;
  done: boolean;
  responseIndex: number;
  streamEnd?: boolean;
}

// A completed or in-progress chat message
interface ChatMessage {
  id: number;
  text: string;
  complete: boolean;
}

type StreamStatus = 'idle' | 'streaming' | 'error';

function App() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<StreamStatus>('idle');

  // Keep the EventSource in a ref so it survives re-renders
  const eventSourceRef = useRef<EventSource | null>(null);
  // Track which responseIndex we are currently building
  const currentIndexRef = useRef<number>(-1);
  const messageIdRef = useRef(0);

  // Auto-scroll to the bottom whenever messages update
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  /**
   * ask() opens a fresh EventSource, streams all responses from the server,
   * and automatically closes the connection when the server sends the
   * terminal { streamEnd: true } frame and completes the Observable.
   *
   * Connection lifecycle:
   *   1. new EventSource(url)        → HTTP GET /events opens
   *   2. onopen                      → status = 'streaming'
   *   3. onmessage (tokens)          → bubbles build up word-by-word
   *   4. onmessage (streamEnd=true)  → eventSource.close(), status = 'idle'
   *
   * No manual disconnect is needed.
   */
  const ask = useCallback(() => {
    // Guard: one stream at a time
    if (eventSourceRef.current) return;

    const source = new EventSource(SSE_URL);
    eventSourceRef.current = source;

    source.onopen = () => setStatus('streaming');

    source.onmessage = (event: MessageEvent<string>) => {
      try {
        const payload: TokenEvent = JSON.parse(event.data);

        // Terminal frame — the server has sent all responses and closed the
        // Observable. Close EventSource on the client side too.
        if (payload.streamEnd) {
          source.close();
          eventSourceRef.current = null;
          currentIndexRef.current = -1;
          setStatus('idle');
          return;
        }

        const { token, done, responseIndex } = payload;

        setMessages((prev) => {
          const last = prev[prev.length - 1];

          // New responseIndex or empty list → start a fresh bubble
          if (responseIndex !== currentIndexRef.current || !last) {
            currentIndexRef.current = responseIndex;
            return [
              ...prev,
              { id: ++messageIdRef.current, text: token, complete: done },
            ];
          }

          // Same response → append the token to the current bubble
          return [
            ...prev.slice(0, -1),
            { ...last, text: last.text + token, complete: done },
          ];
        });
      } catch {
        console.error('Failed to parse SSE token:', event.data);
      }
    };

    source.onerror = () => {
      setStatus('error');
      // EventSource will auto-reconnect unless we close it.
      // On error we stop the stream entirely so the user can try again.
      source.close();
      eventSourceRef.current = null;
      currentIndexRef.current = -1;
    };
  }, []);

  const clearChat = useCallback(() => {
    setMessages([]);
    messageIdRef.current = 0;
    currentIndexRef.current = -1;
  }, []);

  const isStreaming = status === 'streaming';

  const statusLabel =
    status === 'streaming' ? 'Streaming…' :
    status === 'error'     ? 'Connection Error' :
                             'Idle';
  const statusClass =
    status === 'streaming' ? 'status status--connected' :
    status === 'error'     ? 'status status--error' :
                             'status status--disconnected';

  return (
    <div className="app">
      <header className="app-header">
        <h1>SSE Chat Stream</h1>
        <p className="subtitle">Tokens arrive word-by-word via Server-Sent Events — just like ChatGPT</p>
      </header>

      <main className="app-main">
        {/* ── Controls ── */}
        <div className="controls-card">
          <div className={statusClass}>
            <span className="status-dot" />
            {statusLabel}
          </div>
          <div className="button-group">
            <button
              className="btn btn--connect"
              onClick={ask}
              disabled={isStreaming}
            >
              Ask
            </button>
            <button
              className="btn btn--clear"
              onClick={clearChat}
              disabled={messages.length === 0 || isStreaming}
            >
              Clear
            </button>
          </div>
        </div>

        {/* ── Chat window ── */}
        <div className="chat-window">
          {messages.length === 0 ? (
            <p className="empty-state">
              {isStreaming
                ? 'Waiting for the first response…'
                : 'Press Ask to start the stream.'}
            </p>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className="message-row">
                <div className="avatar">AI</div>
                <div className={`bubble ${msg.complete ? 'bubble--complete' : 'bubble--streaming'}`}>
                  {msg.text}
                  {!msg.complete && <span className="cursor" aria-hidden="true" />}
                </div>
              </div>
            ))
          )}
          <div ref={bottomRef} />
        </div>
      </main>
    </div>
  );
}

export default App;
