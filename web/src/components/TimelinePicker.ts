import type { RoomState } from '@bar-resume/shared';

import { clearChildren, el } from '../dom.js';
import {
  formatFramesAsTime,
  isMatchStatusActive,
  parseTimeToFrames,
} from '../rosterLogic.js';

export interface TimelinePickerProps {
  onCommitTimestamp: (targetFrame: number) => void;
}

export class TimelinePicker {
  private readonly root: HTMLElement;
  private readonly props: TimelinePickerProps;

  constructor(root: HTMLElement, props: TimelinePickerProps) {
    this.root = root;
    this.props = props;
  }

  render(state: RoomState, isHost: boolean): void {
    clearChildren(this.root);

    const { replay, targetFrame, matchStatus } = state;
    const totalFrames = Math.max(2, replay.totalFrames);
    const maxFrame = totalFrames - 1;
    const locked = !isHost || isMatchStatusActive(matchStatus);

    const panel = el('section', {
      className: 'panel timeline-panel',
      attrs: { 'aria-labelledby': 'timeline-heading' },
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
        el('strong', {
          className: 'target-clock',
          text: formatFramesAsTime(targetFrame),
          attrs: { id: 'target-clock-readout' },
        }),
        el('span', {
          className: 'target-frame-sub',
          text: `Frame ${targetFrame.toLocaleString()} / ${maxFrame.toLocaleString()}`,
        }),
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
        ...(locked ? { disabled: '' } : {}),
      },
    });
    slider.value = String(targetFrame);

    const readoutEl = header.querySelector('#target-clock-readout') as HTMLElement;
    const frameSubEl = header.querySelector('.target-frame-sub') as HTMLElement;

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
        ...(locked ? { disabled: '' } : {}),
      },
    });
    timeInput.value = formatFramesAsTime(targetFrame);

    const applyBtn = el('button', {
      className: 'btn btn-secondary btn-sm',
      text: 'Set Time',
      attrs: { type: 'submit', ...(locked ? { disabled: '' } : {}) },
    });

    const errorEl = el('span', {
      className: 'field-error',
      attrs: { id: 'timeline-input-error', role: 'status' },
    });

    slider.addEventListener('input', () => {
      const f = Number(slider.value);
      const formatted = formatFramesAsTime(f);
      readoutEl.textContent = formatted;
      frameSubEl.textContent = `Frame ${f.toLocaleString()} / ${maxFrame.toLocaleString()}`;
      timeInput.value = formatted;
      errorEl.textContent = '';
    });

    slider.addEventListener('change', () => {
      if (locked) return;
      const f = Number(slider.value);
      this.props.onCommitTimestamp(f);
    });

    timeInput.addEventListener('input', () => {
      errorEl.textContent = '';
      timeInput.removeAttribute('aria-invalid');
    });

    timeForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (locked) return;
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
    for (const pct of [0.25, 0.5, 0.75]) {
      const frame = Math.min(maxFrame, Math.max(1, Math.floor(totalFrames * pct)));
      const btn = el('button', {
        className: 'btn btn-ghost btn-xs',
        text: `${Math.round(pct * 100)}% (${formatFramesAsTime(frame)})`,
        attrs: { type: 'button', ...(locked ? { disabled: '' } : {}) },
      });
      btn.addEventListener('click', () => {
        if (!locked) {
          this.props.onCommitTimestamp(frame);
        }
      });
      presets.append(btn);
    }

    const sliderRow = el('div', { className: 'slider-row' }, sliderLabel, slider);
    const barFooter = el('div', { className: 'timeline-footer' },
      timeForm,
      presets,
      !isHost
        ? el('span', {
            className: 'lock-note',
            text: 'Only the host can change the resume timestamp.',
          })
        : isMatchStatusActive(matchStatus)
          ? el('span', {
              className: 'lock-note',
              text: 'Stop the active match to adjust timestamp.',
            })
          : null,
    );

    controls.append(sliderRow, barFooter, errorEl);
    panel.append(controls);
    this.root.append(panel);
  }
}
