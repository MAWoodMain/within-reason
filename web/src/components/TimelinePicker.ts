import type { LocalReplayEntry, RoomState } from '@within-reason/shared';

import { listLocalReplays, replaceRoomReplay } from '../api.js';
import { clearChildren, el } from '../dom.js';
import {
  formatFramesAsTime,
  isMatchStatusActive,
  parseTimeToFrames,
  shouldSyncTimelineInput,
} from '../rosterLogic.js';

export interface TimelinePickerProps {
  onCommitTimestamp: (targetFrame: number) => void;
  onPreviewFrame?: (frame: number) => void;
  onReplayChanged?: (state: RoomState) => void;
}

type ReplaySourceTab = 'url' | 'file' | 'local';

export class TimelinePicker {
  private readonly root: HTMLElement;
  private readonly props: TimelinePickerProps;

  private mountedReplayKey: string | null = null;
  private mountedTotalFrames = 0;
  private lastTargetFrame: number | null = null;
  private locked = false;
  private currentRoomId = '';
  private currentToken = '';
  private isHost = false;

  private changeReplayOpen = false;
  private changeReplayTab: ReplaySourceTab = 'url';
  private changeReplayBusy = false;
  private changeReplayError = '';
  private localReplays: LocalReplayEntry[] = [];
  private localReplaysLoaded = false;

  private readoutEl: HTMLElement | null = null;
  private frameSubEl: HTMLElement | null = null;
  private sliderEl: HTMLInputElement | null = null;
  private timeInputEl: HTMLInputElement | null = null;
  private applyBtnEl: HTMLButtonElement | null = null;
  private presetButtons: Array<{ btn: HTMLButtonElement; frame: number }> = [];
  private lockNoteEl: HTMLElement | null = null;
  private errorEl: HTMLElement | null = null;
  private changeReplayBtnEl: HTMLButtonElement | null = null;
  private changeReplayDrawerEl: HTMLElement | null = null;

  constructor(root: HTMLElement, props: TimelinePickerProps) {
    this.root = root;
    this.props = props;
  }

  render(state: RoomState, isHost: boolean, token = ''): void {
    const { replay, targetFrame, matchStatus } = state;
    if (!replay) {
      clearChildren(this.root);
      this.mountedReplayKey = null;
      return;
    }
    const totalFrames = Math.max(2, replay.totalFrames);
    const maxFrame = totalFrames - 1;
    const locked = !isHost || isMatchStatusActive(matchStatus);
    const replayKey = `${state.roomId}:${replay.gameId}:${replay.unixTime}:${totalFrames}`;
    this.locked = locked;
    this.currentRoomId = state.roomId;
    this.currentToken = token;
    this.isHost = isHost;

    if (locked && this.changeReplayOpen && !this.changeReplayBusy) {
      this.changeReplayOpen = false;
      this.changeReplayError = '';
    }

    if (
      this.mountedReplayKey !== replayKey ||
      !this.timeInputEl ||
      !this.sliderEl
    ) {
      this.changeReplayOpen = false;
      this.changeReplayBusy = false;
      this.changeReplayError = '';
      this.buildDom(state, totalFrames, maxFrame);
      this.mountedReplayKey = replayKey;
      this.mountedTotalFrames = totalFrames;
      this.lastTargetFrame = null;
    }

    const formatted = formatFramesAsTime(targetFrame);
    if (this.readoutEl) {
      this.readoutEl.textContent = formatted;
    }
    if (this.frameSubEl) {
      this.frameSubEl.textContent = `Frame ${targetFrame.toLocaleString()} / ${maxFrame.toLocaleString()}`;
    }

    if (this.sliderEl) {
      this.sliderEl.disabled = locked;
      if (
        document.activeElement !== this.sliderEl ||
        targetFrame !== this.lastTargetFrame
      ) {
        this.sliderEl.value = String(targetFrame);
      }
    }

    if (this.timeInputEl) {
      this.timeInputEl.disabled = locked;
      if (
        shouldSyncTimelineInput({
          isFocused: document.activeElement === this.timeInputEl,
          nextTargetFrame: targetFrame,
          lastTargetFrame: this.lastTargetFrame,
        })
      ) {
        this.timeInputEl.value = formatted;
        this.timeInputEl.removeAttribute('aria-invalid');
        if (this.errorEl) {
          this.errorEl.textContent = '';
        }
      }
    }

    if (this.applyBtnEl) {
      this.applyBtnEl.disabled = locked;
    }
    for (const entry of this.presetButtons) {
      entry.btn.disabled = locked;
    }

    if (this.lockNoteEl) {
      if (!isHost) {
        this.lockNoteEl.textContent = 'Host controls timeline';
        this.lockNoteEl.hidden = false;
      } else if (isMatchStatusActive(matchStatus)) {
        this.lockNoteEl.textContent = 'Stop match to edit';
        this.lockNoteEl.hidden = false;
      } else {
        this.lockNoteEl.textContent = '';
        this.lockNoteEl.hidden = true;
      }
    }

    if (this.changeReplayBtnEl) {
      this.changeReplayBtnEl.hidden = !isHost;
      this.changeReplayBtnEl.disabled = locked || this.changeReplayBusy;
      this.changeReplayBtnEl.title = isMatchStatusActive(matchStatus)
        ? 'Stop the match before loading a new replay'
        : 'Load a different replay into this room without kicking players';
      this.changeReplayBtnEl.setAttribute(
        'aria-expanded',
        String(this.changeReplayOpen),
      );
      this.changeReplayBtnEl.textContent = this.changeReplayOpen
        ? 'Close Replay Picker'
        : 'Change Replay';
    }
    if (this.changeReplayDrawerEl) {
      this.changeReplayDrawerEl.hidden = !isHost || !this.changeReplayOpen;
    }

    this.lastTargetFrame = targetFrame;
  }

  /**
   * Instant local readout/slider sync when scrubbing directly on the ReplayPreview chart.
   */
  setPreviewFrame(frame: number): void {
    if (!Number.isFinite(frame)) return;
    const maxFrame = Math.max(1, this.mountedTotalFrames - 1);
    const clamped = Math.min(maxFrame, Math.max(1, Math.round(frame)));
    const formatted = formatFramesAsTime(clamped);
    if (this.readoutEl) {
      this.readoutEl.textContent = formatted;
    }
    if (this.frameSubEl) {
      this.frameSubEl.textContent = `Frame ${clamped.toLocaleString()} / ${maxFrame.toLocaleString()}`;
    }
    if (this.sliderEl) {
      this.sliderEl.value = String(clamped);
    }
    if (this.timeInputEl && document.activeElement !== this.timeInputEl) {
      this.timeInputEl.value = formatted;
    }
  }

  private buildDom(
    state: RoomState,
    totalFrames: number,
    maxFrame: number,
  ): void {
    clearChildren(this.root);

    const { replay, targetFrame } = state;
    if (!replay) return;

    const panel = el('section', {
      className: 'panel timeline-panel',
      attrs: { 'aria-labelledby': 'timeline-heading' },
    });

    this.readoutEl = el('strong', {
      className: 'target-clock',
      text: formatFramesAsTime(targetFrame),
      attrs: { id: 'target-clock-readout' },
    });
    this.frameSubEl = el('span', {
      className: 'target-frame-sub',
      text: `Frame ${targetFrame.toLocaleString()} / ${maxFrame.toLocaleString()}`,
    });

    const changeReplayBtn = el('button', {
      className: 'btn btn-secondary btn-xs change-replay-btn',
      text: 'Change Replay',
      attrs: {
        type: 'button',
        'aria-expanded': 'false',
      },
    });
    changeReplayBtn.hidden = !this.isHost;
    changeReplayBtn.addEventListener('click', () => {
      if (this.locked || this.changeReplayBusy) return;
      this.changeReplayOpen = !this.changeReplayOpen;
      this.changeReplayError = '';
      if (this.changeReplayOpen && !this.localReplaysLoaded) {
        this.localReplaysLoaded = true;
        void listLocalReplays()
          .then((entries) => {
            this.localReplays = entries;
            if (this.changeReplayOpen) {
              this.renderChangeReplayDrawer();
            }
          })
          .catch(() => {
            this.localReplays = [];
          });
      }
      this.renderChangeReplayDrawer();
      if (this.changeReplayDrawerEl) {
        this.changeReplayDrawerEl.hidden = !this.changeReplayOpen;
      }
      changeReplayBtn.setAttribute('aria-expanded', String(this.changeReplayOpen));
      changeReplayBtn.textContent = this.changeReplayOpen
        ? 'Close Replay Picker'
        : 'Change Replay';
    });
    this.changeReplayBtnEl = changeReplayBtn;

    const header = el('div', { className: 'timeline-header' },
      el('div', { className: 'timeline-meta' },
        el('div', { className: 'timeline-title-row' },
          el('h2', {
            className: 'panel-title',
            text: replay.mapName || 'Unknown Map',
            attrs: { id: 'timeline-heading' },
          }),
          changeReplayBtn,
        ),
        el('p', {
          className: 'map-meta-line',
          attrs: replay.gameType ? { title: replay.gameType } : undefined,
        },
          el('span', { text: `Duration ${formatFramesAsTime(totalFrames)}` }),
          replay.engineVersion
            ? el('span', {
                className: 'map-meta-sep',
                text: '·',
                attrs: { 'aria-hidden': 'true' },
              })
            : null,
          replay.engineVersion
            ? el('span', { text: `Engine ${replay.engineVersion}` })
            : null,
        ),
      ),
      el('div', { className: 'target-readout' },
        el('span', { className: 'target-label', text: 'Resume At' }),
        this.readoutEl,
        this.frameSubEl,
      ),
    );

    const changeReplayDrawer = el('div', {
      className: 'change-replay-drawer',
      attrs: { 'aria-label': 'Load a new replay into this room' },
    });
    changeReplayDrawer.hidden = true;
    this.changeReplayDrawerEl = changeReplayDrawer;

    panel.append(header, changeReplayDrawer);

    const controls = el('div', { className: 'timeline-controls' });

    const sliderLabel = el('label', {
      className: 'visually-hidden',
      text: 'Resume timestamp slider',
      attrs: { for: 'timeline-range' },
    });

    const slider = el('input', {
      className: 'timeline-slider',
      attrs: {
        id: 'timeline-range',
        type: 'range',
        min: '1',
        max: String(maxFrame),
        step: '30',
        value: String(targetFrame),
      },
    });
    slider.value = String(targetFrame);
    this.sliderEl = slider;

    const timeForm = el('form', { className: 'time-jump-form' });
    const timeLabel = el('label', {
      className: 'field-label-inline',
      text: 'MM:SS',
      attrs: { for: 'timeline-mmss-input' },
    });
    const timeInput = el('input', {
      className: 'input input-time',
      attrs: {
        id: 'timeline-mmss-input',
        type: 'text',
        value: formatFramesAsTime(targetFrame),
        inputmode: 'numeric',
        placeholder: '05:00',
        'aria-describedby': 'timeline-input-error',
      },
    });
    timeInput.value = formatFramesAsTime(targetFrame);
    this.timeInputEl = timeInput;

    const applyBtn = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Set',
      attrs: { type: 'submit' },
    });
    this.applyBtnEl = applyBtn;

    const errorEl = el('span', {
      className: 'field-error',
      attrs: { id: 'timeline-input-error', role: 'status' },
    });
    this.errorEl = errorEl;

    slider.addEventListener('input', () => {
      const f = Number(slider.value);
      const formatted = formatFramesAsTime(f);
      if (this.readoutEl) {
        this.readoutEl.textContent = formatted;
      }
      if (this.frameSubEl) {
        this.frameSubEl.textContent = `Frame ${f.toLocaleString()} / ${maxFrame.toLocaleString()}`;
      }
      timeInput.value = formatted;
      errorEl.textContent = '';
      this.props.onPreviewFrame?.(f);
    });

    slider.addEventListener('change', () => {
      if (this.locked) return;
      const f = Number(slider.value);
      this.props.onCommitTimestamp(f);
    });

    timeInput.addEventListener('input', () => {
      errorEl.textContent = '';
      timeInput.removeAttribute('aria-invalid');
    });

    timeForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.locked) return;
      try {
        const frame = parseTimeToFrames(timeInput.value, totalFrames);
        errorEl.textContent = '';
        timeInput.removeAttribute('aria-invalid');
        this.props.onCommitTimestamp(frame);
      } catch (err) {
        timeInput.setAttribute('aria-invalid', 'true');
        errorEl.textContent =
          err instanceof Error ? err.message : 'Invalid MM:SS format';
      }
    });

    timeForm.append(timeLabel, timeInput, applyBtn);

    const presets = el('div', {
      className: 'preset-row',
      attrs: { role: 'group', 'aria-label': 'Quick timeline jumps' },
    });
    this.presetButtons = [];
    for (const pct of [0.25, 0.5, 0.75]) {
      const frame = Math.min(maxFrame, Math.max(1, Math.floor(totalFrames * pct)));
      const btn = el('button', {
        className: 'btn btn-ghost btn-xs',
        text: `${Math.round(pct * 100)}% (${formatFramesAsTime(frame)})`,
        attrs: { type: 'button' },
      });
      btn.addEventListener('click', () => {
        if (!this.locked) {
          this.props.onCommitTimestamp(frame);
        }
      });
      this.presetButtons.push({ btn, frame });
      presets.append(btn);
    }

    const lockNoteEl = el('span', { className: 'lock-note' });
    lockNoteEl.hidden = true;
    this.lockNoteEl = lockNoteEl;

    const sliderRow = el('div', { className: 'slider-row' }, sliderLabel, slider);
    const barFooter = el('div', { className: 'timeline-footer' },
      timeForm,
      presets,
      lockNoteEl,
    );

    controls.append(sliderRow, barFooter, errorEl);
    panel.append(controls);
    this.root.append(panel);
  }

  private renderChangeReplayDrawer(): void {
    const drawer = this.changeReplayDrawerEl;
    if (!drawer) return;
    clearChildren(drawer);

    const intro = el('p', {
      className: 'change-replay-note',
      text: 'Load a different replay into this room. Everyone stays connected and can pick slots on the new map.',
    });

    const tabs = el('div', {
      className: 'change-replay-tabs',
      attrs: { role: 'tablist', 'aria-label': 'Replay source' },
    });

    const tabDefs: Array<{ id: ReplaySourceTab; label: string }> = [
      { id: 'url', label: 'Replay URL' },
      { id: 'file', label: 'Upload .sdfz' },
    ];
    if (this.localReplays.length > 0) {
      tabDefs.push({ id: 'local', label: `Server Replays (${this.localReplays.length})` });
    }

    for (const def of tabDefs) {
      const btn = el('button', {
        className: `btn btn-xs ${this.changeReplayTab === def.id ? 'btn-primary' : 'btn-ghost'}`,
        text: def.label,
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(this.changeReplayTab === def.id),
          ...(this.changeReplayBusy ? { disabled: '' } : {}),
        },
      });
      btn.addEventListener('click', () => {
        if (this.changeReplayBusy) return;
        this.changeReplayTab = def.id;
        this.changeReplayError = '';
        this.renderChangeReplayDrawer();
      });
      tabs.append(btn);
    }

    const form = el('form', { className: 'change-replay-form' });
    let urlInput: HTMLInputElement | null = null;
    let fileInput: HTMLInputElement | null = null;
    let localSelect: HTMLSelectElement | null = null;

    if (this.changeReplayTab === 'url') {
      urlInput = el('input', {
        className: 'input',
        attrs: {
          type: 'url',
          placeholder: 'https://bar-rts.com/replays/... or direct .sdfz URL',
          autocomplete: 'off',
          ...(this.changeReplayBusy ? { disabled: '' } : {}),
        },
      });
      form.append(urlInput);
    } else if (this.changeReplayTab === 'file') {
      fileInput = el('input', {
        className: 'input',
        attrs: {
          type: 'file',
          accept: '.sdfz',
          ...(this.changeReplayBusy ? { disabled: '' } : {}),
        },
      });
      form.append(fileInput);
    } else {
      localSelect = el('select', {
        className: 'input',
        attrs: {
          ...(this.changeReplayBusy ? { disabled: '' } : {}),
        },
      });
      for (const entry of this.localReplays) {
        localSelect.append(
          el('option', {
            text: `${entry.fileName} (${(entry.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`,
            attrs: { value: entry.fileName },
          }),
        );
      }
      form.append(localSelect);
    }

    const submitBtn = el('button', {
      className: 'btn btn-primary btn-sm',
      text: this.changeReplayBusy ? 'Loading replay…' : 'Load Replay',
      attrs: {
        type: 'submit',
        ...(this.changeReplayBusy ? { disabled: '' } : {}),
      },
    });
    const cancelBtn = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Cancel',
      attrs: {
        type: 'button',
        ...(this.changeReplayBusy ? { disabled: '' } : {}),
      },
    });
    cancelBtn.addEventListener('click', () => {
      if (this.changeReplayBusy) return;
      this.changeReplayOpen = false;
      this.changeReplayError = '';
      drawer.hidden = true;
      if (this.changeReplayBtnEl) {
        this.changeReplayBtnEl.setAttribute('aria-expanded', 'false');
        this.changeReplayBtnEl.textContent = 'Change Replay';
      }
    });

    const actions = el('div', { className: 'change-replay-actions' }, submitBtn, cancelBtn);
    form.append(actions);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.changeReplayBusy || this.locked) return;

      const req: {
        roomId: string;
        token: string;
        file?: File;
        replayUrl?: string;
        localReplayFile?: string;
      } = {
        roomId: this.currentRoomId,
        token: this.currentToken,
      };

      if (this.changeReplayTab === 'url') {
        const val = urlInput?.value.trim() ?? '';
        if (!val) {
          this.changeReplayError = 'Paste a bar-rts.com replay link or .sdfz URL.';
          this.renderChangeReplayDrawer();
          return;
        }
        req.replayUrl = val;
      } else if (this.changeReplayTab === 'file') {
        const f = fileInput?.files?.[0];
        if (!f) {
          this.changeReplayError = 'Choose a .sdfz replay file to upload.';
          this.renderChangeReplayDrawer();
          return;
        }
        req.file = f;
      } else {
        const chosen = localSelect?.value ?? '';
        if (!chosen) {
          this.changeReplayError = 'Select a replay from the list.';
          this.renderChangeReplayDrawer();
          return;
        }
        req.localReplayFile = chosen;
      }

      this.changeReplayBusy = true;
      this.changeReplayError = '';
      if (this.changeReplayBtnEl) {
        this.changeReplayBtnEl.disabled = true;
      }
      this.renderChangeReplayDrawer();

      void replaceRoomReplay(req)
        .then(({ state }) => {
          this.changeReplayBusy = false;
          this.changeReplayOpen = false;
          this.changeReplayError = '';
          this.props.onReplayChanged?.(state);
        })
        .catch((err: unknown) => {
          this.changeReplayBusy = false;
          this.changeReplayError =
            err instanceof Error ? err.message : 'Failed to load new replay';
          if (this.changeReplayBtnEl) {
            this.changeReplayBtnEl.disabled = this.locked;
          }
          this.renderChangeReplayDrawer();
        });
    });

    drawer.append(intro, tabs, form);
    if (this.changeReplayError) {
      drawer.append(
        el('p', {
          className: 'change-replay-error',
          text: this.changeReplayError,
          attrs: { role: 'alert' },
        }),
      );
    }
  }
}
