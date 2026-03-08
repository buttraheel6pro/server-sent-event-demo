import { Observable } from 'rxjs';
export interface TokenEvent {
    token: string;
    done: boolean;
    responseIndex: number;
    streamEnd?: boolean;
}
export declare class EventsService {
    getEventStream(): Observable<MessageEvent>;
}
