# Backend — Learning SSE with NestJS

This is the server half of the SSE demo.  By reading this file and the source
code alongside it, you will understand:

1. What Server-Sent Events actually are at the protocol level.
2. How NestJS makes SSE trivially easy with one decorator.
3. How RxJS is used to produce a token-by-token stream.
4. Why proper cleanup (cancelling timers when a client disconnects) matters.

**Endpoint:** `GET http://localhost:3000/events`

---

## Concept 1 — What is SSE?

### The problem SSE solves

HTTP is normally a request-response protocol.  The client asks, the server
answers, the connection closes.  This works fine for loading a webpage.  It
does not work well when the server needs to send data to the browser without
the browser asking first (think: live scores, stock prices, or an AI typing out
a response).

### The SSE solution

SSE is a small addition to HTTP.  Instead of closing the connection after the
response headers, the server keeps it open and trickles data in over time:

```
Normal HTTP               SSE
────────────              ───
GET /data                 GET /events
200 + body                200 (Content-Type: text/event-stream)
connection closes         data: {"token":"Hello "}\n\n
                          data: {"token":"World"}\n\n
                          ... (connection stays open)
                          data: {"streamEnd":true}\n\n
                          connection closes
```

### The wire format

The body of an SSE response is plain text.  Each event is one or more lines
followed by a **blank line**:

```
data: some text here

```

The blank line is the event boundary — it tells the browser "fire `onmessage`
now".  In this demo every `data:` value is a JSON object:

```
data: {"token":"Server-","done":false,"responseIndex":0}

data: {"token":"Sent ","done":false,"responseIndex":0}

data: {"token":"Events.","done":true,"responseIndex":0}

```

Optional fields you can add to a frame:

| Field | Purpose |
|---|---|
| `data:` | The payload (required for `onmessage` to fire) |
| `event:` | Name for the event type; browser listens with `addEventListener` |
| `id:` | Bookmark; browser resends as `Last-Event-ID` header on reconnect |
| `retry:` | Milliseconds before the browser retries after a drop |

### Why ChatGPT uses SSE

A language model generates text one token at a time.  It physically cannot send
you the full answer before it has finished thinking.  SSE lets it push each
token the moment it is generated.  This demo simulates that at 80 ms per word.

---

## Concept 2 — How NestJS makes SSE simple

### The `@Sse()` decorator

Add one decorator to a controller method and return an RxJS `Observable` —
NestJS does everything else:

```typescript
@Sse('events')          // listens on GET /events
streamEvents(): Observable<MessageEvent> {
  return this.eventsService.getEventStream();
}
```

NestJS automatically:
- Sets `Content-Type: text/event-stream`
- Sets `Cache-Control: no-cache` (prevents proxy caching)
- Sets `Connection: keep-alive` (keeps the socket open)
- Subscribes to your Observable and writes each emission as `data: ...\n\n`
- Closes the response when your Observable completes

The return type must be `Observable<MessageEvent>` where each emission is an
object shaped like `{ data: yourPayload }`.  NestJS JSON-serialises `data`
automatically.

### What `{ passthrough: true }` means

```typescript
@Sse('events')
streamEvents(
  @Res({ passthrough: true }) res: Response,
): Observable<MessageEvent> {
  res.setHeader('X-Accel-Buffering', 'no');
  return this.eventsService.getEventStream();
}
```

`@Res({ passthrough: true })` gives you access to the raw Express `Response`
object so you can set extra headers, while still letting NestJS manage the SSE
lifecycle.  Without `passthrough: true` NestJS would hand full response control
to you and the SSE magic would stop working.

The `X-Accel-Buffering: no` header is for nginx and similar reverse proxies.
Without it, a proxy may buffer the response body and deliver tokens in large
batches rather than one by one — breaking the streaming effect.

---

## Concept 3 — How the stream is produced (RxJS)

### Why RxJS?

NestJS's `@Sse()` expects an RxJS `Observable`.  An Observable is a lazy
stream that pushes values over time.  It is the perfect fit for SSE because:

- Values can be emitted at any time (not just once).
- The stream has a defined end (`.complete()`).
- Cleanup logic runs automatically when no one is listening.

### Why `Subject` instead of `interval`?

A simple `interval(80)` would emit values at a fixed rate forever.  Real AI
streams are variable — a token might take 20 ms, the next 200 ms.  A `Subject`
is an Observable you can push values into manually (via `.next()`), making it
the right abstraction:

```typescript
const subject = new Subject<MessageEvent>();

// Push whenever you're ready — could be after an API call, a timer, anything
subject.next({ data: { token: 'Hello ' } } as MessageEvent);
subject.next({ data: { token: 'World' } } as MessageEvent);
subject.complete();  // closes the HTTP response
```

### The token emission loop

```typescript
const streamNextResponse = () => {
  const words = RESPONSES[responseIndex].split(' ');
  let wordIndex = 0;

  const tick = timer(0, 80).subscribe(() => {
    const isLastWord     = wordIndex === words.length - 1;
    const isLastResponse = responseIndex === RESPONSES.length - 1;

    // Emit the current word as an SSE frame
    subject.next({ data: { token: words[wordIndex], done: isLastWord, responseIndex } } as MessageEvent);
    wordIndex++;

    if (isLastWord) {
      tick.unsubscribe();

      if (isLastResponse) {
        // All content is done — send the terminal frame then close
        subject.next({ data: { token: '', done: true, streamEnd: true } } as MessageEvent);
        subject.complete();   // ← NestJS closes the HTTP response here
      } else {
        responseIndex++;
        timer(2000).subscribe(streamNextResponse);  // 2 s pause then next response
      }
    }
  });
};
```

What travels over the wire for one response:

```
data: {"token":"Server-","done":false,"responseIndex":0}
      ↑ word 1, stream still going

data: {"token":"ask.","done":true,"responseIndex":0}
      ↑ last word — frontend hides the blinking cursor

(2 second silence)

data: {"token":"Unlike ","done":false,"responseIndex":1}
      ↑ new responseIndex — frontend creates a new chat bubble
```

After the last response, the terminal frame is sent:

```
data: {"token":"","done":true,"responseIndex":4,"streamEnd":true}
      ↑ frontend sees streamEnd=true, calls eventSource.close()
```

---

## Concept 4 — Proper cleanup (why it matters)

### The problem with orphaned timers

When a client disconnects mid-stream (navigates away, clicks Ask again, loses
Wi-Fi), NestJS unsubscribes from the Observable.  If you started timers without
tracking them, those timers keep firing and pushing into a Subject that nobody
is listening to — wasting CPU, and potentially causing bugs on reconnect.

### The fix — a subscription bag

```typescript
const subs = new Subscription();   // a container for all active subscriptions
let stopped = false;

const streamNextResponse = () => {
  if (stopped) return;              // guard: don't start new work after teardown

  const tick = timer(0, 80).subscribe(...);
  subs.add(tick);                   // register tick so it can be cancelled

  // ...inside the tick callback, when scheduling the pause:
  const pause = timer(2000).subscribe(streamNextResponse);
  subs.add(pause);                  // register pause too
};

// This runs when the client disconnects (subject.complete() or unsubscribe)
subject.subscribe({
  complete: () => {
    stopped = true;
    subs.unsubscribe();             // cancels ALL registered timers instantly
  },
});
```

`Subscription.add()` and `Subscription.unsubscribe()` are standard RxJS
patterns for managing a group of subscriptions as one unit.

---

## Module structure

```
src/
├── main.ts
│     Bootstrap the NestJS app.
│     Enables CORS so the React frontend (port 3001) can connect.
│
├── app.module.ts
│     Root module — imports EventsModule.
│
└── events/
    ├── events.module.ts
    │     Declares EventsController and EventsService as a unit.
    │
    ├── events.controller.ts
    │     Exposes GET /events with the @Sse() decorator.
    │     Sets X-Accel-Buffering: no to prevent proxy buffering.
    │
    └── events.service.ts
          Owns the stream logic:
          - Subject as a manual event bus
          - timer(0, 80) to emit words at 80 ms intervals
          - Subscription bag for clean teardown
          - streamEnd terminal frame + subject.complete()
```

---

## Getting started

### Prerequisites

- Node.js ≥ 18
- npm ≥ 9

### Install and run

```bash
npm install

npm run start       # start once
npm run start:dev   # watch mode — restarts on file changes
npm run start:prod  # production build
```

### Test the stream in your terminal

```bash
curl -N http://localhost:3000/events
```

The `-N` flag disables curl's buffering.  You will see each token print as it
arrives.  After all five responses the terminal prompt returns — the server
closed the connection cleanly.

---

## Things to try as a learner

**1. Slow down the stream** — change `timer(0, 80)` to `timer(0, 300)` in
`events.service.ts` and restart.  Tokens arrive noticeably slower.

**2. Add a sixth response** — append a string to the `RESPONSES` array.  No
other code needs to change.

**3. Watch cleanup in action** — click Ask, then immediately click Ask again
before the stream finishes.  The old stream is torn down, a new one starts.
Add a `console.log('tick')` inside the `tick` callback to verify the old timer
stops.

**4. See what the browser receives raw** — open DevTools → Network → click the
`events` request → EventStream tab.  You can watch each frame appear in
real-time.

---

## Key dependencies

| Package | Why it is used |
|---|---|
| `@nestjs/common` | `@Sse()`, `@Controller()`, `@Res()` decorators |
| `@nestjs/core` | NestJS runtime and dependency injection container |
| `rxjs` | `Subject`, `Subscription`, `timer`, `Observable` |
| `express` | Default HTTP adapter; `Response` type for header access |
