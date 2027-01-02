import '../roster.css';
import { type BarAiCatalogEntry, type BarMapCatalogEntry, type RoomState } from '@within-reason/shared';
import { clearChildren } from '../dom.js';
import { captureFocus, restoreFocus } from '../features/lobby/focusGuard.js';
import { type RosterBoardProps, rosterView, customRosterView, type DragState } from '../features/lobby/roster/rosterView.js';
import { RosterPopovers } from '../features/lobby/roster/RosterPopovers.js';
import { renderResumeLobby } from '../features/lobby/roster/replayRoster.js';
import { renderCustomLobby } from '../features/lobby/roster/customRoster.js';

export type { RosterBoardProps } from '../features/lobby/roster/rosterView.js';

export class RosterBoard {
  private readonly popovers: RosterPopovers;
  private readonly drag: DragState = { playerNum: null, fromAllyTeamId: null };
  private mapCatalog: BarMapCatalogEntry[] = [];

  private latestArgs: {
    state: RoomState;
    currentMemberId: string | null;
    isHost: boolean;
    isEditor: boolean;
  } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly props: RosterBoardProps,
  ) {
    this.popovers = new RosterPopovers(props, () => this.reRender());
  }

  destroy(): void {
    this.latestArgs = null;
    this.popovers.reset();
    clearChildren(this.root);
  }

  setAiCatalog(
    luaAIs: BarAiCatalogEntry[],
    skirmishAIs: BarAiCatalogEntry[],
  ): void {
    this.popovers.setAiCatalog(luaAIs, skirmishAIs);
  }

  setMapCatalog(maps: BarMapCatalogEntry[]): void {
    this.mapCatalog = maps;
  }

  private reRender(): void {
    if (this.latestArgs) {
      this.render(
        this.latestArgs.state,
        this.latestArgs.currentMemberId,
        this.latestArgs.isHost,
        this.latestArgs.isEditor,
      );
    }
  }

  render(
    state: RoomState,
    currentMemberId: string | null,
    isHost: boolean,
    isEditor = false,
  ): void {
    const focusSnap = captureFocus(this.root);
    this.latestArgs = { state, currentMemberId, isHost, isEditor };
    clearChildren(this.root);

    const view = rosterView(state, currentMemberId, isHost, isEditor, this.props, this.popovers);
    if (state.mode === 'custom' && state.customLobby) {
      this.root.append(renderCustomLobby(customRosterView(
        view, this.popovers, this.drag, this.root, () => this.mapCatalog,
      )));
    } else {
      this.popovers.resetPopoversOnly();
      this.popovers.reconcileKick(state);
      this.root.append(renderResumeLobby(view));
    }
    const popoverHandledFocus = this.popovers.afterRender(this.root);
    if (!popoverHandledFocus) {
      restoreFocus(this.root, focusSnap);
    }
  }
}
