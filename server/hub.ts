import { HTTPS_PORT, type AnyMsg, type ServerMsg } from '../src/shared/protocol';
import { controllerHost } from './net';

/** Minimal connection interface (WebSocket in production, a fake in tests). */
export interface Peer {
  send(data: string): void;
  close(): void;
  isOpen(): boolean;
  /** Host header of the connection (e.g. "192.168.178.121:8080"): which address the client used */
  host?: string;
}

interface Session { code: string; tv: Peer | null; phone: Peer | null; emptySince: number | null }

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{4}$`);

export interface HubOptions {
  host: string;
  random?: () => number;
  now?: () => number;
  /** Delete empty sessions after this many ms */
  ttlMs?: number;
}

/**
 * Session management: TV hosts, phone joins with a code, then all other messages
 * are relayed 1:1 between the two.
 */
export class Hub {
  private sessions = new Map<string, Session>();
  private links = new Map<Peer, { session: Session; role: 'tv' | 'phone' }>();
  private random: () => number;
  private now: () => number;
  private ttlMs: number;

  constructor(private opts: HubOptions) {
    this.random = opts.random ?? Math.random;
    this.now = opts.now ?? Date.now;
    this.ttlMs = opts.ttlMs ?? 10 * 60 * 1000;
  }

  get sessionCount() { return this.sessions.size; }

  private newCode(): string {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)];
      if (!this.sessions.has(c)) return c;
    }
  }

  private send(p: Peer | null, msg: ServerMsg | AnyMsg) {
    if (p && p.isOpen()) p.send(JSON.stringify(msg));
  }

  /** tvHost: address the TV used to reach us; it's guaranteed to be reachable in the LAN */
  controllerUrl(code: string, tvHost?: string) {
    return `https://${controllerHost(tvHost, this.opts.host)}:${HTTPS_PORT}/controller.html?s=${code}`;
  }

  handle(peer: Peer, raw: string) {
    let msg: AnyMsg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'host') {
      const wanted = typeof msg.code === 'string' ? msg.code.toUpperCase() : undefined;
      let s = wanted ? this.sessions.get(wanted) : undefined;
      if (!s) {
        const code = wanted && CODE_RE.test(wanted) ? wanted : this.newCode();
        s = { code, tv: null, phone: null, emptySince: null };
        this.sessions.set(code, s);
      }
      if (s.tv && s.tv !== peer) { this.links.delete(s.tv); s.tv.close(); }
      s.tv = peer; s.emptySince = null;
      this.links.set(peer, { session: s, role: 'tv' });
      this.send(peer, { t: 'hosted', code: s.code, controllerUrl: this.controllerUrl(s.code, peer.host) });
      this.send(peer, { t: 'peer', connected: !!s.phone });
      this.send(s.phone, { t: 'peer', connected: true });
      return;
    }

    if (msg.t === 'join') {
      const s = this.sessions.get(String(msg.code ?? '').toUpperCase());
      if (!s) { this.send(peer, { t: 'error', message: 'Spiel nicht gefunden. Scanne bitte den QR-Code auf dem Fernseher nochmal.' }); return; }
      if (s.phone && s.phone !== peer) { this.links.delete(s.phone); s.phone.close(); }
      s.phone = peer; s.emptySince = null;
      this.links.set(peer, { session: s, role: 'phone' });
      this.send(peer, { t: 'joined', code: s.code });
      this.send(peer, { t: 'peer', connected: !!s.tv });
      this.send(s.tv, { t: 'peer', connected: true });
      return;
    }

    // Relay: only known message types, only within the session
    const link = this.links.get(peer);
    if (!link) return;
    const target = link.role === 'tv' ? link.session.phone : link.session.tv;
    if (target && target.isOpen()) target.send(raw);
  }

  disconnect(peer: Peer) {
    const link = this.links.get(peer);
    if (!link) return;
    this.links.delete(peer);
    const s = link.session;
    if (link.role === 'tv' && s.tv === peer) { s.tv = null; this.send(s.phone, { t: 'peer', connected: false }); }
    if (link.role === 'phone' && s.phone === peer) { s.phone = null; this.send(s.tv, { t: 'peer', connected: false }); }
    if (!s.tv && !s.phone) s.emptySince = this.now();
  }

  /** Removes sessions that have been empty longer than ttlMs. Called periodically. */
  sweep() {
    const now = this.now();
    for (const [code, s] of this.sessions) {
      if (s.emptySince != null && now - s.emptySince > this.ttlMs) this.sessions.delete(code);
    }
  }
}
