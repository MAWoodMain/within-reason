import express, { type NextFunction, type Request, type Response } from 'express';

import {
  launcherRequirement,
  type CustomGameMode,
  type ServerWsMessage,
} from '@within-reason/shared';

import { managedMapForMatch } from '../orchestrator/matchRunner.js';
import { RoomError, RoomManager } from '../rooms/roomManager.js';

import type { ServerAppOptions } from '../index.js';
import { sendWs, type ConnectedClient } from '../websocket/send.js';

import { isLauncherVersionOutdated } from '../clientCompatibility.js';
export { MIN_RECOMMENDED_LAUNCHER_VERSION, isLauncherVersionOutdated } from '../clientCompatibility.js';

export function registerLaunchRoutes({
  app,
  resolveRoomMemberAuth,
  sendUnauthorized,
  options,
  roomManager,
  clients,
  showLightweightLauncher,
}: {
  app: express.Express;
  resolveRoomMemberAuth: (
    req: Request,
    roomId: string,
  ) => {
    token: string;
    memberId: string;
    isHost: boolean;
    isEditor: boolean;
    displayName: string;
    expiresAt: number;
    sessionId: string | null;
  } | null;
  sendUnauthorized: (
    res: Response,
    message: string,
    statusCode?: number,
    errorCode?: string,
  ) => void;
  options: ServerAppOptions;
  roomManager: RoomManager;
  clients: Set<ConnectedClient>;
  showLightweightLauncher: boolean;
}) {
  app.get(
    '/api/rooms/:id/launch',
    async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
      try {
        const roomId = req.params.id;
        const memberAuth = resolveRoomMemberAuth(req, roomId);
        if (!memberAuth) {
          sendUnauthorized(res, 'Valid join token required');
          return;
        }
        const hostIp = options.hostIp ?? (req.hostname || '127.0.0.1');
        let payload;
        try {
          payload = roomManager.getLaunchPayload(roomId, memberAuth.token, hostIp);
        } catch (err) {
          if (
            err instanceof RoomError &&
            (err.code === 'UNAUTHORIZED' || err.code === 'ROOM_NOT_FOUND')
          ) {
            sendUnauthorized(res, err.message, err.statusCode, err.code);
            return;
          }
          throw err;
        }
        const roomStateForLaunch = roomManager.getRoomState(roomId);
        const launchGameMode: CustomGameMode =
          roomStateForLaunch.customLobby?.gameMode ?? 'standard';
        const map = managedMapForMatch(
          launchGameMode,
          payload.mapName,
          roomStateForLaunch.customLobby?.modOptions.lt_mission,
        );
        if (map) {
          payload = {
            ...payload,
            managedMap: {
              ...map,
              downloadUrl: `/api/rooms/${encodeURIComponent(roomId)}/maps/${map.fileName}`,
            },
          };
        }
        const auth = memberAuth;
        const clientHint =
          (req.header('x-within-reason-client') ?? req.header('x-bar-resume-client'))
            ?.trim()
            .toLowerCase() ?? '';
        if (auth && clientHint !== 'web-preview') {
          const newVer = req.header('x-within-reason-launcher-version')?.trim() ?? '';
          const legacyVer = req.header('x-bar-resume-launcher-version')?.trim() ?? '';
          const rawVer = newVer || legacyVer;
          const ua = req.header('user-agent')?.trim() ?? '';
          const isLegacyClient =
            (!newVer && legacyVer.length > 0) || /^bar-resume-launcher\//i.test(ua);
          const isNativeLauncher =
            rawVer.length > 0 ||
            /^(within-reason-launcher\/|bar-resume-launcher\/|Go-http-client\/)/i.test(ua);
          if (isNativeLauncher) {
            const uaMatch = /^(?:within-reason-launcher|bar-resume-launcher)\/([^\s]+)/i.exec(ua);
            const launcherVersion = rawVer.length > 0 ? rawVer : uaMatch ? uaMatch[1] : null;
            const { minimum, feature } = launcherRequirement(map ? launchGameMode : undefined);
            const outdated = isLegacyClient || isLauncherVersionOutdated(launcherVersion, minimum);
            const handshakeMsg: ServerWsMessage = {
              type: 'launcher_handshake',
              launcherVersion,
              minRecommendedVersion: minimum,
              outdated,
              ...(map && outdated ? { blockedMap: map.name } : {}),
            };
            for (const c of clients) {
              if (c.roomId === roomId && c.memberId === auth.memberId) {
                sendWs(c.ws, handshakeMsg);
              }
            }
            if (map && outdated) {
              res.status(426).json({
                error: 'LAUNCHER_UPDATE_REQUIRED',
                minRecommendedVersion: minimum,
                feature,
                mapName: map.name,
                message: showLightweightLauncher
                  ? `Install Within Reason launcher ${minimum} or newer for ${map.name}. Select Update Launcher in the lobby, or check Settings → Desktop → Updates in the app.`
                  : `${map.name} needs launcher ${minimum} or newer. Check Settings → Desktop → Updates and restart Desktop after updating.`,
              });
              return;
            }
          }
        }
        res.json(payload);
      } catch (err) {
        next(err);
      }
    },
  );
}
