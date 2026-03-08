import type { Response } from 'express';
import { Observable } from 'rxjs';
import { EventsService } from './events.service';
export declare class EventsController {
    private readonly eventsService;
    constructor(eventsService: EventsService);
    streamEvents(res: Response): Observable<MessageEvent>;
}
