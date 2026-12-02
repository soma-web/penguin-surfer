import { describe, expect, it } from 'vitest';
import { controllerHost, hostWithoutPort, pickLanIp } from './net';

describe('pickLanIp', () => {
  const eth = { name: 'Ethernet', address: '192.168.178.121' };
  const vpn = { name: 'vEthernet (WSL)', address: '192.168.206.6' };
  const wifi = { name: 'WLAN', address: '10.0.0.7' };

  it('uses the interface of the default route', () => {
    expect(pickLanIp([vpn, eth], '192.168.178.121')).toBe('192.168.178.121');
  });
  it('prefers real adapters over virtual ones (case from the bug report)', () => {
    expect(pickLanIp([vpn, eth], null)).toBe('192.168.178.121');
  });
  it('ignores a default route through a virtual adapter', () => {
    expect(pickLanIp([vpn, wifi], '192.168.206.6')).toBe('10.0.0.7');
  });
  it('falls back to localhost without interfaces', () => {
    expect(pickLanIp([], null)).toBe('localhost');
  });
});

describe('controllerHost', () => {
  it('takes the IP the TV used', () => {
    expect(controllerHost('192.168.178.121:8080', '192.168.206.6')).toBe('192.168.178.121');
  });
  it('localhost -> detected LAN IP', () => {
    expect(controllerHost('localhost:8080', '192.168.178.121')).toBe('192.168.178.121');
    expect(controllerHost('127.0.0.1:8080', '192.168.178.121')).toBe('192.168.178.121');
    expect(controllerHost(undefined, '192.168.178.121')).toBe('192.168.178.121');
  });
  it('hostnames are kept (e.g. pc.fritz.box)', () => {
    expect(controllerHost('pc.fritz.box:8080', 'x')).toBe('pc.fritz.box');
  });
  it('hostWithoutPort handles IPv6', () => {
    expect(hostWithoutPort('[::1]:8080')).toBe('::1');
    expect(hostWithoutPort('example')).toBe('example');
  });
});
