import { Controller, Sse, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { EventsService } from './events.service';

/**
 * EventsController exposes the SSE endpoint at GET /events.
 *
 * The @Sse() decorator tells NestJS to:
 *   1. Set Content-Type to  text/event-stream
 *   2. Set Cache-Control to  no-cache
 *   3. Set Connection to  keep-alive
 *   4. Keep the HTTP response open and flush each Observable emission
 *      as a  data: <json>\n\n  SSE frame.
 *
 * The stream simulates a ChatGPT-style response: each word of a
 * pre-written answer is emitted as a separate token event so the
 * browser can render text as it arrives, word by word.
 */
@Controller()
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  /**
   * GET /events
   *
   * The @Res({ passthrough: true }) injection lets us touch the raw
   * Express Response if needed (e.g. to set extra headers) while still
   * letting NestJS manage the SSE lifecycle.
   */
  @Sse('events')
  streamEvents(
    @Res({ passthrough: true }) res: Response,
  ): Observable<MessageEvent> {
    // Extra header so proxies / CDN layers don't buffer the stream.
    res.setHeader('X-Accel-Buffering', 'no');

    return this.eventsService.getEventStream();
  }
}
