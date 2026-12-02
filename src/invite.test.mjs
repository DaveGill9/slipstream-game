import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inviteLink } from './network.ts';

test('invites reject local-only addresses in either the game or server URL', () => {
  const publicPage = 'https://game.example/';
  const publicServer = 'wss://race.example/race';
  for (const host of ['localhost', 'localhost.', 'test.localhost', '127.0.0.1', '127.0.0.2', '[::1]', '0.0.0.0']) {
    assert.throws(() => inviteLink(`http://${host}:8080/`, publicServer, 'C7DE03'), /local-only/);
    assert.throws(() => inviteLink(publicPage, `ws://${host}:8080/race`, 'C7DE03'), /local-only/);
  }
});

test('public invites retain the exact endpoint and room, removing old query data', () => {
  const endpoint = 'wss://test-tunnel.trycloudflare.com/race';
  const link = new URL(inviteLink('https://game.example/?room=OLD&debug=1#old', endpoint, 'C7DE03'));
  assert.equal(link.origin, 'https://game.example');
  assert.equal(link.searchParams.get('server'), endpoint);
  assert.equal(link.searchParams.get('room'), 'C7DE03');
  assert.equal(link.searchParams.size, 2);
  assert.equal(link.hash, '');
});

test('LAN invites can still use a reachable host LAN address', () => {
  const link = new URL(inviteLink('http://192.168.1.10:8080/', 'ws://192.168.1.10:8080/race', 'C7DE03'));
  assert.equal(link.hostname, '192.168.1.10');
  assert.equal(link.searchParams.get('server'), 'ws://192.168.1.10:8080/race');
});
