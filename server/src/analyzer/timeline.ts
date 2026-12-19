import type {
  PlayerStatusKind,
  ReplayPlayerStatus,
  ReplaySnapshotAtFrame,
} from '@within-reason/shared';

import { InvalidReplayError, type ParsedReplay } from './sdfzParser.js';

interface MutablePlayerState {
  playerNum: number;
  name: string;
  teamId: number;
  allyTeamId: number | null;
  status: PlayerStatusKind;
  isSpectator: boolean;
  lastLeftFrame: number | null;
}

/**
 * Binary search for the largest command frame strictly less than `targetFrame`.
 * Returns `null` if no command occurred before `targetFrame`.
 */
function findLastCommandBefore(
  frames: number[] | undefined,
  targetFrame: number,
): number | null {
  if (!frames || frames.length === 0) {
    return null;
  }
  let lo = 0;
  let hi = frames.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (frames[mid] < targetFrame) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans >= 0 ? frames[ans] : null;
}

/**
 * Evaluate per-player status (`active`, `resigned`, `disconnected`, `spectator`)
 * and `lastCommandFrame` at `targetFrame` (clamped to `1 <= frame < totalFrames`).
 */
export function analyzeAtFrame(
  replay: ParsedReplay,
  targetFrame: number,
): ReplaySnapshotAtFrame {
  if (!Number.isFinite(targetFrame)) {
    throw new InvalidReplayError(
      'INVALID_FRAME_RANGE',
      `targetFrame must be a finite number, got ${targetFrame}`,
    );
  }

  const { totalFrames, maxPlayerNumSeen, players, teams } = replay.summary;
  if (totalFrames < 2) {
    throw new InvalidReplayError(
      'INVALID_FRAME_RANGE',
      `Replay has ${totalFrames} frames; at least 2 frames are required to resume`,
    );
  }

  const clampedFrame = Math.min(
    Math.max(Math.floor(targetFrame), 1),
    totalFrames - 1,
  );

  const teamToAllyTeam = new Map<number, number>();
  for (const team of teams) {
    teamToAllyTeam.set(team.teamId, team.allyTeamId);
  }

  const stateByPlayer = new Map<number, MutablePlayerState>();
  for (const p of players) {
    // Dynamic mid-game joins are inserted when their create_newplayer event fires
    if (p.isDynamicJoin) {
      continue;
    }
    stateByPlayer.set(p.playerNum, {
      playerNum: p.playerNum,
      name: p.name,
      teamId: p.teamId,
      allyTeamId: p.allyTeamId,
      status: p.spectator ? 'spectator' : 'active',
      isSpectator: p.spectator,
      lastLeftFrame: null,
    });
  }

  // Events occur in stream order; replay events strictly before clampedFrame
  // match StepResumeDemoReplay stopping at serverFrameNum >= targetFrame.
  for (const ev of replay.events) {
    if (ev.frame >= clampedFrame) {
      break;
    }

    switch (ev.type) {
      case 'create_newplayer': {
        const existing = stateByPlayer.get(ev.playerNum);
        if (!existing) {
          stateByPlayer.set(ev.playerNum, {
            playerNum: ev.playerNum,
            name: ev.name || `Player ${ev.playerNum}`,
            teamId: ev.teamId,
            allyTeamId: ev.spectator
              ? null
              : (teamToAllyTeam.get(ev.teamId) ?? null),
            status: ev.spectator ? 'spectator' : 'active',
            isSpectator: ev.spectator,
            lastLeftFrame: null,
          });
        }
        break;
      }

      case 'player_name': {
        const p = stateByPlayer.get(ev.playerNum);
        if (p) {
          if (ev.name) {
            p.name = ev.name;
          }
          if (p.status === 'disconnected') {
            p.status = 'active';
          }
        }
        break;
      }

      case 'player_left': {
        const p = stateByPlayer.get(ev.playerNum);
        if (p && p.status === 'active') {
          p.status = 'disconnected';
          p.lastLeftFrame = ev.frame;
        }
        break;
      }

      case 'team_join': {
        const p = stateByPlayer.get(ev.playerNum);
        if (p) {
          p.teamId = ev.teamId;
          p.allyTeamId = teamToAllyTeam.get(ev.teamId) ?? null;
          p.isSpectator = false;
          p.status = 'active';
        }
        break;
      }

      case 'team_resign': {
        const p = stateByPlayer.get(ev.playerNum);
        if (p && !p.isSpectator) {
          p.isSpectator = true;
          p.status = 'resigned';
        }
        break;
      }

      case 'team_giveaway': {
        const p = stateByPlayer.get(ev.playerNum);
        if (p && !p.isSpectator && ev.giverTeam === p.teamId) {
          p.isSpectator = true;
          p.status = 'resigned';
        }
        break;
      }

      case 'team_died': {
        for (const p of stateByPlayer.values()) {
          if (!p.isSpectator && p.teamId === ev.deadTeam) {
            p.isSpectator = true;
            p.status = 'resigned';
          }
        }
        break;
      }
    }
  }

  const resultPlayers: ReplayPlayerStatus[] = [...stateByPlayer.values()]
    .sort((a, b) => a.playerNum - b.playerNum)
    .map((p) => {
      const lastCommandFrame = findLastCommandBefore(
        replay.commandFramesByPlayer.get(p.playerNum),
        clampedFrame,
      );
      // If a disconnected player resumed sending commands strictly after leaving, treat as active
      let status = p.status;
      if (
        status === 'disconnected' &&
        p.lastLeftFrame !== null &&
        lastCommandFrame !== null &&
        lastCommandFrame > p.lastLeftFrame
      ) {
        status = 'active';
      }

      return {
        playerNum: p.playerNum,
        name: p.name,
        teamId: p.teamId,
        allyTeamId: p.allyTeamId,
        status,
        lastCommandFrame,
      };
    });

  return {
    targetFrame: clampedFrame,
    totalFrames,
    maxPlayerNumSeen,
    players: resultPlayers,
  };
}
