# SSE Chat Stream — Learn by Example

A hands-on project that teaches you **Server-Sent Events (SSE)** by building
something you already use every day: **ChatGPT-style streaming responses**.

```
sse-demo/
├── backend/    NestJS server   → http://localhost:3000
└── frontend/   React chat UI   → http://localhost:3001
```

---

## Start here — what problem does SSE solve?

Imagine you order food at a restaurant.  There are three ways the kitchen can
handle your order:

| Pattern | Restaurant analogy | Web equivalent |
|---|---|---|
| **Short polling** | You walk back to the counter every 2 minutes and ask "is it ready?" | `setInterval(() => fetch('/status'), 2000)` |
| **Long polling** | You stand at the counter and wait. Staff tells you when it's ready, then you queue again. | `fetch` that only resolves when new data exists |
| **SSE** | Staff hands you a buzzer. It rings every time something is ready, without you doing anything. | `new EventSource('/events')` |
| **WebSocket** | You and the kitchen have a private two-way radio. | `new WebSocket('ws://...')` |

SSE is the right tool when **the server needs to push updates to the browser**
and the browser doesn't need to send messages back.  That's exactly what
ChatGPT does — you ask a question (one HTTP POST), then the answer streams back
to you word by word (one persistent SSE response).

---

## What actually happens when ChatGPT types at you?

Most people assume there is some clever animation trick.  There isn't.  This is
what really happens at the network level:

**Step 1 — You submit a message.  The browser sends a GET request.**

```
Browser ──── GET /events ──────────────────► Server
```

**Step 2 — The server replies with status 200 but does NOT close the connection.**

```
Browser ◄─── HTTP 200 (Content-Type: text/event-stream) ─── Server
```

**Step 3 — The server writes one word at a time into the still-open response.**

```
Browser ◄─── data: {"token":"Server-"}\n\n
Browser ◄─── data: {"token":"Sent "}\n\n
Browser ◄─── data: {"token":"Events "}\n\n
Browser ◄─── data: {"token":"keep..."}\n\n
             ... (one word every ~80 ms)
```

**Step 4 — When all content is delivered, the server closes the connection.**

```
Browser ◄─── data: {"streamEnd":true}\n\n
             (server closes HTTP response)
Browser      eventSource.close()  ← browser cleans up
```

The browser's built-in `EventSource` API handles all of steps 2-4
automatically.  You just write `new EventSource(url)` and attach an
`onmessage` handler.

---

## The SSE text format — what travels over the wire

The server sends plain text.  Each message (called a **frame**) looks like
this:

```
data: {"token":"Hello ","done":false,"responseIndex":0}

```

Notice the **blank line at the end** — that is what tells the browser "one
complete event has arrived, fire `onmessage` now".  Without that blank line the
browser keeps buffering and waiting for more.

A frame can carry up to four fields:

```
id: 42
event: priceUpdate
retry: 3000
data: {"price":99.5}

```

| Field | What it does | Required? |
|---|---|---|
| `data:` | The actual payload your JavaScript receives | Yes |
| `event:` | A name for the event type (default: `message`) | No |
| `id:` | A bookmark — sent back as `Last-Event-ID` when reconnecting | No |
| `retry:` | How long (ms) the browser waits before reconnecting on failure | No |

In this demo we only use `data:` and put a JSON object in it.

---

## How this demo is structured

```
                    ┌─────────────────────────────────┐
                    │         NestJS Backend           │
  User clicks       │                                  │
  "Ask" button ────►│  GET /events                     │
                    │         │                        │
                    │  EventsController                │
                    │  (@Sse decorator)                │
                    │         │                        │
                    │  EventsService                   │
                    │  (RxJS Subject + timer)          │
                    │         │                        │
                    │  emits one word every 80 ms      │
                    └─────────┬───────────────────────┘
                              │  data: {"token":"..."}
                              ▼
                    ┌─────────────────────────────────┐
                    │         React Frontend           │
                    │                                  │
                    │  EventSource.onmessage           │
                    │         │                        │
                    │  append token to chat bubble     │
                    │         │                        │
                    │  streamEnd=true?                 │
                    │    → close EventSource           │
                    │    → show "Ask" button again     │
                    └─────────────────────────────────┘
```

### What each file teaches you

| File | Concept you learn |
|---|---|
| `backend/src/events/events.service.ts` | How to produce an SSE stream using RxJS; how to signal completion; how to clean up timers when a client disconnects |
| `backend/src/events/events.controller.ts` | The NestJS `@Sse()` decorator — one line turns any Observable into an SSE endpoint |
| `frontend/src/App.tsx` | The browser `EventSource` API; on-demand open/close; token accumulation; React `useRef` pattern |

---

## Run it yourself

### Prerequisites

- Node.js 18 or newer (`node --version` to check)
- npm 9 or newer

### Step 1 — start the backend

```bash
cd backend
npm install
npm run start
```

You should see: `NestJS SSE server running on http://localhost:3000`

Verify the stream is working before touching the frontend:

```bash
# -N disables curl's output buffering so you see tokens as they arrive
curl -N http://localhost:3000/events
```

You will see words printing one by one, then the terminal returns after all
five responses finish.  That is the complete SSE lifecycle working end-to-end.

### Step 2 — start the frontend

Open a second terminal:

```bash
cd frontend
npm install
npm start
```

Open **http://localhost:3001** in your browser.

Click **Ask** — five responses stream in word by word.
Click **Clear** and **Ask** again — a fresh connection opens each time.

---

## What to read next

- [backend/README.md](./backend/README.md) — deep dive into how NestJS produces
  the SSE stream, how RxJS is used, and how the server cleans up when a client
  disconnects.
- [frontend/README.md](./frontend/README.md) — deep dive into the browser
  `EventSource` API, why `useRef` is used, and how tokens are accumulated into
  chat bubbles.
