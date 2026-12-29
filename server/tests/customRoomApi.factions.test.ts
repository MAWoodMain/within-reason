import { describe, expect, it } from 'vitest';
import { CUSTOM_FACTIONS } from '@within-reason/shared';
import { generateCustomStartScript } from '../src/orchestrator/scriptGenerator.js';
import { RoomError, RoomManager } from '../src/rooms/roomManager.js';

describe('Custom lobby faction selection', () => {
  it('keeps Legion in sync with the extra faction picker only for human players', () => {
    const rm = new RoomManager();
    const { roomId, memberId } = rm.createCustomRoom({
      passcode: 'legion-toggle',
      hostName: 'Host',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Full Metal Plate 1.7',
      initialBots: [{ allyTeamId: 1, aiShortName: 'BARb', faction: 'Legion' }],
    });
    const chooseLegion = () => rm.updateSlotSettings(roomId, memberId, { faction: 'Legion' });
    // Existing stock-only rooms still accept Legion, even before the option is enabled.
    expect(chooseLegion().slots[0].faction).toBe('Legion');
    const enabled = rm.updateCustomConfig(roomId, memberId, { enabledCustomUnits: ['zzz_column_marshal'] });
    expect(enabled.slots[0].faction).toBe('Armada');
    expect(() => chooseLegion()).toThrow(RoomError);

    rm.setModOptions(roomId, memberId, { experimentallegionfaction: 'true' });
    expect(chooseLegion().slots[0].faction).toBe('Legion');
    const disabled = rm.setModOptions(roomId, memberId, { experimentallegionfaction: '0' });
    expect(disabled.slots.map(s => s.faction)).toEqual(['Armada', 'Legion']);
    expect(() => chooseLegion()).toThrow(RoomError);
    expect(rm.buildCustomLaunchPlan(roomId).customScriptInput.teams[0].side).toBe('Armada');

    rm.setModOptions(roomId, memberId, { experimentallegionfaction: '1' });
    chooseLegion();
    expect(rm.setModOptions(roomId, memberId, {}, true).slots[0].faction).toBe('Armada');
  });

  function createFactionRoom() {
    const rm = new RoomManager();
    const { roomId, memberId } = rm.createCustomRoom({
      passcode: 'factions',
      hostName: 'Host',
      engineVersion: '2026.09.03',
      gameType: 'Beyond All Reason test-1',
      mapName: 'Full Metal Plate 1.7',
      modOptions: { experimentallegionfaction: '1', quick_start: 'enabled' },
      initialBots: [
        { allyTeamId: 1, aiShortName: 'BARb', faction: 'Armada' },
        { allyTeamId: 1, aiShortName: 'BARb', faction: 'Cortex' },
        { allyTeamId: 1, aiShortName: 'BARb', faction: 'Legion' },
      ],
    });
    return { rm, roomId, memberId };
  }

  it.each(CUSTOM_FACTIONS)('reserves $name for in-game selection and keeps stock lobby sides', ({ name: faction, commander }) => {
    const { rm, roomId, memberId } = createFactionRoom();
    const choose = (playerNum = 0) =>
      rm.updateSlotSettings(roomId, memberId, { playerNum, faction });
    expect(() => choose()).toThrow(RoomError);
    rm.updateSlotSettings(roomId, memberId, { faction: 'Cortex' });
    rm.updateCustomConfig(roomId, memberId, { enabledCustomUnits: [commander] });
    expect(() => choose()).toThrow(RoomError);
    expect(() => choose(1)).toThrow(RoomError);

    const plan = rm.buildCustomLaunchPlan(roomId);
    expect(plan.customScriptInput.modOptions.quick_start).toBe('enabled');
    expect(plan.customScriptInput.teams.map(team => team.side)).toEqual([
      'Cortex', 'Armada', 'Cortex', 'Legion',
    ]);
    const script = generateCustomStartScript({ ...plan.customScriptInput, hostPort: plan.hostPort });
    expect(script).not.toContain(`Side=${faction};`);
    const off = rm.updateCustomConfig(roomId, memberId, { enabledCustomUnits: [] });
    expect(off.slots[0].faction).toBe('Cortex');
    expect(off.slots[3].faction).toBe('Legion');
    rm.updateCustomConfig(roomId, memberId, {
      enabledCustomUnits: [commander], tierStart: { tier: 't2', ecoScale: 1 },
    });
    expect(() => choose()).toThrow(RoomError);
    expect(rm.buildCustomLaunchPlan(roomId).customScriptInput.modOptions.quick_start).toBe('disabled');
    expect(rm.getRoomState(roomId).customLobby?.modOptions.quick_start).toBe('enabled');
  });

  it.each([
    { quick_start: 'enabled', quick_start_amount: 'small' },
    { quick_start: 'enabled', quick_start_amount: 'normal' },
    { quick_start: 'factory_discount', quick_start_amount: 'large' },
    { quick_start: 'factory_discount_only', quick_start_amount: 'default' },
    { quick_start: 'default', quick_start_amount: 'default' },
    { quick_start: 'disabled', quick_start_amount: 'default' },
  ])('preserves Quick Start $quick_start and budget $quick_start_amount with all extra factions', options => {
    const { rm, roomId, memberId } = createFactionRoom();
    rm.updateCustomConfig(roomId, memberId, {
      enabledCustomUnits: CUSTOM_FACTIONS.map(f => f.commander),
    });
    rm.setModOptions(roomId, memberId, options);
    const plan = rm.buildCustomLaunchPlan(roomId);
    expect(plan.customScriptInput.modOptions).toMatchObject(options);
    const script = generateCustomStartScript({ ...plan.customScriptInput, hostPort: plan.hostPort });
    expect(script).toContain(`quick_start=${options.quick_start};`);
    expect(script).toContain(`quick_start_amount=${options.quick_start_amount};`);
  });

  it('clears legacy extra faction selections before launching and leaves stock sides intact', () => {
    const { rm, roomId, memberId } = createFactionRoom();
    const guest = rm.joinRoom(roomId, 'factions', 'Guest');
    rm.updateCustomConfig(roomId, memberId, {
      enabledCustomUnits: CUSTOM_FACTIONS.map(f => f.commander),
    });
    rm.updateSlotSettings(roomId, guest.memberId, { faction: 'Random' });
    // Simulate a slot saved by the former lobby picker, now rejected by updateSlotSettings.
    rm['requireRoom'](roomId).slots[0].faction = 'Dust Column';
    const plan = rm.buildCustomLaunchPlan(roomId);
    expect(plan.customScriptInput.teams.map(team => team.side)).toEqual([
      'Armada', 'Random', 'Armada', 'Cortex', 'Legion',
    ]);
    expect(rm.getRoomState(roomId).slots[0].faction).toBe('Armada');
  });
});
