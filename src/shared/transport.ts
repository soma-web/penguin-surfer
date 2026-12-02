import { WS_PATH, type AnyMsg } from './protocol';

type Handler = (msg: AnyMsg) => void;

/**
 * Connection abstraction. Right now a WebSocket to the local server;
 * later can be swapped for WebRTC/PeerJS without changing game code.
 */
export interface Transport {
  send(msg: AnyMsg): void;
  onMessage(h: Handler): void;
  onStatus(h: (open: boolean) => void): void;
}

export class WsTransport implements Transport {
  private ws: WebSocket | null = null;
  private handlers: Handler[] = [];
  private statusHandlers: ((open: boolean) => void)[] = [];
  private queue: string[] = [];
  private retry = 0;

  /** hello: sent on every (re)connect, e.g. host or join */
  constructor(private hello: () => AnyMsg) {
    this.connect();
  }

  private connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}${WS_PATH}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify(this.hello()));
      for (const q of this.queue) ws.send(q);
      this.queue = [];
      this.statusHandlers.forEach((h) => h(true));
    };
    ws.onmessage = (ev) => {
      let msg: AnyMsg;
      try { msg = JSON.parse(ev.data as string); } catch { return; }
      this.handlers.forEach((h) => h(msg));
    };
    ws.onclose = () => {
      this.statusHandlers.forEach((h) => h(false));
      const delay = Math.min(5000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  send(msg: AnyMsg) {
    const data = JSON.stringify(msg);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(data);
    else if (msg.t !== 'input') this.queue.push(data); // drop stale inputs
  }

  onMessage(h: Handler) { this.handlers.push(h); }
  onStatus(h: (open: boolean) => void) { this.statusHandlers.push(h); }
}
