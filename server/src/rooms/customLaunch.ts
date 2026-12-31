import crypto from 'node:crypto';

import {
  campaignForMode,
  TIER_START_LOCKED_MODES,
  type CustomLobbyConfig,
  type MobaLaneRole,
  type SlotAssignment,
  type TierStartBranch,
} from '@within-reason/shared';
import { type CustomMatchWorkerSpec } from '../orchestrator/matchRunner.js';
import {
  type CustomScriptAiSpec,
  type CustomScriptPlayerSpec,
  type CustomScriptTeamSpec,
  sanitizeScriptPlayerName,
  sanitizeTdfValue,
} from '../orchestrator/scriptGenerator.js';
import {
  MAX_VALID_PLAYER_NUM,
  RoomError,
  type CustomLaunchPlan,
  type InternalRoom,
} from './roomModel.js';
import { launchModeOptions, preservesPlayerNumbers, roomRules } from './scenarioRules.js';
import { isTdVersus } from './tdRules.js';
import {
  VALID_MOBA_LANES,
  VALID_TIER_START_BRANCHES,
  inferAiKindFromShortName,
  reconcileHumanFactions,
} from './lobbyValidation.js';
import { BAR_COLOR_PALETTE, compactCustomSlots } from './lobbyRoster.js';

export function buildCustomLaunchPlan(room: InternalRoom, custom: CustomLobbyConfig): CustomLaunchPlan {
  compactCustomSlots(room);
  reconcileHumanFactions(custom, room.slots);

  const humanAndSpecSlots = room.slots.filter(
    (s) => s.mode === 'human' || s.mode === 'spectator',
  );
  const aiSlots = room.slots.filter((s) => s.mode === 'ai');

  const nonSpecHumanSlots = humanAndSpecSlots.filter(
    (s) => s.mode === 'human',
  );
  const rules = roomRules(custom.gameMode);
  rules.validateRoster?.({
    lobby: custom, slots: room.slots, humans: nonSpecHumanSlots, bots: aiSlots,
    disconnected: nonSpecHumanSlots.some(slot => !room.members.get(slot.claimedByMemberId ?? '')?.connected),
  });
  if (
    custom.gameMode !== 'td' &&
    nonSpecHumanSlots.length === 0 &&
    aiSlots.length === 0
  ) {
    throw new RoomError(
      'NO_PARTICIPANTS',
      'At least one human player or AI team is required to start',
      400,
    );
  }

  const players: CustomScriptPlayerSpec[] = [];
  const teams: CustomScriptTeamSpec[] = [];
  const customHumanPlayerNums: number[] = [];
  const campaignCommanders = campaignForMode(custom.gameMode) ? new Map<number, string>() : undefined;
  const mobaTeamLanes: Array<{ teamId: number; lane: MobaLaneRole }> = [];
  const standardTeamBranches: Array<{
    teamId: number;
    branch: TierStartBranch;
  }> = [];

  const recordMobaTeamLane = (teamId: number, lane?: MobaLaneRole): void => {
    if (
      custom.gameMode === 'moba' &&
      lane !== undefined &&
      VALID_MOBA_LANES.has(lane)
    ) {
      mobaTeamLanes.push({ teamId, lane });
    }
  };

  const recordStandardTeamBranch = (
    teamId: number,
    startBranch?: TierStartBranch,
  ): void => {
    if (custom.gameMode !== 'moba' && custom.tierStart) {
      let branch: TierStartBranch =
        startBranch !== undefined &&
        VALID_TIER_START_BRANCHES.has(startBranch)
          ? startBranch
          : 'auto';
      if (branch === 'sea' && custom.tierStart.tier !== 't2') {
        branch = 'auto';
      }
      standardTeamBranches.push({ teamId, branch });
    }
  };

  let nextPlayerNum = 0;
  let nextTeamId = 0;
  let tdDefenderTeamCreated = false;

  for (const slot of humanAndSpecSlots) {
    const playerNum = nextPlayerNum;
    nextPlayerNum += 1;

    let password = room.slotPasswords.get(slot.playerNum);
    if (!password) {
      password = crypto.randomBytes(16).toString('hex');
      room.slotPasswords.set(slot.playerNum, password);
    }

    const rawName = slot.claimedByName ?? slot.originalName;
    const name = sanitizeScriptPlayerName(rawName);
    customHumanPlayerNums.push(playerNum);
    if (slot.mode === 'human' && slot.claimedByMemberId) {
      campaignCommanders?.set(playerNum, slot.claimedByMemberId);
    }

    if (slot.mode === 'spectator') {
      players.push({
        playerNum,
        name,
        password,
        spectator: true,
      });
    } else if (custom.gameMode === 'td' && !isTdVersus(custom)) {
      players.push({
        playerNum,
        name,
        password,
        spectator: false,
        teamId: 0,
      });
      if (!tdDefenderTeamCreated) {
        tdDefenderTeamCreated = true;
        nextTeamId = 1;
        teams.push({
          teamId: 0,
          allyTeamId: 0,
          teamLeader: playerNum,
          rgbColor: slot.rgbColor
            ? ([...slot.rgbColor] as [number, number, number])
            : [...BAR_COLOR_PALETTE[0]],
          side: slot.faction ?? 'Armada',
          handicap: slot.handicap ?? 0,
        });
      }
    } else {
      const teamId = nextTeamId;
      nextTeamId += 1;
      players.push({
        playerNum,
        name,
        password,
        spectator: false,
        teamId,
      });
      teams.push({
        teamId,
        allyTeamId: slot.allyTeamId ?? 0,
        teamLeader: playerNum,
        rgbColor: slot.rgbColor
          ? ([...slot.rgbColor] as [number, number, number])
          : [...BAR_COLOR_PALETTE[teamId % BAR_COLOR_PALETTE.length]],
        side: slot.faction ?? 'Armada',
        handicap: slot.handicap ?? 0,
      });
      recordMobaTeamLane(teamId, slot.lane);
      recordStandardTeamBranch(teamId, slot.startBranch);
    }
  }

  const skirmishAis = aiSlots.filter(
    (s) => (s.aiKind ?? inferAiKindFromShortName(s.aiShortName ?? '')) !== 'lua',
  );
  const luaAis = aiSlots.filter(
    (s) => (s.aiKind ?? inferAiKindFromShortName(s.aiShortName ?? '')) === 'lua',
  );

  const customWorkers: CustomMatchWorkerSpec[] = [];
  function allocateWorker(): number {
    const workerIndex = customWorkers.length;
    if (nextPlayerNum > MAX_VALID_PLAYER_NUM) {
      throw new RoomError(
        'TOO_MANY_AI_WORKERS',
        `Allocated AI worker playerNum ${nextPlayerNum} exceeds engine max ${MAX_VALID_PLAYER_NUM}`,
        400,
      );
    }
    const workerSpec: CustomMatchWorkerSpec = {
      workerIndex,
      playerNum: nextPlayerNum,
      name: `BAR_AI_Worker_${workerIndex}`,
      password: crypto.randomBytes(16).toString('hex'),
    };
    nextPlayerNum += 1;
    customWorkers.push(workerSpec);
    players.push({
      playerNum: workerSpec.playerNum,
      name: workerSpec.name,
      password: workerSpec.password,
      spectator: true,
    });
    return workerSpec.playerNum;
  }

  const numWorkers = Math.ceil(skirmishAis.length / room.maxAIsPerWorker);
  for (let i = 0; i < numWorkers; i += 1) allocateWorker();

  const ais: CustomScriptAiSpec[] = [];
  let aiIndex = 0;

  function addAiTeam(slot: SlotAssignment, hostPlayerNum: number, defaultName: string): void {
    const teamId = nextTeamId;
    nextTeamId += 1;

    teams.push({
      teamId,
      allyTeamId: slot.allyTeamId ?? 0,
      teamLeader: hostPlayerNum,
      rgbColor: slot.rgbColor
        ? ([...slot.rgbColor] as [number, number, number])
        : [...BAR_COLOR_PALETTE[teamId % BAR_COLOR_PALETTE.length]],
      side: slot.faction ?? 'Armada',
      handicap: slot.handicap ?? 0,
    });
    recordMobaTeamLane(teamId, slot.lane);
    if (custom.gameMode !== 'scav') recordStandardTeamBranch(teamId, slot.startBranch);

    const shortName = slot.aiShortName ?? defaultName;
    const aiName = sanitizeTdfValue(
      slot.aiDisplayName ?? `${shortName}_${aiIndex + 1}`,
    ).trim();

    ais.push({
      aiIndex,
      name: aiName || `${shortName}_${aiIndex + 1}`,
      shortName,
      ...(slot.aiVersion ? { version: slot.aiVersion } : {}),
      hostPlayerNum,
      teamId,
      ...(slot.aiOptions && Object.keys(slot.aiOptions).length > 0
        ? { options: { ...slot.aiOptions } }
        : {}),
    });
    aiIndex += 1;
  }

  skirmishAis.forEach((slot, idx) => {
    const worker = customWorkers[Math.floor(idx / room.maxAIsPerWorker)];
    addAiTeam(slot, worker.playerNum, 'BARb');
  });

  if (luaAis.length > 0) {
    const luaHostPlayerNum =
      players.find((p) => !p.spectator)?.playerNum ??
      customWorkers[0]?.playerNum ??
      players[0]?.playerNum ??
      allocateWorker();

    for (const slot of luaAis) addAiTeam(slot, luaHostPlayerNum, 'RaptorsAI');
  }

  const modOptions = launchModeOptions(custom);
  const customScriptInput: CustomLaunchPlan['customScriptInput'] = {
    gameType: custom.gameType,
    mapName: custom.mapName,
    startPosType: custom.startPosType,
    players,
    teams,
    allyTeams: custom.allyTeams.map(at => ({
      allyTeamId: at.allyTeamId,
      startBox: { ...at.startBox },
      ...(at.startPoly ? { startPoly: at.startPoly.map(pt => ({ ...pt })) } : {}),
    })),
    ais,
    modOptions,
    ...(Object.keys(custom.mapOptions).length > 0
      ? { mapOptions: { ...custom.mapOptions } }
      : {}),
    ...(custom.startBoxesSetEncoded
      ? { startBoxesSetEncoded: custom.startBoxesSetEncoded }
      : {}),
  };

  rules.launch?.({
    script: customScriptInput,
    allocateWorker,
    firstWorker: customWorkers[0]?.playerNum,
    defenderColor: [...BAR_COLOR_PALETTE[0]],
    lanes: mobaTeamLanes,
  });
  if (custom.tierStart && !TIER_START_LOCKED_MODES[custom.gameMode ?? 'standard']) {
    modOptions.zzz_tier_start_tier = custom.tierStart.tier;
    modOptions.zzz_tier_start_eco_scale = String(custom.tierStart.ecoScale);
    standardTeamBranches.sort((a, b) => a.teamId - b.teamId);
    modOptions.zzz_tier_start_team_branches = sanitizeTdfValue(
      standardTeamBranches
        .map((entry) => `${entry.teamId}:${entry.branch}`)
        .join(','),
    );
    modOptions.quick_start = 'disabled';
  }

  if (preservesPlayerNumbers(custom)) room.nextLiveSpectatorNum = nextPlayerNum;

  // BAR normally starts each alliance's draft independently. Send the full
  // playing roster, including players who have not connected to Recoil yet.
  delete modOptions.zzz_wr_draft_players;
  if (custom.gameMode === 'standard' && custom.startPosType === 2 &&
      modOptions.draft_mode !== 'disabled') {
    const playing = players.filter((player) => !player.spectator);
    if (playing.length > 1) {
      modOptions.zzz_wr_draft_players = playing.map((player) => player.playerNum).join(',');
    }
  }

  return {
    hostPort: room.activeHostPort ?? room.hostPort,
    customScriptInput,
    customWorkers,
    customHumanPlayerNums,
    ...(campaignCommanders ? { campaignCommanders } : {}),
  };
}
