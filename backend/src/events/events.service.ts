import { Injectable } from '@nestjs/common';
import { Observable, Subject, Subscription, timer } from 'rxjs';

/**
 * A predefined set of "AI responses" that get streamed token-by-token,
 * simulating the way ChatGPT streams its output over SSE.
 *
 * Each response is split on spaces so every word becomes a separate SSE frame.
 * The final frame of each response carries { done: true }.
 * After ALL responses have been sent, a terminal frame { streamEnd: true } is
 * emitted and the Observable completes — NestJS closes the HTTP response and
 * the client tears down its EventSource automatically.
 */
const RESPONSES = [
  'Server-Sent Events keep a single HTTP connection open and let the server push data to the browser whenever it wants, without the client having to ask.',
  'Unlike WebSockets, SSE is one-directional — only the server sends data. That simplicity makes it perfect for feeds, notifications, and streaming AI responses.',
  'The browser has a built-in EventSource API that handles SSE natively. It parses the text/event-stream frames and fires an onmessage callback for every event.',
  'NestJS supports SSE out of the box with the @Sse() decorator. You return an RxJS Observable and NestJS flushes each emission as a data: frame over the open connection.',
  'If the connection drops, EventSource automatically reconnects and sends the Last-Event-ID header so the server knows where to resume — just like a real AI chat client.',
];

export interface TokenEvent {
  token: string;
  done: boolean;
  responseIndex: number;
  streamEnd?: boolean;
}

@Injectable()
export class EventsService {
  /**
   * Returns an Observable that streams every RESPONSE once, word-by-word,
   * then completes — opening the connection on demand and closing it cleanly
   * when all content has been delivered.
   *
   * Timeline:
   *   token: "Server-"  done: false  streamEnd: undefined   (response 0, word 0)
   *   ...
   *   token: "ask."     done: true   streamEnd: undefined   (response 0, last word)
   *   (2 s pause)
   *   token: "Unlike"   done: false  streamEnd: undefined   (response 1, word 0)
   *   ...
   *   token: "client."  done: true   streamEnd: undefined   (response 4, last word)
   *   token: ""         done: true   streamEnd: true        ← terminal frame
   *   Observable completes → NestJS closes the response
   */
  getEventStream(): Observable<MessageEvent> {
    const subject = new Subject<MessageEvent>();

    // Master subscription bag — every timer we start is registered here.
    // When the client disconnects, NestJS unsubscribes from the Observable
    // which triggers the teardown logic below and cancels all pending timers.
    const subs = new Subscription();

    let responseIndex = 0;
    let stopped = false;

    const streamNextResponse = () => {
      // If the client already disconnected while we were in the 2 s pause,
      // do not start another tick timer.
      if (stopped) return;

      const text = RESPONSES[responseIndex];
      const words = text.split(' ');
      let wordIndex = 0;

      // Emit one word every 80 ms to mimic a realistic typing speed
      const tick = timer(0, 80).subscribe(() => {
        const isLastWord = wordIndex === words.length - 1;
        const isLastResponse = responseIndex === RESPONSES.length - 1;

        const payload: TokenEvent = {
          token: words[wordIndex] + (isLastWord ? '' : ' '),
          done: isLastWord,
          responseIndex,
        };

        subject.next({ data: payload } as MessageEvent);
        wordIndex++;

        if (isLastWord) {
          subs.remove(tick);
          tick.unsubscribe();

          if (isLastResponse) {
            // All responses delivered — emit terminal frame then complete
            const terminal: TokenEvent = {
              token: '',
              done: true,
              responseIndex,
              streamEnd: true,
            };
            subject.next({ data: terminal } as MessageEvent);
            subject.complete();
          } else {
            responseIndex++;
            // Pause 2 s before starting the next response
            const pause = timer(2000).subscribe(streamNextResponse);
            subs.add(pause);
          }
        }
      });

      subs.add(tick);
    };

    // Teardown: called by NestJS when the client disconnects at any point
    subject.subscribe({
      complete: () => {
        stopped = true;
        subs.unsubscribe();
      },
    });

    streamNextResponse();

    return subject.asObservable();
  }
}
