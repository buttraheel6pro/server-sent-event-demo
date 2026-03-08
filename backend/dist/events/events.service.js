"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EventsService = void 0;
const common_1 = require("@nestjs/common");
const rxjs_1 = require("rxjs");
const RESPONSES = [
    'Server-Sent Events keep a single HTTP connection open and let the server push data to the browser whenever it wants, without the client having to ask.',
    'Unlike WebSockets, SSE is one-directional — only the server sends data. That simplicity makes it perfect for feeds, notifications, and streaming AI responses.',
    'The browser has a built-in EventSource API that handles SSE natively. It parses the text/event-stream frames and fires an onmessage callback for every event.',
    'NestJS supports SSE out of the box with the @Sse() decorator. You return an RxJS Observable and NestJS flushes each emission as a data: frame over the open connection.',
    'If the connection drops, EventSource automatically reconnects and sends the Last-Event-ID header so the server knows where to resume — just like a real AI chat client.',
];
let EventsService = class EventsService {
    getEventStream() {
        const subject = new rxjs_1.Subject();
        const subs = new rxjs_1.Subscription();
        let responseIndex = 0;
        let stopped = false;
        const streamNextResponse = () => {
            if (stopped)
                return;
            const text = RESPONSES[responseIndex];
            const words = text.split(' ');
            let wordIndex = 0;
            const tick = (0, rxjs_1.timer)(0, 80).subscribe(() => {
                const isLastWord = wordIndex === words.length - 1;
                const isLastResponse = responseIndex === RESPONSES.length - 1;
                const payload = {
                    token: words[wordIndex] + (isLastWord ? '' : ' '),
                    done: isLastWord,
                    responseIndex,
                };
                subject.next({ data: payload });
                wordIndex++;
                if (isLastWord) {
                    subs.remove(tick);
                    tick.unsubscribe();
                    if (isLastResponse) {
                        const terminal = {
                            token: '',
                            done: true,
                            responseIndex,
                            streamEnd: true,
                        };
                        subject.next({ data: terminal });
                        subject.complete();
                    }
                    else {
                        responseIndex++;
                        const pause = (0, rxjs_1.timer)(2000).subscribe(streamNextResponse);
                        subs.add(pause);
                    }
                }
            });
            subs.add(tick);
        };
        subject.subscribe({
            complete: () => {
                stopped = true;
                subs.unsubscribe();
            },
        });
        streamNextResponse();
        return subject.asObservable();
    }
};
exports.EventsService = EventsService;
exports.EventsService = EventsService = __decorate([
    (0, common_1.Injectable)()
], EventsService);
//# sourceMappingURL=events.service.js.map