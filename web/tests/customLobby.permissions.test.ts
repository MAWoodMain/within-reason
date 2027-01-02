import { type FakeNode, createFakeDom, findNodes, collectAllText } from './fakeDom.js';
import { describe, expect, it, vi } from 'vitest';
import { type RoomState } from '@within-reason/shared';
import { LaunchPanel } from '../src/components/LaunchPanel.js';
import { MapAndBoxesPanel } from '../src/components/MapAndBoxesPanel.js';
import { ModOptionsPanel } from '../src/components/ModOptionsPanel.js';
import { ReplayPreview } from '../src/components/ReplayPreview.js';
import { RosterBoard } from '../src/components/RosterBoard.js';
import { TimelinePicker } from '../src/components/TimelinePicker.js';
import {
  mockJsonFetch,
  createStorageMock,
  makeRoleTestState,
} from './fixtures/customLobby.js';

describe('Host, editor and player permissions', () => {
  it('allows Editor to manage roster/bots/teams/bonuses while forbidding Kick and Grant/Revoke edit access, and shows EDITOR badges + host Grant/Revoke across seated, spectator, and unseated members', () => {
    const { root } = createFakeDom();
    const balance = vi.fn();
    const granted: string[] = [];
    const revoked: string[] = [];
    const kicked: string[] = [];
    const moved: Array<{ allyTeamId: number; playerNum?: number }> = [];
    const removed: number[] = [];

    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: () => {},
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: () => {},
      onSetFfa: () => {},
      onSetAllyTeamCount: () => {},
      onBalanceTeams: balance,
      onMoveToTeam: (allyTeamId, playerNum) => {
        moved.push({ allyTeamId, playerNum });
      },
      onAddAiSlot: () => {},
      onRemoveSlot: (playerNum) => {
        removed.push(playerNum);
      },
      onUpdateSlotSettings: () => {},
      onKickMember: (id) => {
        kicked.push(id);
      },
      onGrantEditAccess: (id) => {
        granted.push(id);
      },
      onRevokeEditAccess: (id) => {
        revoked.push(id);
      },
    });

    const state = makeRoleTestState();

    // 1. Render as Host: sees EDITOR badges and Grant/Revoke buttons on seated, spectator, AND unseated members
    board.render(state, 'm-host', true, false);
    findNodes(root, n => n.textContent === 'Balance by skill')[0].click();
    expect(balance).toHaveBeenCalledWith(true);
    const editorTags = findNodes(
      root,
      (n) => n.className.includes('role-tag') && n.textContent === 'EDITOR',
    );
    // EditorPlayer (seated) + SpecEditor (spectator) + UnseatedEditor (unseated) = 3 EDITOR badges
    expect(editorTags).toHaveLength(3);

    const grantBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Grant edit access',
    );
    const revokeBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Revoke edit access',
    );
    // RegularPlayer (seated) + UnseatedGuest (unseated) = 2 Grant buttons
    expect(grantBtns).toHaveLength(2);
    // EditorPlayer (seated) + SpecEditor (spectator) + UnseatedEditor (unseated) = 3 Revoke buttons
    expect(revokeBtns).toHaveLength(3);

    // Click Grant on RegularPlayer & UnseatedGuest, Revoke on EditorPlayer, SpecEditor, UnseatedEditor
    grantBtns.forEach((b) => b.click());
    revokeBtns.forEach((b) => b.click());
    expect(granted).toEqual(['m-player', 'm-unseated']);
    expect(revoked).toEqual(['m-editor', 'm-spec', 'm-unseated-ed']);

    // Unseated section displays both unseated members
    const unseatedBlock = findNodes(root, (n) =>
      n.className.includes('unseated-members-block'),
    )[0];
    expect(unseatedBlock).toBeTruthy();
    expect(collectAllText(unseatedBlock)).toContain('UnseatedGuest');
    expect(collectAllText(unseatedBlock)).toContain('UnseatedEditor');

    // 2. Render as Editor (isHost=false, isEditor=true)
    board.render(state, 'm-editor', false, true);
    const editorText = collectAllText(root);
    expect(editorText).toContain('Balance Teams');
    expect(editorText).toContain('+ Add Bot');
    expect(editorText).toContain('× Remove');
    expect(
      findNodes(root, (n) => n.className.includes('team-count-select')),
    ).toHaveLength(1);
    expect(
      findNodes(root, (n) => n.className.includes('bot-diff-pill')).length,
    ).toBeGreaterThan(0);
    expect(
      findNodes(root, (n) => n.className.includes('bonus-add-btn')).length,
    ).toBeGreaterThan(0);

    // Editor can move other players and remove bots
    const moveRightRegular = findNodes(
      root,
      (n) =>
        n.tagName === 'BUTTON' &&
        n.attrs['aria-label'] === 'Move RegularPlayer to previous team',
    )[0];
    expect(moveRightRegular).toBeTruthy();
    moveRightRegular.click();
    expect(moved).toEqual([{ allyTeamId: 0, playerNum: 2 }]);

    const removeBotBtn = findNodes(
      root,
      (n) => n.className.includes('slot-remove-btn'),
    )[0];
    expect(removeBotBtn).toBeTruthy();
    removeBotBtn.click();
    expect(removed).toEqual([3]);

    // Editor CANNOT see Kick or Grant/Revoke edit access anywhere
    expect(
      findNodes(root, (n) => n.className.includes('slot-kick-btn')),
    ).toHaveLength(0);
    expect(
      findNodes(
        root,
        (n) =>
          n.tagName === 'BUTTON' &&
          (n.textContent === 'Grant edit access' ||
            n.textContent === 'Revoke edit access'),
      ),
    ).toHaveLength(0);

    // 3. Active match locks Editor controls too
    board.render(
      makeRoleTestState({ matchStatus: 'LIVE' }),
      'm-editor',
      false,
      true,
    );
    expect(
      findNodes(root, (n) => n.className.includes('slot-move-arrow')),
    ).toHaveLength(0);
    expect(
      findNodes(root, (n) => n.className.includes('slot-remove-btn')),
    ).toHaveLength(0);
    const addBotLocked = findNodes(root, (n) =>
      n.className.includes('add-bot-trigger'),
    );
    expect(addBotLocked.every((b) => 'disabled' in b.attrs)).toBe(true);
    expect(kicked).toEqual([]);
  });

  it('gives Editor full setup control in MapAndBoxesPanel (with Standard Match fallback), ModOptionsPanel, TimelinePicker, and ReplayPreview while respecting active-match locks', () => {
    const originalImage = globalThis.Image;
    const originalResizeObserver = globalThis.ResizeObserver;
    try {
      globalThis.Image = class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        src = '';
      } as unknown as typeof Image;
      globalThis.ResizeObserver = class {
        observe() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;

      const dom = createFakeDom();
      (globalThis.window as unknown as { requestAnimationFrame?: (cb: FrameRequestCallback) => number }).requestAnimationFrame = () => 0;

      // 1. MapAndBoxesPanel: Standard Match fallback & Editor canEdit=true
      const mapPanel = new MapAndBoxesPanel(dom.root, {
        onUpdateCustomConfig: () => {},
      });
      const blankMapState = makeRoleTestState();
      blankMapState.customLobby!.mapName = '';
      mapPanel.render(blankMapState, 'tok', true);
      expect(collectAllText(dom.root)).toContain('Standard Match');
      expect(collectAllText(dom.root)).not.toContain('Custom Match');
      expect(collectAllText(dom.root)).toContain('Browse Maps');
      const startPosEnabled = findNodes(dom.root, (n) =>
        n.className.includes('startpos-select'),
      )[0];
      expect('disabled' in startPosEnabled.attrs).toBe(false);

      // Active match locks MapAndBoxesPanel even when canEdit=true
      mapPanel.render(
        { ...blankMapState, matchStatus: 'LIVE' },
        'tok',
        true,
      );
      const startPosLocked = findNodes(dom.root, (n) =>
        n.className.includes('startpos-select'),
      )[0];
      expect('disabled' in startPosLocked.attrs).toBe(true);
      mapPanel.destroy();

      // 2. ModOptionsPanel: Editor (canEdit=true) gets Manage Custom Units, Tier Start, Apply Preset
      const modRoot = createFakeDom().root;
      const modPanel = new ModOptionsPanel(modRoot, {
        onSetModOptions: () => {},
        onUpdateCustomConfig: () => {},
      });
      modPanel.setPresets([
        {
          id: 'p1',
          name: 'Classic',
          updatedAt: '2026-12-20T00:00:00Z',
          modOptions: { startmetal: '1500' },
        },
      ]);
      modPanel.render(makeRoleTestState(), true);
      expect(collectAllText(modRoot)).toContain('Apply Preset');
      const tierT2Btn = findNodes(modRoot, (n) =>
        n.className.includes('tier-start-btn-t2'),
      )[0];
      expect('disabled' in tierT2Btn.attrs).toBe(false);
      modPanel.destroy();

      // 3. TimelinePicker & ReplayPreview: Editor (canEdit=true) can scrub/change replay; Player (false) is locked
      const resumeState: RoomState = {
        ...makeRoleTestState({ mode: 'resume', customLobby: undefined }),
        targetFrame: 3600,
        replay: {
          gameId: 'g1',
          unixTime: 1700000000,
          mapName: 'Red Comet',
          gameType: 'Beyond All Reason',
          engineVersion: '2026',
          startPosType: 2,
          totalFrames: 18000,
          durationSeconds: 600,
          headerGameTimeSec: 600,
          wallclockTimeSec: 600,
          maxPlayerNumSeen: 4,
          players: [],
          teams: [],
          allyTeams: [],
        },
      };

      const tlDom = createFakeDom();
      const committed: number[] = [];
      const timeline = new TimelinePicker(tlDom.root, {
        onCommitTimestamp: (f) => committed.push(f),
      });
      timeline.render(resumeState, true, 'tok');
      const slider = findNodes(tlDom.root, (n) =>
        n.className.includes('timeline-slider'),
      )[0] as FakeNode & { disabled?: boolean };
      const changeBtn = findNodes(tlDom.root, (n) =>
        n.className.includes('change-replay-btn'),
      )[0] as FakeNode & { hidden?: boolean; disabled?: boolean };
      expect(slider.disabled).toBe(false);
      expect(changeBtn.hidden).toBe(false);

      // Regular player (canEdit=false) is locked
      timeline.render(resumeState, false, 'tok');
      expect(slider.disabled).toBe(true);
      expect(changeBtn.hidden).toBe(true);

      const previewDom = createFakeDom();
      mockJsonFetch(200, {
        totalFrames: 18000,
        mapWidth: 8192,
        mapHeight: 8192,
        hasMinimapImage: false,
        activityBuckets: [],
        events: [],
        commands: [],
        startPositions: [],
      });
      const preview = new ReplayPreview(previewDom.root, {
        onCommitTimestamp: () => {},
      });
      preview.render(resumeState, 'tok', true);
      const hintEl = findNodes(previewDom.root, (n) =>
        n.className.includes('preview-hint-pill'),
      )[0];
      expect(hintEl.textContent).toBe('Drag chart to scrub');
      preview.render(resumeState, 'tok', false);
      expect(hintEl.textContent).not.toBe('Drag chart to scrub');
      preview.destroy();
    } finally {
      globalThis.Image = originalImage;
      globalThis.ResizeObserver = originalResizeObserver;
    }
  });

  it('keeps Start/ForceStart/Stop/Kick/Grant/Revoke/CloseLobby strictly host-only in LaunchPanel and shows EDITOR badges on members', () => {
    const { root } = createFakeDom();
    const storage = createStorageMock();
    storage.setItem('within_reason_sidebar_collapsed', 'false');
    (globalThis.window as unknown as { localStorage: Storage; location: { origin: string } }).localStorage = storage;
    (globalThis.window as unknown as { location: { origin: string } }).location = {
      origin: 'http://localhost:3000',
    };

    const granted: string[] = [];
    const revoked: string[] = [];
    const closed = vi.fn();

    const panel = new LaunchPanel(root, {
      onSetReady: () => {},
      onStartMatch: () => {},
      onForceStart: () => {},
      onStopMatch: () => {},
      onKickMember: () => {},
      onGrantEditAccess: (id) => granted.push(id),
      onRevokeEditAccess: (id) => revoked.push(id),
      onCloseLobby: closed,
    });

    const state = makeRoleTestState();

    // 1. Editor (isHost=false) sees Ready button and EDITOR badges, but NO Start Match, Kick, Grant/Revoke, or Close lobby
    panel.render(state, 'm-editor', 'tok-ed', false);
    const editorButtons = findNodes(root, (n) => n.tagName === 'BUTTON').map(
      (b) => b.textContent,
    );
    expect(editorButtons).toContain('Ready ✓');
    expect(editorButtons).not.toContain('Start Match');
    expect(editorButtons).not.toContain('Force Start');
    expect(editorButtons).not.toContain('Stop Match');
    expect(editorButtons).not.toContain('Kick');
    expect(editorButtons).not.toContain('Grant edit access');
    expect(editorButtons).not.toContain('Revoke edit access');
    expect(editorButtons).not.toContain('Close lobby');
    expect(
      findNodes(
        root,
        (n) => n.className.includes('role-tag') && n.textContent === 'EDITOR',
      ),
    ).toHaveLength(3);

    // 2. Host sees Start Match, Close lobby, Kick, and Grant/Revoke on all non-host members (seated, spectator, unseated)
    panel.render(state, 'm-host', 'tok-host', true);
    const hostButtons = findNodes(root, (n) => n.tagName === 'BUTTON');
    expect(hostButtons.some((b) => b.textContent === 'Start Match')).toBe(true);
    const closeBtn = hostButtons.find((b) => b.textContent === 'Close lobby')!;
    expect(closeBtn).toBeTruthy();
    closeBtn.click();
    expect(closed).toHaveBeenCalledTimes(0);
    const confirmCloseBtn = findNodes(
      root,
      (n) => n.className.includes('launch-close-lobby-confirm-btn'),
    )[0];
    expect(confirmCloseBtn).toBeTruthy();
    confirmCloseBtn.click();
    expect(closed).toHaveBeenCalledTimes(1);

    const refreshedHostButtons = findNodes(root, (n) => n.tagName === 'BUTTON');
    const grantBtns = refreshedHostButtons.filter(
      (b) => b.textContent === 'Grant edit access',
    );
    const revokeBtns = refreshedHostButtons.filter(
      (b) => b.textContent === 'Revoke edit access',
    );
    expect(grantBtns).toHaveLength(2);
    expect(revokeBtns).toHaveLength(3);
    grantBtns.forEach((b) => b.click());
    revokeBtns.forEach((b) => b.click());
    expect(granted).toEqual(['m-player', 'm-unseated']);
    expect(revoked).toEqual(['m-editor', 'm-spec', 'm-unseated-ed']);

    panel.destroy();
  });

  it('supports Resume-mode RosterBoard Editor permissions and host Grant/Revoke on seated, spectator, and unseated members', () => {
    const { root } = createFakeDom();
    const granted: string[] = [];
    const revoked: string[] = [];
    const unclaimed: number[] = [];
    const bulkModes: Array<'ai' | 'unclaimed'> = [];

    const board = new RosterBoard(root, {
      onClaimSlot: () => {},
      onJoinSpectator: () => {},
      onUnclaimSlot: (playerNum) => unclaimed.push(playerNum),
      onSetSlotMode: () => {},
      onSetAllUnclaimedMode: (mode) => bulkModes.push(mode),
      onKickMember: () => {},
      onGrantEditAccess: (id) => granted.push(id),
      onRevokeEditAccess: (id) => revoked.push(id),
    });

    const resumeState: RoomState = {
      ...makeRoleTestState({ mode: 'resume', customLobby: undefined }),
      targetFrame: 3600,
      replay: {
        gameId: 'g-resume',
        unixTime: 1700000000,
        mapName: 'Red Comet',
        gameType: 'Beyond All Reason',
        engineVersion: '2026',
        startPosType: 2,
        totalFrames: 18000,
        durationSeconds: 600,
        headerGameTimeSec: 600,
        wallclockTimeSec: 600,
        maxPlayerNumSeen: 4,
        players: [],
        teams: [],
        allyTeams: [],
      },
      slots: [
        {
          playerNum: 0,
          originalName: 'OrigHost',
          teamId: 0,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: 3500,
          mode: 'human',
          claimedByMemberId: 'm-host',
          claimedByName: 'HostPlayer',
        },
        {
          playerNum: 1,
          originalName: 'OrigEd',
          teamId: 1,
          allyTeamId: 0,
          originalStatus: 'active',
          lastCommandFrame: 3500,
          mode: 'human',
          claimedByMemberId: 'm-editor',
          claimedByName: 'EditorPlayer',
        },
        {
          playerNum: 2,
          originalName: 'OrigOpen',
          teamId: 2,
          allyTeamId: 1,
          originalStatus: 'active',
          lastCommandFrame: 3500,
          mode: 'unclaimed',
          claimedByMemberId: null,
          claimedByName: null,
        },
        {
          playerNum: 3,
          originalName: 'OrigSpec',
          teamId: 0,
          allyTeamId: null,
          originalStatus: 'spectator',
          lastCommandFrame: null,
          mode: 'spectator',
          claimedByMemberId: 'm-spec',
          claimedByName: 'SpecEditor',
        },
      ],
      members: [
        {
          memberId: 'm-host',
          displayName: 'HostPlayer',
          isHost: true,
          isEditor: false,
          ready: true,
          connected: true,
          claimedPlayerNum: 0,
        },
        {
          memberId: 'm-editor',
          displayName: 'EditorPlayer',
          isHost: false,
          isEditor: true,
          ready: true,
          connected: true,
          claimedPlayerNum: 1,
        },
        {
          memberId: 'm-spec',
          displayName: 'SpecEditor',
          isHost: false,
          isEditor: true,
          ready: true,
          connected: true,
          claimedPlayerNum: 3,
        },
        {
          memberId: 'm-unseated',
          displayName: 'UnseatedGuest',
          isHost: false,
          isEditor: false,
          ready: false,
          connected: true,
          claimedPlayerNum: null,
        },
      ],
    };

    // Host sees EDITOR badges and Grant/Revoke across seated, spectator, and unseated
    board.render(resumeState, 'm-host', true, false);
    expect(
      findNodes(
        root,
        (n) => n.className.includes('role-tag') && n.textContent === 'EDITOR',
      ),
    ).toHaveLength(2);
    const grantBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Grant edit access',
    );
    const revokeBtns = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Revoke edit access',
    );
    expect(grantBtns).toHaveLength(1);
    expect(revokeBtns).toHaveLength(2);
    grantBtns.forEach((b) => b.click());
    revokeBtns.forEach((b) => b.click());
    expect(granted).toEqual(['m-unseated']);
    expect(revoked).toEqual(['m-editor', 'm-spec']);

    // Editor gets bulk AI toolbar + Unclaim Player on others, but NO Kick or Grant/Revoke
    board.render(resumeState, 'm-editor', false, true);
    const fillAiBtn = findNodes(
      root,
      (n) =>
        n.tagName === 'BUTTON' &&
        n.textContent === 'Fill unclaimed with BARb AI',
    )[0];
    expect(fillAiBtn).toBeTruthy();
    fillAiBtn.click();
    expect(bulkModes).toEqual(['ai']);

    const unclaimHostBtn = findNodes(
      root,
      (n) => n.tagName === 'BUTTON' && n.textContent === 'Unclaim Player',
    )[0];
    expect(unclaimHostBtn).toBeTruthy();
    unclaimHostBtn.click();
    expect(unclaimed).toEqual([0]);

    expect(
      findNodes(root, (n) => n.className.includes('slot-kick-btn')),
    ).toHaveLength(0);
    expect(
      findNodes(
        root,
        (n) =>
          n.tagName === 'BUTTON' &&
          (n.textContent === 'Grant edit access' ||
            n.textContent === 'Revoke edit access'),
      ),
    ).toHaveLength(0);
  });
});
