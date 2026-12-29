import WebSocket from 'ws';
import type { ServerWsMessage } from '@within-reason/shared';
export interface ConnectedClient {
  ws: WebSocket;
  roomId: string;
  memberId: string;
}

export function sendWs(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}
