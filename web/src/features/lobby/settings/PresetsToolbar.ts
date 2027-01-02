import {
  type CustomLobbyConfig,
  type LobbyPreset,
  type LobbyPresetBot,
  type RoomState,
  type UpdateCustomConfig,
} from '@within-reason/shared';
import { deletePreset, importChobbyPresets, savePreset } from '../../../api.js';
import { el } from '../../../dom.js';
import type { ModOptionsPanelProps, PresetRequest } from './actions.js';
import type { CustomUnitsPanel } from './CustomUnitsPanel.js';
import { clampStartBoxRect } from '../../../customLobbyLogic.js';

/** Preserve omitted legacy settings and validate the complete layout before any edits. */
export function preparePreset(
  preset: LobbyPreset,
  custom: CustomLobbyConfig,
  allowedIds?: ReadonlySet<string>,
): { request: PresetRequest; dropped: number } {
  const boxes = preset.startBoxes;
  if (boxes && boxes.length !== custom.allyTeams.length) {
    throw new Error(`This preset has ${boxes.length} start boxes. The lobby has ${custom.allyTeams.length} teams.`);
  }
  if (!custom.isFfa && preset.bots?.some(bot => !custom.allyTeams.some(team => team.allyTeamId === bot.allyTeamId))) {
    throw new Error('This preset assigns bots to a team missing from the lobby.');
  }

  const config: UpdateCustomConfig = {};
  if (preset.mapName) config.mapName = preset.mapName;
  if (preset.startPosType !== undefined) config.startPosType = preset.startPosType;
  if (preset.tierStart !== undefined) config.tierStart = preset.tierStart;
  if (boxes || preset.mapName) {
    config.startBoxPresetIndex = null;
    config.startBoxesSetEncoded = null;
  }
  if (boxes) {
    config.allyTeams = custom.allyTeams.map(({ startPoly: _drop, ...team }, index) => ({
      ...team, startBox: clampStartBoxRect(boxes[index]),
    }));
  }
  const dropped: string[] = [];
  if (preset.enabledCustomUnits) {
    config.enabledCustomUnits = preset.enabledCustomUnits.filter(id => {
      if (!allowedIds || allowedIds.has(id)) return true;
      dropped.push(id);
      return false;
    });
  }
  const updates = Object.fromEntries(Object.entries(preset.modOptions).filter(([key]) =>
    !dropped.some(id => key.startsWith(`barcu_${id}_`)),
  ));
  return {
    request: {
      updates, presetName: preset.name,
      ...(Object.keys(config).length ? { config } : {}),
      ...(preset.bots?.length ? { bots: preset.bots } : {}),
    },
    dropped: dropped.length,
  };
}

export class PresetsToolbar {
  private presets: LobbyPreset[] = [];
  private receivedList = false;
  private selectedPresetId = '';
  private presetsBusy = false;
  private presetStatus = '';
  private presetError = '';
  private saveDrawerOpen = false;
  private pendingFocusSaveName = false;
  private saveName = '';
  private saveDesc = '';
  private confirmingDeleteId: string | null = null;
  private deleteConfirmTimer: ReturnType<typeof setTimeout> | null = null;

  private disposed = false;

  constructor(
    private readonly units: CustomUnitsPanel,
    private readonly applyPreset: ModOptionsPanelProps['onApplyPreset'],
    private readonly refresh: () => void,
  ) {}

  private clearDeleteConfirm(): void {
    this.confirmingDeleteId = null;
    if (this.deleteConfirmTimer !== null) {
      clearTimeout(this.deleteConfirmTimer);
      this.deleteConfirmTimer = null;
    }
  }

  destroy(): void {
    this.disposed = true;
    this.clearDeleteConfirm();
  }

  setPresets(presets: LobbyPreset[]): void {
    if (this.disposed) return;
    // A save or import can finish before the initial list request.
    if (!this.receivedList && this.presets.length) {
      const merged = new Map(presets.map(preset => [preset.id, preset]));
      for (const preset of this.presets) merged.set(preset.id, preset);
      this.presets = [...merged.values()];
    } else {
      this.presets = presets;
    }
    this.receivedList = true;
    if (!this.presets.some(p => p.id === this.selectedPresetId)) {
      this.selectedPresetId = this.presets[0]?.id ?? '';
    }
    this.refresh();
  }

  render(
    custom: CustomLobbyConfig,
    state: RoomState,
    canEdit: boolean,
    locked: boolean,
  ): HTMLElement {
    const wrap = el('div', { className: 'presets-toolbar-wrap' });
    wrap.append(
      el('div', { className: 'presets-toolbar-header' },
        el('span', { className: 'block-title', text: 'Server Presets' }),
        el('span', {
          className: 'preset-server-hint',
          text: 'Saved on server',
          attrs: {
            title:
              'Presets are stored on the server and persist across room restarts',
          },
        }),
      ),
    );
    const row = el('div', { className: 'presets-toolbar' });

    const select = el('select', {
      className: 'input input-sm preset-select',
      attrs: {
        'aria-label': 'Lobby Preset',
        ...(this.presetsBusy ? { disabled: '' } : {}),
      },
    });

    if (this.presets.length === 0) {
      select.append(
        el('option', {
          text: 'No saved presets yet',
          attrs: { value: '' },
        }),
      );
    } else {
      for (const preset of this.presets) {
        const opt = el('option', {
          text: `${preset.name}${preset.builtIn ? ' (Built-in)' : ''}`,
          attrs: { value: preset.id },
        });
        if (preset.id === this.selectedPresetId) {
          opt.selected = true;
        }
        select.append(opt);
      }
    }
    select.addEventListener('change', () => {
      this.selectedPresetId = select.value;
      this.clearDeleteConfirm();
      this.refresh();
    });

    const selectedPreset =
      this.presets.find((p) => p.id === this.selectedPresetId) ??
      this.presets[0] ??
      null;

    row.append(select);

    if (canEdit) {
      const applyBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: 'Apply Preset',
        attrs: {
          type: 'button',
          ...(locked || !this.applyPreset || !selectedPreset || this.presetsBusy
            ? { disabled: '' }
            : {}),
        },
      });
      applyBtn.addEventListener('click', async () => {
        if (this.disposed || !selectedPreset || locked || this.presetsBusy || !this.applyPreset) return;
        this.presetsBusy = true;
        this.presetStatus = '';
        this.presetError = '';
        this.refresh();
        try {
          const allowed = this.units.catalogLoaded
            ? new Set(this.units.getAllCustomUnits(custom.gameMode).map(unit => unit.id))
            : undefined;
          const { request, dropped } = preparePreset(selectedPreset, custom, allowed);
          await this.applyPreset(request);
          if (this.disposed) return;
          this.presetStatus = dropped
            ? `Applied preset "${selectedPreset.name}" (skipped ${dropped} mode-incompatible custom unit${dropped === 1 ? '' : 's'}).`
            : `Applied preset "${selectedPreset.name}".`;
        } catch (err) {
          this.presetError = err instanceof Error ? err.message : 'Failed to apply preset';
        } finally {
          this.presetsBusy = false;
          if (!this.disposed) this.refresh();
        }
      });

      const saveToggleBtn = el('button', {
        className: 'btn btn-secondary btn-sm',
        text: this.saveDrawerOpen ? 'Cancel Save' : 'Save Preset',
        attrs: {
          type: 'button',
          ...(this.presetsBusy ? { disabled: '' } : {}),
        },
      });
      saveToggleBtn.addEventListener('click', () => {
        this.saveDrawerOpen = !this.saveDrawerOpen;
        this.pendingFocusSaveName = this.saveDrawerOpen;
        this.presetError = '';
        this.refresh();
      });

      const canDelete = Boolean(selectedPreset && !selectedPreset.builtIn);
      if (!canDelete || this.confirmingDeleteId !== selectedPreset?.id) {
        if (this.confirmingDeleteId !== null && this.confirmingDeleteId !== selectedPreset?.id) {
          this.clearDeleteConfirm();
        }
      }

      let deleteControl: HTMLElement;
      if (
        canDelete &&
        selectedPreset &&
        this.confirmingDeleteId === selectedPreset.id &&
        !this.presetsBusy
      ) {
        const confirmDelBtn = el('button', {
          className: 'btn btn-danger btn-sm preset-delete-confirm-btn',
          text: 'Confirm delete?',
          attrs: {
            type: 'button',
            'data-focus-key': 'preset-delete-confirm',
          },
        });
        confirmDelBtn.addEventListener('click', async () => {
          if (this.disposed || !selectedPreset || selectedPreset.builtIn || this.presetsBusy) return;
          this.clearDeleteConfirm();
          this.presetsBusy = true;
          this.presetError = '';
          this.refresh();
          try {
            await deletePreset(selectedPreset.id);
            if (this.disposed) return;
            const next = this.presets.filter((p) => p.id !== selectedPreset.id);
            this.presets = next;
            this.selectedPresetId = next[0]?.id ?? '';
            this.presetStatus = `Deleted preset "${selectedPreset.name}".`;
          } catch (err) {
            this.presetError =
              err instanceof Error
                ? err.message
                : 'Failed to delete preset';
          } finally {
            this.presetsBusy = false;
            if (!this.disposed) this.refresh();
          }
        });
        const cancelDelBtn = el('button', {
          className: 'btn btn-ghost btn-sm preset-delete-cancel-btn',
          text: 'Cancel',
          attrs: {
            type: 'button',
            'data-focus-key': 'preset-delete-cancel',
          },
        });
        cancelDelBtn.addEventListener('click', () => {
          this.clearDeleteConfirm();
          this.refresh();
        });
        deleteControl = el(
          'span',
          { className: 'inline-confirm-group' },
          confirmDelBtn,
          cancelDelBtn,
        );
      } else {
        const deleteBtn = el('button', {
          className: 'btn btn-ghost btn-sm preset-delete-btn',
          text: 'Delete',
          attrs: {
            type: 'button',
            'data-focus-key': 'preset-delete',
            ...(!canDelete || this.presetsBusy ? { disabled: '' } : {}),
            title: canDelete
              ? `Delete preset ${selectedPreset?.name}`
              : 'Built-in presets cannot be deleted',
          },
        });
        deleteBtn.addEventListener('click', () => {
          if (this.disposed || !selectedPreset || selectedPreset.builtIn || this.presetsBusy) return;
          this.clearDeleteConfirm();
          this.confirmingDeleteId = selectedPreset.id;
          this.deleteConfirmTimer = setTimeout(() => {
            this.clearDeleteConfirm();
            if (!this.disposed) this.refresh();
          }, 10_000);
          this.refresh();
        });
        deleteControl = deleteBtn;
      }

      const importInput = el('input', {
        className: 'visually-hidden',
        attrs: {
          id: 'chobby-preset-import-input',
          type: 'file',
          accept: '.json,application/json',
        },
      });
      importInput.addEventListener('change', async () => {
        const file = importInput.files?.[0];
        if (this.disposed || !file || this.presetsBusy) return;
        this.presetsBusy = true;
        this.presetError = '';
        this.presetStatus = '';
        this.refresh();
        try {
          const text = await file.text();
          if (this.disposed) return;
          const parsed = JSON.parse(text) as Record<string, unknown>;
          const res = await importChobbyPresets(parsed);
          if (this.disposed) return;
          const merged = [...this.presets];
          for (const imp of res.imported) {
            const idx = merged.findIndex((p) => p.id === imp.id);
            if (idx >= 0) merged[idx] = imp;
            else merged.push(imp);
          }
          this.presets = merged;
          if (res.imported[0]) {
            this.selectedPresetId = res.imported[0].id;
          }
          this.presetStatus = `Imported ${res.count} Chobby preset${res.count === 1 ? '' : 's'}.`;
        } catch (err) {
          this.presetError =
            err instanceof Error
              ? err.message
              : 'Failed to import Chobby presets JSON';
        } finally {
          this.presetsBusy = false;
          if (!this.disposed) this.refresh();
        }
      });

      const importBtn = el('label', {
        className: 'btn btn-ghost btn-sm preset-import-label',
        text: 'Import Chobby JSON',
        attrs: { for: 'chobby-preset-import-input' },
      });

      row.append(applyBtn, saveToggleBtn, deleteControl, importInput, importBtn);
    }

    wrap.append(row);

    if (selectedPreset) {
      const summaryParts: string[] = [];
      if (selectedPreset.mapName) {
        summaryParts.push(`Map: ${selectedPreset.mapName}`);
      }
      const modOptCount = Object.keys(selectedPreset.modOptions ?? {}).length;
      if (modOptCount > 0) {
        summaryParts.push(`${modOptCount} rule${modOptCount === 1 ? '' : 's'}`);
      }
      const unitCount = selectedPreset.enabledCustomUnits?.length ?? 0;
      if (unitCount > 0) {
        summaryParts.push(`${unitCount} custom unit${unitCount === 1 ? '' : 's'}`);
      }
      const botCount = selectedPreset.bots?.length ?? 0;
      if (botCount > 0) {
        summaryParts.push(`${botCount} bot${botCount === 1 ? '' : 's'}`);
      }
      if (selectedPreset.tierStart?.tier) {
        summaryParts.push(`Tier Start: ${selectedPreset.tierStart.tier.toUpperCase()}`);
      }
      if (summaryParts.length > 0) {
        wrap.append(
          el('p', {
            className: 'preset-contents-summary',
            text: summaryParts.join(' · '),
          }),
        );
      }
    }

    if (selectedPreset?.description) {
      wrap.append(
        el('p', { className: 'field-hint', text: selectedPreset.description }),
      );
    }

    if (canEdit && this.saveDrawerOpen) {
      const saveForm = el('form', { className: 'preset-save-form' });
      const nameLabel = el('label', {
        className: 'visually-hidden',
        text: 'Preset name',
        attrs: { for: 'preset-save-name' },
      });
      const nameInput = el('input', {
        className: 'input input-sm',
        attrs: {
          id: 'preset-save-name',
          type: 'text',
          placeholder: 'Preset name (e.g. T2 Eco Chaos)',
          'aria-label': 'Preset name',
          maxlength: '48',
          required: '',
        },
      });
      nameInput.value = this.saveName;
      nameInput.addEventListener('input', () => {
        this.saveName = nameInput.value;
      });

      const descLabel = el('label', {
        className: 'visually-hidden',
        text: 'Preset description (optional)',
        attrs: { for: 'preset-save-desc' },
      });
      const descInput = el('input', {
        className: 'input input-sm',
        attrs: {
          id: 'preset-save-desc',
          type: 'text',
          placeholder: 'Description (optional)',
          'aria-label': 'Preset description (optional)',
          maxlength: '120',
        },
      });
      descInput.value = this.saveDesc;
      descInput.addEventListener('input', () => {
        this.saveDesc = descInput.value;
      });

      const confirmSaveBtn = el('button', {
        className: 'btn btn-primary btn-sm',
        text: this.presetsBusy ? 'Saving…' : 'Save Current Setup',
        attrs: {
          type: 'submit',
          ...(this.presetsBusy ? { disabled: '' } : {}),
        },
      });

      saveForm.append(nameLabel, nameInput, descLabel, descInput, confirmSaveBtn);
      if (this.pendingFocusSaveName) {
        this.pendingFocusSaveName = false;
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => nameInput.focus?.());
        } else {
          nameInput.focus?.();
        }
      }
      saveForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (this.disposed || !name || this.presetsBusy) return;
        this.presetsBusy = true;
        this.presetError = '';
        this.refresh();
        try {
          const bots: LobbyPresetBot[] = state.slots
            .filter((s) => s.mode === 'ai' && s.allyTeamId !== null)
            .map((s) => ({
              allyTeamId: s.allyTeamId!,
              aiShortName: s.aiShortName ?? 'BARb',
              ...(s.aiVersion ? { aiVersion: s.aiVersion } : {}),
              aiKind: s.aiKind ?? 'skirmish',
              ...(s.aiOptions ? { aiOptions: s.aiOptions } : {}),
              ...(s.faction ? { faction: s.faction } : {}),
              ...(s.handicap ? { handicap: s.handicap } : {}),
              ...(s.startBranch ? { startBranch: s.startBranch } : {}),
            }));

          const saved = await savePreset({
            name,
            description: descInput.value.trim() || undefined,
            mapName: custom.mapName,
            startPosType: custom.startPosType,
            modOptions: custom.modOptions,
            startBoxes: custom.allyTeams.map((t) => t.startBox),
            bots: bots.length > 0 ? bots : undefined,
            enabledCustomUnits: [...this.units.desiredUnits(custom)],
            tierStart: custom.tierStart ?? null,
          });
          if (this.disposed) return;
          const next = [...this.presets.filter((p) => p.id !== saved.id), saved];
          this.presets = next;
          this.selectedPresetId = saved.id;
          this.saveDrawerOpen = false;
          this.saveName = '';
          this.saveDesc = '';
          this.presetStatus = `Saved preset "${saved.name}".`;
        } catch (err) {
          this.presetError =
            err instanceof Error
              ? err.message
              : 'Failed to save preset';
        } finally {
          this.presetsBusy = false;
          if (!this.disposed) this.refresh();
        }
      });
      wrap.append(saveForm);
    }

    if (this.presetStatus) {
      wrap.append(
        el('p', {
          className: 'field-hint preset-status-ok',
          text: this.presetStatus,
          attrs: { role: 'status' },
        }),
      );
    }
    if (this.presetError) {
      wrap.append(
        el('p', {
          className: 'field-error',
          text: this.presetError,
          attrs: { role: 'alert' },
        }),
      );
    }

    return wrap;
  }
}
