import { describe, expect, it } from 'vitest';
import { Hub, type Peer } from './hub';

class FakePeer implements Peer {
  inbox: any[] = [];
  open = true;
  send(d: string) { this.inbox.push(JSON.parse(d)); }
  close() { this.open = false; }
  isOpen() { return this.open; }
  last(t?: string) { const list = t ? this.inbox.filter((m) => m.t === t) : this.inbox; return list[list.length - 1]; }
}

function setup(now = { t: 0 }) {
  const hub = new Hub({ host: '192.168.1.20', now: () => now.t, ttlMs: 1000 });
  const tv = new FakePeer();
  hub.handle(tv, JSON.stringify({ t: 'host' }));
  const code: string = tv.last('hosted').code;
  return { hub, tv, code, now };
}

describe('Hub', () => {
  it('TV host creates a 4-character code and the controller URL', () => {
    const { tv, code } = setup();
    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    expect(tv.last('hosted').controllerUrl).toBe(`https://192.168.1.20:8443/controller.html?s=${code}`);
    expect(tv.last('peer')).toEqual({ t: 'peer', connected: false });
  });

  it('QR URL uses the address the TV came through, otherwise the detected IP', () => {
    const hub = new Hub({ host: '192.168.206.6' });
    const tvLan = Object.assign(new FakePeer(), { host: '192.168.178.121:8080' });
    hub.handle(tvLan, JSON.stringify({ t: 'host' }));
    expect(tvLan.last('hosted').controllerUrl).toMatch(/^https:\/\/192\.168\.178\.121:8443\//);
    const tvLocal = Object.assign(new FakePeer(), { host: 'localhost:8080' });
    hub.handle(tvLocal, JSON.stringify({ t: 'host' }));
    expect(tvLocal.last('hosted').controllerUrl).toMatch(/^https:\/\/192\.168\.206\.6:8443\//);
  });

  it('phone join notifies both sides', () => {
    const { hub, tv, code } = setup();
    const phone = new FakePeer();
    hub.handle(phone, JSON.stringify({ t: 'join', code: code.toLowerCase() }));
    expect(phone.last('joined')).toEqual({ t: 'joined', code });
    expect(phone.last('peer')).toEqual({ t: 'peer', connected: true });
    expect(tv.last('peer')).toEqual({ t: 'peer', connected: true });
  });

  it('unknown code returns an error', () => {
    const { hub } = setup();
    const phone = new FakePeer();
    hub.handle(phone, JSON.stringify({ t: 'join', code: 'ZZZZ' }));
    expect(phone.last().t).toBe('error');
  });

  it('relays input from the phone to the TV and game messages back', () => {
    const { hub, tv, code } = setup();
    const phone = new FakePeer();
    hub.handle(phone, JSON.stringify({ t: 'join', code }));
    hub.handle(phone, JSON.stringify({ t: 'input', s: 0.5, p: 0, a: 7 }));
    expect(tv.last('input')).toEqual({ t: 'input', s: 0.5, p: 0, a: 7 });
    hub.handle(tv, JSON.stringify({ t: 'game', phase: 'playing', score: 3 }));
    expect(phone.last('game')).toEqual({ t: 'game', phase: 'playing', score: 3 });
  });

  it('does not relay without joining, and ignores broken JSON', () => {
    const { hub, tv } = setup();
    const stranger = new FakePeer();
    hub.handle(stranger, JSON.stringify({ t: 'input', s: 1, p: 0, a: 0 }));
    hub.handle(stranger, '{kaputt');
    expect(tv.inbox.filter((m) => m.t === 'input')).toHaveLength(0);
  });

  it('TV reconnect with the same code keeps the session', () => {
    const { hub, tv, code } = setup();
    const phone = new FakePeer();
    hub.handle(phone, JSON.stringify({ t: 'join', code }));
    hub.disconnect(tv);
    expect(phone.last('peer')).toEqual({ t: 'peer', connected: false });
    const tv2 = new FakePeer();
    hub.handle(tv2, JSON.stringify({ t: 'host', code }));
    expect(tv2.last('hosted').code).toBe(code);
    expect(tv2.last('peer')).toEqual({ t: 'peer', connected: true });
    expect(phone.last('peer')).toEqual({ t: 'peer', connected: true });
  });

  it('a second phone replaces the first one', () => {
    const { hub, tv, code } = setup();
    const p1 = new FakePeer();
    const p2 = new FakePeer();
    hub.handle(p1, JSON.stringify({ t: 'join', code }));
    hub.handle(p2, JSON.stringify({ t: 'join', code }));
    expect(p1.open).toBe(false);
    hub.handle(p2, JSON.stringify({ t: 'input', s: -1, p: 0, a: -14 }));
    expect(tv.last('input').s).toBe(-1);
  });

  it('sweep deletes sessions only after the TTL once they are empty', () => {
    const { hub, tv, now } = setup();
    hub.disconnect(tv);
    now.t = 500; hub.sweep();
    expect(hub.sessionCount).toBe(1);
    now.t = 1500; hub.sweep();
    expect(hub.sessionCount).toBe(0);
  });
});
