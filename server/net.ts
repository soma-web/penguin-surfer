import os from 'node:os';
import dgram from 'node:dgram';

export interface Iface { name: string; address: string }

/** Virtual/VPN adapters that are usually not reachable from the home Wi-Fi */
const VIRTUAL = /vethernet|virtualbox|vmware|vmnet|hyper-v|wsl|docker|vbox|tailscale|zerotier|wireguard|tap|tun|hamachi|bluetooth|loopback|npcap/i;

export function localIpv4(): Iface[] {
  const out: Iface[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const ni of list ?? []) if (ni.family === 'IPv4' && !ni.internal) out.push({ name, address: ni.address });
  }
  return out;
}

/**
 * Picks the most likely LAN IP.
 * 1. the IP of the interface the default route runs through (routeIp), if it isn't virtual
 * 2. otherwise: real adapters before virtual ones, private ranges before others
 */
export function pickLanIp(ifaces: Iface[], routeIp?: string | null): string {
  const isPrivate = (ip: string) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  const route = ifaces.find((i) => i.address === routeIp);
  if (route && !VIRTUAL.test(route.name) && isPrivate(route.address)) return route.address;
  const score = (i: Iface) => (VIRTUAL.test(i.name) ? 0 : 10) + (isPrivate(i.address) ? 5 : 0) + (i.address === routeIp ? 1 : 0);
  const sorted = [...ifaces].sort((a, b) => score(b) - score(a));
  return sorted[0]?.address ?? 'localhost';
}

/** Source IP of the default route (UDP "connect" doesn't send any packets). null if offline. */
export function defaultRouteIp(): Promise<string | null> {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const done = (ip: string | null) => { try { s.close(); } catch { /* already closed */ } resolve(ip); };
    s.on('error', () => done(null));
    try {
      s.connect(53, '1.1.1.1', () => {
        try { done(s.address().address); } catch { done(null); }
      });
    } catch { done(null); }
    setTimeout(() => done(null), 500).unref();
  });
}

/** Strips the port from a Host header ("192.168.1.5:8080" -> "192.168.1.5", "[::1]:80" -> "::1") */
export function hostWithoutPort(host: string | undefined): string | null {
  if (!host) return null;
  const m = host.match(/^\[([^\]]+)\](?::\d+)?$/) ?? host.match(/^([^:]+)(?::\d+)?$/);
  return m ? m[1] : null;
}

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0)$/i;

/**
 * Host for the controller URL in the QR code: whichever address the TV used to reach the server.
 * That address is guaranteed to be reachable in the network. Only for localhost do we fall back to the detected LAN IP.
 */
export function controllerHost(tvHost: string | undefined, fallback: string): string {
  const h = hostWithoutPort(tvHost);
  if (!h || LOOPBACK.test(h)) return fallback;
  return h;
}
