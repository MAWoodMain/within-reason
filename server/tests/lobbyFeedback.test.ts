import { expect, it } from 'vitest';
import { connectWs, startCustomTestApp, HOST_SECRET } from './fixtures/customRoom.js';

it('sends incremental state only to opted-in sockets and confirms each accepted action once', async () => {
  const { baseUrl, wsBaseUrl } = await startCustomTestApp();
  const res = await fetch(baseUrl + '/api/rooms', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-host-secret': HOST_SECRET },
    body: JSON.stringify({ mode: 'custom', hostName: 'Host', mapName: 'Supreme Isthmus v2.1' }),
  });
  expect(res.status).toBe(201);
  const { roomId, hostToken } = await res.json() as {roomId: string; hostToken: string};
  const url = wsBaseUrl + '/ws?room=' + roomId + '&token=' + encodeURIComponent(hostToken);
  const full = await connectWs(url);
  const live = await connectWs(url + '&sync=1');
  try {
    const snapshot = await live.waitForMessage(m => m.type === 'room_state');
    if (snapshot.type !== 'room_state') throw Error();
    expect(snapshot.revision).toBe(1);
    const ready = !snapshot.state.members[0].ready;
    function action(id: number, value: unknown) {
      live.ws.send(JSON.stringify({ type: 'lobby_action', id, command: { type: 'set_ready', ready: value } }));
    }
    action(1, ready);
    action(1, !ready);
    action(2, 'invalid');
    expect(await live.waitForMessage(m => m.type === 'error')).toMatchObject({ actionId: 2, code: 'INVALID_MESSAGE' });
    expect(await live.waitForMessage(m => m.type === 'action_applied')).toMatchObject({ id: 1 });
    const patches = live.messages.filter(m => m.type === 'room_patch');
    expect(patches).toHaveLength(1);
    expect(patches[0]).toMatchObject({ revision: 2, changes: { members: [{ ready }] } });
    expect(patches[0].changes).not.toHaveProperty('customLobby');
    await full.waitForMessage(m => m.type === 'room_state' && m.state.members[0].ready === ready);
    expect(full.messages.some(m => m.type === 'action_applied' || m.type === 'room_patch')).toBe(false);
  } finally {
    full.ws.close();
    live.ws.close();
  }
});
