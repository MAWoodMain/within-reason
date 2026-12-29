import crypto from 'node:crypto';

import {
  campaignForMode,
  LAST_TOLL_MAX_PLAYERS,
  LAST_TOLL_STARTS,
  RTD_MAX_PLAYERS,
  type CustomLobbyConfig,
  type MobaLaneRole,
  type SlotAssignment,
  siegeModOptions,
  TD_VERSUS_MAX_UNITS,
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
import { buildTdTweakDefs } from './tdTweakDefs.js';
import {
  MAX_VALID_PLAYER_NUM,
  RoomError,
  type CustomLaunchPlan,
  type InternalRoom,
} from './roomModel.js';
import {
  SCAV_AI_NAME,
  validateScavOptions,
  applyRtdRules,
  applyGlasswakeRules,
  applyLastTollRules,
} from './scenarioRules.js';
import { buildMobaCommanderTweakDefs } from './mobaTweakDefs.js';
import {
  isTdVersus,
  preservesPlayerNumbers,
  applyTdRules,
  requireTdVersusBuiltInUnits,
  validateTdVersusSeats,
} from './tdRules.js';
import {
  VALID_MOBA_LANES,
  VALID_TIER_START_BRANCHES,
  inferAiKindFromShortName,
  reconcileHumanFactions,
} from './lobbyValidation.js';
import { generateDefaultStartBox } from './startBoxes.js';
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
  const tdVersus = isTdVersus(custom);
  const rtdVersus = custom.gameMode === 'rtd' && custom.modOptions.rtd_style === 'versus';
  if (custom.gameMode === 'lasttoll' && (
    nonSpecHumanSlots.length > LAST_TOLL_MAX_PLAYERS || aiSlots.length ||
    nonSpecHumanSlots.some(slot => slot.allyTeamId !== 0)
  )) {
    throw new RoomError('LASTTOLL_LOCKED', 'Campaign missions require one or two allied commanders');
  }
  if (custom.gameMode === 'rtd') {
    const minimum = rtdVersus ? 2 : 1;
    if (nonSpecHumanSlots.length < minimum || nonSpecHumanSlots.length > RTD_MAX_PLAYERS || aiSlots.length) {
      throw new RoomError('RTD_LOCKED', `Reverse Tower Defense needs ${minimum}–${RTD_MAX_PLAYERS} players`);
    }
    if (nonSpecHumanSlots.length > 1 &&
        nonSpecHumanSlots.some(slot => !room.members.get(slot.claimedByMemberId ?? '')?.connected)) {
      throw new RoomError('RTD_DISCONNECTED', 'All Reverse Tower Defense players must be connected to start');
    }
  }
  if (custom.gameMode === 'scav') {
    if (nonSpecHumanSlots.length === 0) {
      throw new RoomError('NO_PARTICIPANTS', 'Scavenger Siege needs at least one defender');
    }
    if (
      nonSpecHumanSlots.some((slot) => slot.allyTeamId !== 0) ||
      aiSlots.length !== 1 || aiSlots[0].allyTeamId !== 1 ||
      aiSlots[0].aiShortName !== SCAV_AI_NAME || aiSlots[0].aiKind !== 'lua'
    ) {
      throw new RoomError('SCAV_LOCKED', 'Scavenger Siege requires defenders against one Scavengers AI');
    }
  }
  if (tdVersus) validateTdVersusSeats(room.slots, true);
  if (
    (tdVersus || custom.gameMode === 'siege' || custom.gameMode === 'lasttoll') &&
    nonSpecHumanSlots.some((slot) => !room.members.get(slot.claimedByMemberId ?? '')?.connected)
  ) {
    if (custom.gameMode === 'lasttoll') {
      throw new RoomError('LASTTOLL_DISCONNECTED', 'All Last Toll players must be connected to start', 400);
    }
    if (custom.gameMode === 'siege') {
      throw new RoomError('SIEGE_DISCONNECTED', 'All Hell Raptors defenders must be connected to start', 400);
    }
    throw new RoomError('TD_VERSUS_DISCONNECTED', 'All Versus defenders must be connected to start', 400);
  }
  if (tdVersus) requireTdVersusBuiltInUnits(custom.enabledCustomUnits);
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
    } else if (custom.gameMode === 'td' && !tdVersus) {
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
        allyTeamId: rtdVersus ? teamId : slot.allyTeamId ?? 0,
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

  // A Lua AI gives the synced wave director a hostile team without an AI
  // worker. Only include it in the script, never in the playable roster.
  const addWaveTeam = (name: string, hostPlayerNum: number, shortName = 'NullAI'): number => {
    const teamId = nextTeamId++;
    teams.push({
      teamId,
      allyTeamId: rtdVersus ? teamId : 1,
      teamLeader: hostPlayerNum,
      rgbColor: [0.95, 0.22, 0.24],
      side: 'Cortex',
      handicap: 0,
    });
    ais.push({
      aiIndex: aiIndex++,
      name,
      shortName,
      hostPlayerNum,
      teamId,
    });
    return teamId;
  };

  const modOptions: Record<string, string> = custom.gameMode === 'scav'
    ? validateScavOptions(custom.modOptions)
    : custom.gameMode === 'siege'
      ? siegeModOptions(custom.modOptions)
      : { ...custom.modOptions };
  for (const key of Object.keys(modOptions)) {
    if (custom.gameMode !== 'glasswake' && /^gw_/i.test(key)) delete modOptions[key];
    if (custom.gameMode !== 'lasttoll' && /^lt_/i.test(key)) delete modOptions[key];
    if (custom.gameMode !== 'rtd' && /^rtd_/i.test(key)) delete modOptions[key];
  }

  if (custom.gameMode === 'rtd') {
    applyRtdRules(modOptions);
    modOptions.rtd_enemy_team = String(addWaveTeam('Fortress', teams[0].teamLeader));
  } else if (custom.gameMode === 'glasswake') {
    applyGlasswakeRules(modOptions);
    modOptions.gw_enemy_team = String(addWaveTeam('Glasswake', teams[0].teamLeader));
  } else if (custom.gameMode === 'lasttoll') {
    applyLastTollRules(modOptions);
    modOptions.lt_enemy_team = String(addWaveTeam('The Assessor', teams[0].teamLeader));
    // Fixed chapter positions are indexed by human team, not player number.
    // The last coordinate is always Cortex, including in a solo game.
    const starts = LAST_TOLL_STARTS[Number(modOptions.lt_mission) - 1];
    for (const team of teams) {
      team.startPos = { ...starts[team.allyTeamId === 1 ? LAST_TOLL_MAX_PLAYERS : team.teamId] };
    }
  } else if (custom.gameMode === 'moba') {
    modOptions.deathmode = 'neverend';
    modOptions.moba_mode = '1';
    if (!modOptions.tweakdefs9) {
      const isHeroOnly = modOptions.moba_commander_mode === 'hero_only';
      modOptions.tweakdefs9 = Buffer.from(
        buildMobaCommanderTweakDefs(isHeroOnly),
        'utf8',
      ).toString('base64');
    }

    const laneHostPlayerNum =
      players.find((p) => !p.spectator)?.playerNum ??
      customWorkers[0]?.playerNum ??
      allocateWorker();

    const blueLaneTeamId = nextTeamId;
    nextTeamId += 1;
    const redLaneTeamId = nextTeamId;
    nextTeamId += 1;

    teams.push(
      {
        teamId: blueLaneTeamId,
        allyTeamId: 0,
        teamLeader: laneHostPlayerNum,
        rgbColor: [0.16, 0.56, 1.0],
        side: 'Armada',
        handicap: 0,
      },
      {
        teamId: redLaneTeamId,
        allyTeamId: 1,
        teamLeader: laneHostPlayerNum,
        rgbColor: [0.95, 0.22, 0.24],
        side: 'Cortex',
        handicap: 0,
      },
    );

    ais.push(
      {
        aiIndex,
        name: 'Blue_Lane',
        shortName: 'NullAI',
        hostPlayerNum: laneHostPlayerNum,
        teamId: blueLaneTeamId,
      },
      {
        aiIndex: aiIndex + 1,
        name: 'Red_Lane',
        shortName: 'NullAI',
        hostPlayerNum: laneHostPlayerNum,
        teamId: redLaneTeamId,
      },
    );
    aiIndex += 2;

    modOptions.moba_blue_lane_team = String(blueLaneTeamId);
    modOptions.moba_red_lane_team = String(redLaneTeamId);
    if (mobaTeamLanes.length > 0) {
      mobaTeamLanes.sort((a, b) => a.teamId - b.teamId);
      modOptions.moba_team_lanes = sanitizeTdfValue(
        mobaTeamLanes
          .map((entry) => `${entry.teamId}:${entry.lane}`)
          .join(','),
      );
    }
  } else if (custom.gameMode === 'td') {
    applyTdRules(modOptions, custom.modOptions);
    if (tdVersus) {
      modOptions.maxunits = TD_VERSUS_MAX_UNITS;
      modOptions.td_team_lanes = teams.map(({ teamId }) => `${teamId}:${teamId + 1}`).join(',');
    }
    if (!modOptions.tweakdefs9) {
      modOptions.tweakdefs9 = Buffer.from(
        buildTdTweakDefs(),
        'utf8',
      ).toString('base64');
    }

    let tdHostPlayerNum: number | undefined = players.find(
      (p) => !p.spectator,
    )?.playerNum;

    if (tdHostPlayerNum === undefined) {
      tdHostPlayerNum = allocateWorker();

      teams.push({
        teamId: 0,
        allyTeamId: 0,
        teamLeader: tdHostPlayerNum,
        rgbColor: [...BAR_COLOR_PALETTE[0]],
        side: 'Armada',
        handicap: 0,
      });
      ais.push({
        aiIndex,
        name: 'TD_Defenders',
        shortName: 'NullAI',
        hostPlayerNum: tdHostPlayerNum,
        teamId: 0,
      });
      aiIndex += 1;
      nextTeamId = 1;
    }

    modOptions.td_player_team = '0';
    modOptions.td_creep_team = String(addWaveTeam('TD_Creeps', tdHostPlayerNum));
  } else if (custom.gameMode === 'siege') {
    addWaveTeam('Hell Raptors', teams[0].teamLeader, 'RaptorsAI');
  } else if (custom.tierStart) {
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

  const customScriptInput: CustomLaunchPlan['customScriptInput'] = {
    gameType: custom.gameType,
    mapName: custom.mapName,
    startPosType: custom.startPosType,
    players,
    teams,
    allyTeams:
      custom.gameMode === 'td' || custom.gameMode === 'glasswake'
        ? [
            {
              allyTeamId: 0,
              startBox: custom.allyTeams[0]
                ? { ...custom.allyTeams[0].startBox }
                : { left: 0.2, top: 0.2, right: 0.8, bottom: 0.8 },
            },
            {
              allyTeamId: 1,
              startBox: { left: 0, top: 0, right: 0.1, bottom: 0.1 },
            },
          ]
        : custom.allyTeams.map((at) => ({
            allyTeamId: at.allyTeamId,
            startBox: { ...at.startBox },
            ...(at.startPoly
              ? { startPoly: at.startPoly.map((pt) => ({ ...pt })) }
              : {}),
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
  if (custom.gameMode === 'rtd') {
    // The lobby has one roster. In Versus each attacker needs a distinct
    // alliance so the director can report the winner to the engine.
    const count = rtdVersus ? teams.length : 2;
    customScriptInput.allyTeams = Array.from({ length: count }, (_, allyTeamId) => ({
      allyTeamId,
      startBox: generateDefaultStartBox(allyTeamId, count),
    }));
  }
  if (custom.gameMode === 'siege') {
    customScriptInput.allyTeams.push({ allyTeamId: 1, startBox: generateDefaultStartBox(1, 2) });
  }
  if (custom.gameMode === 'lasttoll') {
    customScriptInput.allyTeams.push({ allyTeamId: 1, startBox: { left: 0, top: 0, right: 1, bottom: 1 } });
  }

  return {
    hostPort: room.activeHostPort ?? room.hostPort,
    customScriptInput,
    customWorkers,
    customHumanPlayerNums,
    ...(campaignCommanders ? { campaignCommanders } : {}),
  };
}
