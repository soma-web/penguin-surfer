import express from 'express';
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { generate } from 'selfsigned';
import { HTTP_PORT, HTTPS_PORT, WS_PATH } from '../src/shared/protocol';
import { Hub, type Peer } from './hub';
import { defaultRouteIp, localIpv4, pickLanIp } from './net';

const ROOT = path.resolve(import.meta.dirname, '..');
const PROD = process.argv.includes('--prod');

// ---------- Self-signed certificate (for gyro on the phone, HTTPS is required) ----------
async function loadCert(ips: string[]) {
  const ip = [...new Set(ips)].sort().join(',');
  const dir = process.env.CERT_DIR || path.join(ROOT, 'certs');
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  const metaFile = path.join(dir, 'meta.json');
  try {
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    if (meta.ip === ip && new Date(meta.expires) > new Date()) {
      return { key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) };
    }
  } catch { /* generate a new one */ }

  console.log(`Generating a self-signed certificate for ${ip} ...`);
  const notAfterDate = new Date(Date.now() + 365 * 24 * 3600 * 1000);
  const altNames: { type: 2 | 7; value?: string; ip?: string }[] = [
    { type: 2, value: 'localhost' },
    { type: 7, ip: '127.0.0.1' },
  ];
  for (const a of new Set(ips)) {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(a)) { if (a !== '127.0.0.1') altNames.push({ type: 7, ip: a }); }
    else if (a !== 'localhost') altNames.push({ type: 2, value: a });
  }
  const pems = await generate([{ name: 'commonName', value: 'Surfer Local' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate,
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames },
    ],
  });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(keyFile, pems.private);
  fs.writeFileSync(certFile, pems.cert);
  fs.writeFileSync(metaFile, JSON.stringify({ ip, expires: notAfterDate.toISOString() }));
  return { key: pems.private, cert: pems.cert };
}

// ---------- WebSocket -> Hub ----------
function attachWs(wss: WebSocketServer, hub: Hub) {
  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    const peer: Peer = {
      host: req.headers.host,
      send: (d) => ws.send(d),
      close: () => ws.close(),
      isOpen: () => ws.readyState === WebSocket.OPEN,
    };
    ws.on('message', (raw) => hub.handle(peer, raw.toString()));
    ws.on('close', () => hub.disconnect(peer));
  });
}

// ---------- App ----------
async function main() {
  const ifaces = localIpv4();
  const ip = process.env.PUBLIC_HOST || pickLanIp(ifaces, await defaultRouteIp());
  const app = express();

  if (PROD) {
    app.use(express.static(path.join(ROOT, 'dist')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      root: ROOT,
      appType: 'mpa',
      server: { middlewareMode: true, hmr: false, ws: false },
    });
    // Without HMR the Vite client still tries to open a socket (console errors on TV/phone).
    // We don't need live reload, so serve an empty client instead.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(
        'const noop=()=>{};export const createHotContext=()=>({accept:noop,dispose:noop,prune:noop,invalidate:noop,on:noop,off:noop,send:noop,data:{}});' +
        'export const injectQuery=(u)=>u;export const updateStyle=noop;export const removeStyle=noop;export class ErrorOverlay{}',
      );
    });
    app.use(vite.middlewares);
  }

  const tls = await loadCert([ip, ...ifaces.map((i) => i.address)]);
  const httpServer = http.createServer(app);
  const httpsServer = https.createServer(tls, app);

  const wss = new WebSocketServer({ noServer: true });
  const hub = new Hub({ host: ip });
  setInterval(() => hub.sweep(), 60 * 1000).unref();
  attachWs(wss, hub);
  for (const srv of [httpServer, httpsServer]) {
    srv.on('upgrade', (req, socket, head) => {
      if (req.url?.startsWith(WS_PATH)) wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
      else socket.destroy();
    });
  }

  httpServer.listen(HTTP_PORT, '0.0.0.0');
  httpsServer.listen(HTTPS_PORT, '0.0.0.0');

  console.log('\n  🐧 Surfer is running' + (PROD ? ' (production)' : ' (dev)'));
  console.log(`  TV:          http://${ip}:${HTTP_PORT}   (or http://localhost:${HTTP_PORT})`);
  console.log(`  Controller:  https://${ip}:${HTTPS_PORT}/controller.html  (QR code on the TV)`);
  console.log(`  Interfaces:  ${ifaces.map((i) => `${i.name}=${i.address}`).join(', ') || '–'}`);
  console.log('  If the IP is wrong: open the TV directly via the correct IP (the QR code follows it) or set PUBLIC_HOST.\n');
}

main().catch((e) => { console.error(e); process.exit(1); });
