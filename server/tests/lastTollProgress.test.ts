import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { ClientWsMessage, RoomState, ServerWsMessage } from '@within-reason/shared';
import { createServerApp, type MatchControllerContext } from '../src/index.js';

it('unlocks campaign missions for the playing accounts across HTTP, WebSocket and match attempts', async () => {
  const root = path.resolve('.test-sandbox');
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(path.join(root, 'last-toll-progress-'));
  const sockets: WebSocket[] = [];
  const attempts: MatchControllerContext[] = [];
  let code: string;
  const app = createServerApp({
    hostSecret: 'legacy-test-only', adminToken: 'test-bootstrap',
    assetCacheDir: dir, barDataDir: dir, archiveDir: path.join(dir, 'archive'),
    metricsDbPath: path.join(dir, 'metrics.sqlite'),
    accounts: {
      file: path.join(dir, 'accounts.sqlite'),
      send: async message => { code = message.text.match(/^\d{6}$/m)![0]; },
    },
    matchController: {
      async startMatch(ctx) { attempts.push(ctx); ctx.emitStatus('LIVE'); },
      async stopMatch() {},
    },
  });
  try {
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const base = 'http://127.0.0.1:' + (app.server.address() as AddressInfo).port;
    function api(route: string, cookie = '', body?: object, headers = {}, method = body ? 'POST' : 'GET') {
      return fetch(base + '/api/' + route, {
        method, headers: { cookie, 'content-type': 'application/json', ...headers },
        body: body && JSON.stringify(body),
      });
    }
    async function signup(name: string) {
      const proof = await api('account/code', '', { email: name + '@example.org' });
      const { challenge } = await proof.json() as { challenge: string };
      const verified = await api('account/verify', '', { challenge, code });
      const { registration } = await verified.json() as { registration: string };
      const response = await api('account/register', '', { registration, name });
      expect(response.ok).toBe(true);
      const { account } = await response.json() as { account: { id: string } };
      const cookie = response.headers.getSetCookie().find(c => c.startsWith('within_reason_account='))!;
      return { id: account.id, cookie: cookie.split(';')[0] };
    }
    const host = await signup('Mara');
    const viewer = await signup('Nel');
    const guest = await signup('Pip');
    const grant = await api('admin/accounts/' + host.id, '', { admin: false, can_host: true },
      { authorization: 'Bearer test-bootstrap' }, 'PATCH');
    expect(grant.ok).toBe(true);
    const create = (mission: string) => api('rooms', host.cookie, {
      mode: 'custom', gameMode: 'lasttoll', modOptions: { lt_mission: mission },
    });
    const locked = await create('2');
    expect(locked.status).toBe(403);
    expect(await locked.json()).toMatchObject({ error: 'CAMPAIGN_MISSION_LOCKED' });
    const created = await create('1');
    expect(created.status).toBe(201);
    const { roomId, hostToken } = await created.json() as { roomId: string; hostToken: string };
    const room = 'rooms/' + roomId;
    async function connect(cookie: string, token: string) {
      const url = base.replace('http:', 'ws:') + '/ws?room=' + roomId + '&token=' + encodeURIComponent(token);
      const ws = new WebSocket(url, { headers: { cookie } });
      sockets.push(ws);
      let state: RoomState;
      const errors: string[] = [];
      ws.on('message', raw => {
        const msg = JSON.parse(raw.toString()) as ServerWsMessage;
        if (msg.type === 'room_state') state = msg.state;
        if (msg.type === 'error') errors.push(msg.code);
      });
      await once(ws, 'open');
      await vi.waitFor(() => expect(state?.roomId).toBe(roomId));
      return {
        state: () => state, errors,
        send: (message: ClientWsMessage) => ws.send(JSON.stringify(message)),
        async roomState() {
          const response = await api(room, cookie, undefined, { authorization: 'Bearer ' + token });
          expect(response.ok).toBe(true);
          return (await response.json() as { state: RoomState }).state;
        },
        async session() { return (await api('auth/status', cookie)).json(); },
        async browser() { return (await api('rooms', cookie)).json(); },
      };
    }
    async function join(cookie: string, asSpectator: boolean) {
      const response = await api(room + '/join', cookie, { asSpectator });
      expect(response.status).toBe(200);
      const joined = await response.json() as { joinedAsSpectator: boolean; joinToken: string };
      expect(joined.joinedAsSpectator).toBe(asSpectator);
      return connect(cookie, joined.joinToken);
    }
    const a = await connect(host.cookie, hostToken);
    // Interleave a spectator so the second commander's player number differs from their team ID.
    const spectator = await join(viewer.cookie, true);
    const b = await join(guest.cookie, false);
    const clients = [a, spectator, b];
    async function start() {
      const index = attempts.length;
      for (const client of clients) client.send({ type: 'set_ready', ready: true });
      await vi.waitFor(() => expect(a.state().members.filter(m => m.ready)).toHaveLength(3));
      a.send({ type: 'start_match' });
      await vi.waitFor(() => expect(attempts.length).toBe(index + 1), { timeout: 5000 });
      const ctx = attempts[index];
      expect(ctx.onCampaignVictory).toBeTypeOf('function');
      return ctx;
    }
    function finish(ctx: MatchControllerContext) {
      ctx.emitStatus('STOPPED');
      ctx.onCleanupComplete?.(ctx.attemptId);
    }
    async function checkProgress(completed: number[]) {
      const unlocked = Math.min(completed[0], completed[2]) + 1;
      for (const [i, client] of clients.entries()) {
        const expected = { campaignCompleted: completed[i], customLobby: { campaignUnlocked: unlocked } };
        await vi.waitFor(() => expect(client.state()).toMatchObject(expected));
        expect(await client.roomState()).toMatchObject(expected);
        const campaignProgress = { lasttoll: completed[i] };
        expect(await client.session()).toMatchObject({ account: { campaignProgress } });
        expect(await client.browser()).toMatchObject({ access: { campaignProgress } });
      }
    }

    const abandoned = await start();
    finish(abandoned);
    const current = await start();
    expect(current.customScriptInput?.players).toMatchObject([
      { playerNum: 0, spectator: false }, { playerNum: 1, spectator: true }, { playerNum: 2, spectator: false },
    ]);
    abandoned.onCampaignVictory?.([0, 1, 2]);
    await checkProgress([0, 0, 0]);
    current.onCampaignVictory?.([0, 1, 2]);
    current.onCampaignVictory?.([0, 1, 2]);
    finish(current);
    await checkProgress([1, 0, 1]);

    const replay = await start();
    expect(replay.customScriptInput?.modOptions.lt_mission).toBe('1');
    replay.onCampaignVictory?.([0, 2]);
    finish(replay);
    await checkProgress([1, 0, 1]);
    const select = (mission: string) => a.send({ type: 'set_mod_options', updates: { lt_mission: mission } });
    select('3');
    await vi.waitFor(() => expect(a.errors).toEqual(['CAMPAIGN_MISSION_LOCKED']));
    select('2');
    await vi.waitFor(() => expect(a.state().customLobby?.modOptions.lt_mission).toBe('2'));
    const next = await start();
    expect(next.customScriptInput?.modOptions.lt_mission).toBe('2');
    next.onCampaignVictory?.([0]);
    finish(next);
    await checkProgress([2, 0, 1]);

    // In a fresh room the second seat is open, but a client cannot grant itself access.
    const third = await create('3');
    expect(third.status).toBe(201);
    const fresh = await third.json() as { roomId: string };
    const forged = await api('rooms/' + fresh.roomId + '/join', viewer.cookie, {
      asSpectator: false, campaignCompleted: 9, campaignProgress: { lasttoll: 9 },
    });
    expect(forged.status).toBe(200);
    expect(await forged.json()).toMatchObject({
      joinedAsSpectator: true, state: { campaignCompleted: 0, customLobby: { campaignUnlocked: 3 } },
    });
  } finally {
    // Exercise server shutdown while disconnect handlers still need the accounts database.
    for (const socket of sockets) socket.terminate();
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
