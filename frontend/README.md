# Frontend — Learning SSE with React

This is the browser half of the SSE demo.  By reading this file alongside the
source code you will understand:

1. The browser's built-in `EventSource` API — what it is, how to use it.
2. The on-demand connection pattern — open when needed, close when done.
3. How to accumulate streaming tokens into chat bubbles in React.
4. Why `useRef` is used instead of `useState` for certain values.

**Dev server:** `http://localhost:3001`

---

## Concept 1 — The `EventSource` API

### You already have it — no npm install needed

`EventSource` is part of the browser's standard Web APIs, just like `fetch` or
`localStorage`.  Every modern browser ships it.  You do not need a library.

```typescript
// This is all it takes to start receiving server events:
const source = new EventSource('http://localhost:3000/events');

source.onopen    = () => console.log('connected');
source.onmessage = (event) => console.log(event.data);  // fired for every frame
source.onerror   = () => console.log('error');
```

### What `EventSource` does for you automatically

- Opens a persistent `GET` request with `Accept: text/event-stream`.
- Parses the `text/event-stream` frame format — you never touch raw text.
- Fires `onmessage` with a `MessageEvent` for every `data:` frame.
- **Auto-reconnects** after a network failure (unless you call `.close()`).
- Sends a `Last-Event-ID` header on reconnect so the server can resume.

### What `event.data` contains

`event.data` is always a **string**.  The server in this demo sends JSON, so
you need to parse it:

```typescript
source.onmessage = (event: MessageEvent<string>) => {
  const payload = JSON.parse(event.data);
  // payload = { token: "Hello ", done: false, responseIndex: 0 }
};
```

### Stopping the stream — `.close()`

Calling `.close()` transitions `readyState` to `CLOSED` and **cancels the
auto-reconnect**.  Without it the browser will keep trying to reconnect every
few seconds:

```typescript
source.close();   // permanently done — no more events, no reconnects
```

`readyState` values:

| Value | Meaning |
|---|---|
| `0` — CONNECTING | Initial state; also set while retrying after an error |
| `1` — OPEN | Connection is live; events are flowing |
| `2` — CLOSED | `.close()` was called; no further activity |

---

## Concept 2 — On-demand lifecycle (not a permanent connection)

A common mistake with `EventSource` is treating it like a WebSocket that you
open once at app startup and leave open forever.  This demo uses a better
pattern: **open on demand, close when done**.

```
App loads
  → EventSource is NOT open yet
  → "Ask" button is enabled

User clicks "Ask"
  → new EventSource(url)
  → status = 'streaming'
  → "Ask" button disabled

Server streams all responses ...

Server sends { streamEnd: true }
  → eventSource.close()
  → status = 'idle'
  → "Ask" button re-enabled

User clicks "Ask" again
  → new EventSource(url)   ← fresh connection, starts from the beginning
```

Why this is better than a permanent connection:

- No background network activity when the user isn't watching.
- Clean state on every run — no stale event accumulation.
- Maps directly to real-world AI chat: one request → one stream → done.

---

## Concept 3 — The payload fields and what to do with each

Every frame from the server carries:

```typescript
interface TokenEvent {
  token: string;        // the word (or fragment) to append
  done: boolean;        // true = this response is complete
  responseIndex: number; // which of the 5 responses this belongs to
  streamEnd?: boolean;  // true = ALL responses done, close the connection
}
```

The `onmessage` handler makes one decision tree:

```
Receive frame
│
├─ streamEnd === true?
│     → source.close()          stop the stream
│     → setStatus('idle')       re-enable Ask button
│     → return                  nothing else to do
│
├─ responseIndex changed (or messages list is empty)?
│     → create a new ChatMessage bubble in state
│
└─ same responseIndex as before?
      → append token to the text of the last bubble
      → if done === true: mark bubble complete (hides cursor)
```

---

## Concept 4 — React-specific decisions

### Why `useRef` for the `EventSource` instance

```typescript
const eventSourceRef = useRef<EventSource | null>(null);
```

React calls your component function on every state update.  If `EventSource`
lived in a regular variable declared inside the component, it would be a brand
new variable on every render — you would lose the reference to the open
connection.

`useRef` gives you a box that:
- **Persists** across renders (same object reference every time).
- **Does not cause a re-render** when you update it.

This is the correct pattern for any "external resource" your component holds
(timers, DOM nodes, third-party instances).

### Why `useRef` for `currentIndexRef`

```typescript
const currentIndexRef = useRef<number>(-1);
```

This tracks which `responseIndex` we are currently building a bubble for.  It
must live in a ref (not state) for one reason: the comparison happens inside the
`setMessages` state updater callback.  If it were in state, reading it inside
`setMessages` would capture a stale value from the render closure — a classic
React bug known as a **stale closure**.  A ref always gives you the latest value.

### Why `useEffect` for auto-scroll

```typescript
useEffect(() => {
  bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
}, [messages]);
```

This effect runs after every render where `messages` changed — i.e., after
every new token arrives.  The invisible `<div ref={bottomRef} />` at the bottom
of the chat window is scrolled into view, keeping the latest content visible
without any manual scroll management.

### Why the guard `if (eventSourceRef.current) return`

```typescript
const ask = useCallback(() => {
  if (eventSourceRef.current) return;  // already streaming
  // ...
}, []);
```

The Ask button is disabled while streaming, but this guard is a defensive
second layer.  It ensures that even if the button were somehow clicked twice,
only one `EventSource` instance ever exists at a time.

---

## Walking through a full Ask → stream → close cycle

Here is what happens in the code from the moment you click Ask:

```
1. ask() is called
   └─ new EventSource('http://localhost:3000/events')
      ├─ browser opens GET /events
      └─ stores instance in eventSourceRef.current

2. source.onopen fires
   └─ setStatus('streaming')     Ask button becomes disabled

3. source.onmessage fires (repeated ~every 80 ms)
   ├─ JSON.parse(event.data)
   ├─ responseIndex === 0, messages is empty
   │    └─ push { id:1, text:"Server-", complete:false }
   ├─ next token, same responseIndex
   │    └─ update last message: text += "Sent "
   ├─ ...
   ├─ done === true for response 0
   │    └─ update last message: complete = true  (cursor disappears)
   ├─ responseIndex becomes 1 on the next frame
   │    └─ push new message { id:2, text:"Unlike ", complete:false }
   └─ ... (repeats for all 5 responses)

4. source.onmessage fires with streamEnd === true
   ├─ source.close()              connection ended, no reconnect
   ├─ eventSourceRef.current = null
   ├─ currentIndexRef.current = -1
   └─ setStatus('idle')           Ask button becomes enabled again
```

---

## Project structure

```
src/
├── index.tsx
│     Entry point. Renders <App /> into the DOM.
│
├── App.tsx
│     All the SSE logic:
│     - ask()        opens EventSource, handles onmessage / onerror
│     - clearChat()  empties messages and resets refs
│     - JSX          controls card + chat window with bubbles
│
└── App.css
      Chat UI styles:
      - Dark theme variables
      - .message-row / .avatar / .bubble  — chat layout
      - .bubble--streaming                — blue glow while tokens arrive
      - .cursor + @keyframes blink        — blinking caret animation
```

---

## Getting started

### Prerequisites

- Node.js ≥ 18, npm ≥ 9
- The backend **must be running first** on `http://localhost:3000`
  (see [backend/README.md](../backend/README.md))

### Install and run

```bash
npm install
npm start
```

Open **http://localhost:3001**.

---

## Available scripts

| Script | What it does |
|---|---|
| `npm start` | Development server on port 3001 with hot-reload |
| `npm test` | Run tests in interactive watch mode |
| `npm run build` | Production bundle to `build/` |

---

## Things to try as a learner

**1. Watch the raw frames** — open Chrome DevTools → Network tab → click the
`events` request → **EventStream** sub-tab.  You can see every frame as it
arrives, including the terminal `streamEnd` frame.

**2. See the auto-reconnect in action** — comment out `source.close()` in the
`onerror` handler, stop the backend server, and watch the status indicator
flicker as the browser retries every few seconds.  Restart the backend and
watch it reconnect automatically.

**3. Break and fix the stale closure** — change `currentIndexRef` from a
`useRef` to a `useState`.  You will see new bubbles fail to start correctly
because the state value captured in the `setMessages` updater is stale.

**4. Add a named event** — in the service, change one frame to:
`subject.next({ data: payload, type: 'token' } as MessageEvent)`.  In the
frontend, add `source.addEventListener('token', handler)` instead of
`source.onmessage`.  This is how you handle multiple event types on one stream.

---

## Quick reference — `EventSource` API

| API | What it does |
|---|---|
| `new EventSource(url)` | Opens the SSE connection immediately |
| `source.onopen` | Fires once when the connection is established |
| `source.onmessage` | Fires for every unnamed (`message`) event |
| `source.onerror` | Fires on connection failure (then browser auto-retries) |
| `source.addEventListener(type, fn)` | Listens for a named event (`event: type`) |
| `source.close()` | Closes permanently — no more reconnects |
| `source.readyState` | `0` CONNECTING · `1` OPEN · `2` CLOSED |
| `event.data` | The string payload from `data:` — parse with `JSON.parse()` |
| `event.lastEventId` | The value from the last `id:` frame received |
