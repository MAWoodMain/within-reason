import type { RoomState } from '@bar-resume/shared';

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
}

export class TimelinePicker {
  private readonly root: HTMLElement;
  private readonly props: TimelinePickerProps;

  private mountedRoomId: string | null = null;
  private mountedTotalFrames = 0;
  private lastTargetFrame: number | null = null;
  private locked = false;

  private readoutEl: HTMLElement | null = null;
  private frameSubEl: HTMLElement | null = null;
  private sliderEl: HTMLInputElement | null = null;
  private timeInputEl: HTMLInputElement | null = null;
  private applyBtnEl: HTMLButtonElement | null = null;
  private presetButtons: Array<{ btn: HTMLButtonElement; frame: number }> = [];
  private lockNoteEl: HTMLElement | null = null;
  private errorEl: HTMLElement | null = null;

  constructor(root: HTMLElement, props: TimelinePickerProps) {
    this.root = root;
    this.props = props;
  }

  render(state: RoomState, isHost: boolean): void {
    const { replay, targetFrame, matchStatus } = state;
    const totalFrames = Math.max(2, replay.totalFrames);
    const maxFrame = totalFrames - 1;
    const locked = !isHost || isMatchStatusActive(matchStatus);
    this.locked = locked;

    if (
      this.mountedRoomId !== state.roomId ||
      this.mountedTotalFrames !== totalFrames ||
      !this.timeInputEl ||
      !this.sliderEl
    ) {
      this.buildDom(state, totalFrames, maxFrame);
      this.mountedRoomId = state.roomId;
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
        this.lockNoteEl.textContent = 'Only the host can change the resume timestamp.';
        this.lockNoteEl.hidden = false;
      } else if (isMatchStatusActive(matchStatus)) {
        this.lockNoteEl.textContent = 'Stop the active match to adjust timestamp.';
        this.lockNoteEl.hidden = false;
      } else {
        this.lockNoteEl.textContent = '';
        this.lockNoteEl.hidden = true;
      }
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

    const header = el('div', { className: 'timeline-header' },
      el('div', { className: 'timeline-meta' },
        el('h2', {
          className: 'panel-title',
          text: replay.mapName || 'Unknown Map',
          attrs: { id: 'timeline-heading' },
        }),
        el('p', {
          className: 'meta-chips',
        },
          el('span', { className: 'meta-chip', text: replay.gameType }),
          el('span', { className: 'meta-chip', text: `Engine ${replay.engineVersion}` }),
          el('span', {
            className: 'meta-chip',
            text: `Length ${formatFramesAsTime(totalFrames)} (${totalFrames.toLocaleString()} frames)`,
          }),
        ),
      ),
      el('div', { className: 'target-readout' },
        el('span', { className: 'target-label', text: 'Resume At' }),
        this.readoutEl,
        this.frameSubEl,
      ),
    );

    panel.append(header);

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
      text: 'Set Time',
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
}
