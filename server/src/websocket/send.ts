import WebSocket from 'ws';
import type { RoomState, ServerWsMessage } from '@within-reason/shared';
export interface ConnectedClient {
  ws: WebSocket;
  roomId: string;
  memberId: string;
}

// Compare the actual per-member wire values. Never share a baseline between
// connections or retain references to mutable room objects.
type Field = keyof RoomState;
const streams = new WeakMap<WebSocket, { revision: number; fields?: Map<Field, string> }>();
export function enablePatches(ws: WebSocket) {
  streams.set(ws, { revision: 0 });
}

export function sendWs(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  const stream = streams.get(ws);
  if (stream && msg.type === 'room_state') {
    const fields = new Map<Field, string>();
    const changes: Partial<RoomState> = {};
    for (const key of Object.keys(msg.state) as Field[]) {
      const value = JSON.stringify(msg.state[key]);
      if (value === undefined) continue;
      fields.set(key, value);
      if (stream.fields?.get(key) !== value) Object.assign(changes, { [key]: msg.state[key] });
    }
    const previous = stream.fields;
    stream.fields = fields;
    if (previous) {
      const removed = [...previous.keys()].filter(key => !fields.has(key));
      if (!removed.length && !Object.keys(changes).length) return;
      msg = { type: 'room_patch', revision: ++stream.revision, changes, removed };
    } else msg = { ...msg, revision: ++stream.revision };
  } else if (stream && (msg.type === 'match_status' || msg.type === 'chat_message')) {
    // These messages independently change the client's room view.
    stream.fields = undefined;
  }
  ws.send(JSON.stringify(msg));
}
