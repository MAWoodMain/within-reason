import {
  detectTdDomainCoverageWarnings,
  SKYFAIR_OPTIONS,
  SKYFAIR_TOWERS,
  SKYFAIR_UNITS,
  TD_BUILTIN_TOWERS,
  TD_DEFAULT_MOD_OPTIONS,
  tdPrepSecondsDefault,
  TD_DIFFICULTIES,
  TD_DOMAINS,
  TD_PREP_MODES,
  TD_TOWER_CATEGORIES,
  TD_VERSUS_LOCKED_OPTIONS,
  TD_VERSUS_MIN_PLAYERS,
  TD_VERSUS_MAX_PLAYERS,
  TD_WAVE_PRESETS,
  type BarMutatorUnitSummary,
  type RoomState,
  type TdDomainId,
  type TdTowerCategory,
} from '@within-reason/shared';
import {
  countModifiedTdOptions,
  getTdCreepPackOptions,
  getTdDifficultyInfo,
  getTdEnabledDomainIds,
  getTdEnabledTowerIds,
} from '../../../customLobbyLogic.js';
import { clearChildren, el } from '../../../dom.js';
import { captureFocus, restoreFocus } from '../focusGuard.js';
import { isMatchStatusActive } from '../../../rosterLogic.js';
import type { ModOptionsPanelProps, ScheduleOptionUpdate } from './actions.js';
import type { CustomUnitsPanel } from './CustomUnitsPanel.js';

export class TdSettings {
  private confirmingReset = false;
  private resetConfirmTimer: ReturnType<typeof setTimeout> | null = null;
  private latestArgs: { state: RoomState; canEdit: boolean; isHost: boolean } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly props: ModOptionsPanelProps,
    private readonly units: CustomUnitsPanel,
    private readonly scheduleOptionUpdate: ScheduleOptionUpdate,
  ) {}

  private clearResetConfirm(): void {
    this.confirmingReset = false;
    if (this.resetConfirmTimer !== null) {
      clearTimeout(this.resetConfirmTimer);
      this.resetConfirmTimer = null;
    }
  }

  destroy(): void {
    this.clearResetConfirm();
    this.latestArgs = null;
  }

  render(state: RoomState, canEdit: boolean, isHost: boolean): void {
    const focusSnap = captureFocus(this.root);
    this.latestArgs = { state, canEdit, isHost };
    const custom = state.customLobby!;
    const locked = !canEdit || isMatchStatusActive(state.matchStatus);
    const modOptions = custom.modOptions;
    const versus = modOptions.td_variant === 'versus';
    const prepDefault = tdPrepSecondsDefault(modOptions.td_variant);
    if (versus) this.units.closeCustomUnitsModal();
    const allCustomUnits = versus ? [] : this.units.getAllCustomUnits('td');
    const enabledCustomSet = this.units.getEnabledCustomUnitSet(custom);
    const modifiedCount = countModifiedTdOptions(modOptions);
    if (locked || modifiedCount === 0) {
      this.clearResetConfirm();
    }

    clearChildren(this.root);

    const panel = el('section', {
      className: 'panel modoptions-panel td-settings-panel',
      attrs: { 'aria-labelledby': 'modoptions-heading' },
    });

    const headerActions = el('div', { className: 'td-settings-header-actions' });
    if (!locked && SKYFAIR_UNITS.every(id => allCustomUnits.some(unit => unit.id === id))) {
      const play = el('button', {
        className: 'btn btn-secondary btn-xs',
        text: 'Play Skyfair',
        attrs: { type: 'button', title: `${SKYFAIR_TOWERS.length} defenses, twelve floats and Quick 15 on Whaletail Pier` },
      });
      play.addEventListener('click', () => {
        this.props.onSetModOptions({ updates: { ...SKYFAIR_OPTIONS } });
      });
      headerActions.append(play);
    }
    if (!locked && modifiedCount > 0) {
      if (this.confirmingReset) {
        const confirmResetBtn = el('button', {
          className: 'btn btn-danger btn-xs td-reset-confirm-btn',
          text: 'Confirm reset?',
          attrs: { type: 'button', 'data-focus-key': 'td-reset-confirm' },
        });
        confirmResetBtn.addEventListener('click', () => {
          this.clearResetConfirm();
          this.props.onSetModOptions({
            updates: {
              td_layout: TD_DEFAULT_MOD_OPTIONS.td_layout,
              td_wave_preset: TD_DEFAULT_MOD_OPTIONS.td_wave_preset,
              td_difficulty: TD_DEFAULT_MOD_OPTIONS.td_difficulty,
              td_start_metal: TD_DEFAULT_MOD_OPTIONS.td_start_metal,
              td_lives: TD_DEFAULT_MOD_OPTIONS.td_lives,
              td_prep_seconds: prepDefault,
              ...(isHost ? { td_director: 'off' } : {}),
              td_prep_mode: TD_DEFAULT_MOD_OPTIONS.td_prep_mode,
              td_creep_pack: TD_DEFAULT_MOD_OPTIONS.td_creep_pack,
              td_domains: TD_DEFAULT_MOD_OPTIONS.td_domains,
              td_enabled_towers: TD_DEFAULT_MOD_OPTIONS.td_enabled_towers,
              td_tower_evolutions: TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions,
              ...(versus ? TD_VERSUS_LOCKED_OPTIONS : {}),
              ...(versus && isHost ? { td_sabotage: '0' } : {}),
            },
          });
        });
        const cancelResetBtn = el('button', {
          className: 'btn btn-ghost btn-xs td-reset-cancel-btn',
          text: 'Cancel',
          attrs: { type: 'button', 'data-focus-key': 'td-reset-cancel' },
        });
        cancelResetBtn.addEventListener('click', () => {
          this.clearResetConfirm();
          if (this.latestArgs) {
            this.render(this.latestArgs.state, this.latestArgs.canEdit, this.latestArgs.isHost);
          }
        });
        headerActions.append(
          el('span', { className: 'inline-confirm-group' }, confirmResetBtn, cancelResetBtn),
        );
      } else {
        const resetBtn = el('button', {
          className: 'btn btn-ghost btn-xs td-reset-defaults-btn',
          text: 'Reset Defaults',
          attrs: { type: 'button', 'data-focus-key': 'td-reset-defaults' },
        });
        resetBtn.addEventListener('click', () => {
          this.clearResetConfirm();
          this.confirmingReset = true;
          this.resetConfirmTimer = setTimeout(() => {
            this.clearResetConfirm();
            if (this.latestArgs) {
              this.render(this.latestArgs.state, this.latestArgs.canEdit, this.latestArgs.isHost);
            }
          }, 10_000);
          if (this.latestArgs) {
            this.render(this.latestArgs.state, this.latestArgs.canEdit, this.latestArgs.isHost);
          }
        });
        headerActions.append(resetBtn);
      }
    }

    const header = el(
      'div',
      { className: 'td-settings-header' },
      el(
        'div',
        { className: 'modoptions-summary-left' },
        el('h2', {
          className: 'panel-title',
          text: 'Tower Defense Settings',
          attrs: { id: 'modoptions-heading' },
        }),
        el('span', {
          className: `meta-chip modopt-summary-count ${modifiedCount > 0 ? 'chip-preset is-modified' : 'is-subtle'}`,
          text: modifiedCount > 0 ? `${modifiedCount} Modified` : 'Standard Defaults',
        }),
        !canEdit
          ? el('span', {
              className: 'meta-chip view-only-badge',
              text: 'View only · Host controls rules',
            })
          : null,
      ),
      headerActions,
    );

    // 1. Core Match Settings Grid
    const settingsGrid = el('div', { className: 'td-settings-grid' });
    settingsGrid.append(this.buildTdSelectCard(
      'td_variant',
      'Variant',
      versus
        ? `${TD_VERSUS_MIN_PLAYERS}–${TD_VERSUS_MAX_PLAYERS} players defend separate lanes with their own metal and lives. The last player standing wins.`
        : 'Defend together with shared lives and metal.',
      versus ? 'versus' : 'coop',
      'coop',
      [{ key: 'coop', label: 'Co-op' }, { key: 'versus', label: 'Versus' }],
      locked || (!isHost && modOptions.td_sabotage === '1'),
      (value) => this.scheduleOptionUpdate('td_variant', value, 0),
    ));
    if (versus) {
      const sabotageLocked = locked || !isHost;
      const sabotage = el('input', {
        attrs: { type: 'checkbox', id: 'td-opt-td_sabotage', ...(sabotageLocked ? { disabled: '' } : {}) },
      });
      sabotage.checked = modOptions.td_sabotage === '1';
      sabotage.addEventListener('change', () => {
        if (!sabotageLocked) this.scheduleOptionUpdate('td_sabotage', sabotage.checked ? '1' : '0', 0);
      });
      settingsGrid.append(el('article', { className: 'modopt-card td-setting-card' },
        el('label', { className: 'modopt-name', attrs: { for: 'td-opt-td_sabotage' } }, sabotage, ' Allow sabotage'),
        el('p', { className: 'field-hint', text: 'Spend metal during prep to send extra creeps into an opponent’s lane.' }),
      ));
    }

    const wavePresetVal =
      modOptions.td_wave_preset ?? TD_DEFAULT_MOD_OPTIONS.td_wave_preset;
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_wave_preset',
        'Wave Preset',
        'Choose 15-wave sprint, 30-wave campaign, or endless survival.',
        wavePresetVal,
        TD_DEFAULT_MOD_OPTIONS.td_wave_preset,
        TD_WAVE_PRESETS.map((w) => ({
          key: w.id,
          label: w.waves > 0 ? `${w.name} (${w.waves} Waves)` : `${w.name} (∞)`,
        })),
        locked || versus,
        (nextVal) => {
          this.scheduleOptionUpdate('td_wave_preset', nextVal, 0);
        },
      ),
    );

    const diffVal =
      modOptions.td_difficulty ?? TD_DEFAULT_MOD_OPTIONS.td_difficulty;
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_difficulty',
        'Difficulty',
        'Scales creep HP, kill bounty, starting metal, and lives.',
        diffVal,
        TD_DEFAULT_MOD_OPTIONS.td_difficulty,
        TD_DIFFICULTIES.map((d) => ({
          key: d.id,
          label: `${d.name} (${Math.round(d.hpMult * 100)}% HP · ${d.lives} Lives)`,
        })),
        locked,
        (nextVal) => {
          const info = getTdDifficultyInfo(nextVal);
          this.props.onSetModOptions({
            updates: {
              td_difficulty: info.id,
              td_start_metal: String(info.startMetal),
              td_lives: String(info.lives),
            },
          });
        },
      ),
    );

    settingsGrid.append(this.buildTdSelectCard(
      'td_tower_evolutions',
      'Tower Evolutions',
      'Spend metal at max rank to unlock a special upgrade for each tower.',
      modOptions.td_tower_evolutions ?? TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions,
      TD_DEFAULT_MOD_OPTIONS.td_tower_evolutions,
      [{ key: '1', label: 'On' }, { key: '0', label: 'Off' }],
      locked,
      (value) => this.scheduleOptionUpdate('td_tower_evolutions', value, 0),
    ));

    const startMetalVal =
      modOptions.td_start_metal ?? TD_DEFAULT_MOD_OPTIONS.td_start_metal;
    settingsGrid.append(
      this.buildTdNumberCard(
        'td_start_metal',
        'Starting Metal',
        versus ? 'Starting metal for each player.' : 'Shared starting metal pool granted to defenders.',
        startMetalVal,
        TD_DEFAULT_MOD_OPTIONS.td_start_metal,
        200,
        5000,
        25,
        locked,
      ),
    );

    const livesVal = modOptions.td_lives ?? TD_DEFAULT_MOD_OPTIONS.td_lives;
    settingsGrid.append(
      this.buildTdNumberCard(
        'td_lives',
        versus ? 'Lives per Player' : 'Shared Lives',
        versus ? 'Players are eliminated when their lane runs out of lives.' : 'Total lives lost to creep leaks before defeat.',
        livesVal,
        TD_DEFAULT_MOD_OPTIONS.td_lives,
        1,
        100,
        1,
        locked,
      ),
    );

    const prepSecVal =
      modOptions.td_prep_seconds ?? prepDefault;
    settingsGrid.append(
      this.buildTdNumberCard(
        'td_prep_seconds',
        'Prep Timer (Seconds)',
        versus ? 'Seconds between waves. The opening setup lasts 20 seconds.' : 'Countdown between waves in Timed prep mode.',
        prepSecVal,
        prepDefault,
        5,
        60,
        versus ? 1 : 5,
        locked,
      ),
    );

    if (!versus) settingsGrid.append(this.buildTdSelectCard(
      'td_director', 'Live director',
      'Share wave stats with admins and agents. Manual allows future HP changes. Adaptive also adjusts automatically. Type /directorstop in game to freeze tuning.',
      modOptions.td_director ?? 'off', 'off',
      [{key:'off',label:'Off'}, {key:'observe',label:'Observe only'},
        {key:'manual',label:'Manual tuning'}, {key:'adaptive',label:'Adaptive tuning'}],
      locked || !isHost, value => this.scheduleOptionUpdate('td_director', value, 0),
    ));

    const prepModeVal =
      modOptions.td_prep_mode ?? TD_DEFAULT_MOD_OPTIONS.td_prep_mode;
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_prep_mode',
        'Prep Timer Mode',
        'Timed countdown, Manual wave trigger, or Auto-send.',
        prepModeVal,
        TD_DEFAULT_MOD_OPTIONS.td_prep_mode,
        TD_PREP_MODES.map((p) => ({
          key: p.id,
          label: p.name,
        })),
        locked || versus,
        (nextVal) => {
          this.scheduleOptionUpdate('td_prep_mode', nextVal, 0);
        },
      ),
    );

    const creepPackVal =
      modOptions.td_creep_pack ?? TD_DEFAULT_MOD_OPTIONS.td_creep_pack;
    const creepPackOptions = getTdCreepPackOptions(allCustomUnits, creepPackVal);
    settingsGrid.append(
      this.buildTdSelectCard(
        'td_creep_pack',
        'Creep Pack',
        'Choose built-in BAR creeps or an installed custom TD creep pack.',
        creepPackVal,
        TD_DEFAULT_MOD_OPTIONS.td_creep_pack,
        creepPackOptions.map((o) => ({ key: o.id, label: o.label })),
        locked || versus,
        (nextVal) => {
          this.scheduleOptionUpdate('td_creep_pack', nextVal, 0);
        },
      ),
    );

    // 2. Special Wave Domains
    const enabledDomains = getTdEnabledDomainIds(modOptions);
    const enabledDomainSet = new Set<TdDomainId>(enabledDomains);
    const domainsSection = el('div', { className: 'td-domains-section' });
    domainsSection.append(
      el(
        'div',
        { className: 'td-subsection-header' },
        el('h3', { className: 'block-title', text: 'Special Wave Domains' }),
        el('span', {
          className: 'field-hint',
          text: `${enabledDomains.length} / ${TD_DOMAINS.length} active`,
        }),
      ),
    );

    const domainPills = el('div', {
      className: 'td-domain-pills',
      attrs: { role: 'group', 'aria-label': 'Special Wave Domains' },
    });

    for (const dom of TD_DOMAINS) {
      const isRequired = Boolean(dom.required);
      const isEnabled = isRequired || enabledDomainSet.has(dom.id);
      const btn = el(
        'button',
        {
          className: `td-domain-pill ${isEnabled ? 'is-active' : ''} ${isRequired ? 'is-required' : ''}`.trim(),
          attrs: {
            type: 'button',
            'data-td-domain': dom.id,
            'aria-pressed': String(isEnabled),
            title: isRequired
              ? `${dom.description} (Always active)`
              : dom.description,
            ...(locked || isRequired ? { disabled: '' } : {}),
          },
        },
        el('span', { className: 'td-domain-name', text: dom.name }),
        isRequired
          ? el('span', { className: 'td-domain-req-tag', text: 'Base' })
          : null,
      );
      btn.addEventListener('click', () => {
        if (locked || isRequired) return;
        const nextSet = new Set<TdDomainId>(enabledDomainSet);
        nextSet.add('standard');
        if (nextSet.has(dom.id)) {
          nextSet.delete(dom.id);
        } else {
          nextSet.add(dom.id);
        }
        const ordered = TD_DOMAINS.map((d) => d.id).filter((id) =>
          nextSet.has(id),
        );
        this.props.onSetModOptions({
          updates: { td_domains: ordered.join(',') },
        });
      });
      domainPills.append(btn);
    }
    domainsSection.append(domainPills);

    // 3. Domain Coverage Warning Banner
    const enabledTowerIds = getTdEnabledTowerIds(modOptions);
    const enabledTowerSet = new Set<string>(enabledTowerIds);
    const coverageWarnings = detectTdDomainCoverageWarnings(
      enabledTowerIds,
      enabledDomains,
      allCustomUnits,
    );

    let warningBanner: HTMLElement | null = null;
    if (coverageWarnings.length > 0) {
      const list = el('ul', { className: 'td-coverage-warning-list' });
      for (const warn of coverageWarnings) {
        list.append(el('li', { text: warn }));
      }
      warningBanner = el(
        'div',
        {
          className: 'alert-banner is-warning td-coverage-warning',
          attrs: { role: 'alert' },
        },
        el('strong', {
          className: 'td-coverage-warning-title',
          text: 'Coverage Warning',
        }),
        list,
      );
    }

    // 4. Lobby-Configurable Tower Roster
    interface TdRosterTowerEntry {
      id: string;
      name: string;
      category: TdTowerCategory;
      cost: number;
      footprint: readonly [number, number];
      counters: readonly TdDomainId[];
      description: string;
      isCustom: boolean;
    }

    const rosterTowers: TdRosterTowerEntry[] = [
      ...TD_BUILTIN_TOWERS.map((t) => ({
        id: t.id,
        name: t.name,
        category: t.category,
        cost: t.cost,
        footprint: t.footprint,
        counters: t.counters,
        description: t.description,
        isCustom: false,
      })),
      ...allCustomUnits
        .filter(
          (u): u is BarMutatorUnitSummary & { td: { role: 'tower'; category: TdTowerCategory; cost: number; footprint?: [number, number]; counters?: TdDomainId[] } } =>
            u.td?.role === 'tower' && enabledCustomSet.has(u.id),
        )
        .map((u) => ({
          id: u.id,
          name: u.name,
          category: u.td.category,
          cost: u.td.cost,
          footprint: u.td.footprint ?? ([2, 2] as const),
          counters: u.td.counters ?? [],
          description: u.description,
          isCustom: true,
        })),
    ];

    const allRosterTowerIds = rosterTowers.map((t) => t.id);
    const activeRosterCount = allRosterTowerIds.filter((id) =>
      enabledTowerSet.has(id),
    ).length;

    const emitEnabledTowers = (nextSet: Set<string>) => {
      const ordered = allRosterTowerIds.filter((id) => nextSet.has(id));
      for (const extraId of nextSet) {
        if (!ordered.includes(extraId)) {
          ordered.push(extraId);
        }
      }
      this.props.onSetModOptions({
        updates: { td_enabled_towers: ordered.join(',') },
      });
    };

    const rosterSection = el('div', { className: 'td-tower-roster-section' });
    const selectAllBtn = el('button', {
      className: 'btn btn-secondary btn-xs td-towers-select-all-btn',
      text: 'Select All',
      attrs: {
        type: 'button',
        ...(locked || activeRosterCount === rosterTowers.length
          ? { disabled: '' }
          : {}),
      },
    });
    selectAllBtn.addEventListener('click', () => {
      if (locked) return;
      emitEnabledTowers(new Set(allRosterTowerIds));
    });

    rosterSection.append(
      el(
        'div',
        { className: 'td-tower-roster-header' },
        el(
          'div',
          { className: 'td-tower-roster-title-wrap' },
          el('h3', { className: 'block-title', text: 'Tower Roster' }),
          el('span', {
            className: 'meta-chip is-subtle',
            text: `${activeRosterCount} / ${rosterTowers.length} enabled`,
          }),
        ),
        selectAllBtn,
      ),
      el('p', { className: 'field-hint', text: 'Higher ranks boost damage up to 4× or extend detection range, even with evolutions off.' }),
    );

    const categoriesWrap = el('div', { className: 'td-tower-categories' });

    for (const cat of TD_TOWER_CATEGORIES) {
      const catTowers = rosterTowers.filter((t) => t.category === cat.id);
      if (catTowers.length === 0) continue;

      const catEnabledCount = catTowers.filter((t) =>
        enabledTowerSet.has(t.id),
      ).length;
      const allCatEnabled = catEnabledCount === catTowers.length;

      const catToggleBtn = el('button', {
        className: 'btn btn-ghost btn-xs td-category-toggle-btn',
        text: allCatEnabled ? 'Disable Category' : 'Enable Category',
        attrs: {
          type: 'button',
          'data-td-category-toggle': cat.id,
          'aria-pressed': String(allCatEnabled),
          ...(locked ? { disabled: '' } : {}),
        },
      });
      catToggleBtn.addEventListener('click', () => {
        if (locked) return;
        const nextSet = new Set(enabledTowerSet);
        if (allCatEnabled) {
          for (const t of catTowers) nextSet.delete(t.id);
        } else {
          for (const t of catTowers) nextSet.add(t.id);
        }
        emitEnabledTowers(nextSet);
      });

      const catGroup = el(
        'div',
        {
          className: 'td-tower-category-group',
          attrs: { 'data-td-category': cat.id },
        },
        el(
          'div',
          { className: 'td-tower-category-header' },
          el(
            'div',
            { className: 'td-tower-category-meta' },
            el('strong', { className: 'td-tower-category-name', text: cat.name }),
            el('span', {
              className: 'td-tower-category-count',
              text: `${catEnabledCount}/${catTowers.length}`,
            }),
            el('span', {
              className: 'field-hint',
              text: cat.description,
            }),
          ),
          catToggleBtn,
        ),
      );

      const towerGrid = el('div', { className: 'td-tower-grid' });
      for (const tower of catTowers) {
        const isTowerEnabled = enabledTowerSet.has(tower.id);
        const checkboxId = `td-tower-${tower.id}`;
        const checkbox = el('input', {
          className: 'td-tower-checkbox',
          attrs: {
            id: checkboxId,
            type: 'checkbox',
            'data-td-tower-id': tower.id,
            'aria-label': `Enable ${tower.name}`,
            ...(isTowerEnabled ? { checked: '' } : {}),
            ...(locked ? { disabled: '' } : {}),
          },
        });
        checkbox.checked = isTowerEnabled;
        checkbox.addEventListener('change', () => {
          if (locked) return;
          const nextSet = new Set(enabledTowerSet);
          if (checkbox.checked) {
            nextSet.add(tower.id);
          } else {
            nextSet.delete(tower.id);
          }
          emitEnabledTowers(nextSet);
        });

        const countersWrap = el('div', { className: 'td-tower-counters' });
        for (const c of tower.counters) {
          countersWrap.append(
            el('span', {
              className: `td-counter-chip is-${c}`,
              text: c.replace('_', ' '),
            }),
          );
        }

        const towerCard = el(
          'label',
          {
            className: `td-tower-card ${isTowerEnabled ? 'is-enabled' : 'is-disabled'}`.trim(),
            attrs: { for: checkboxId, title: tower.description },
          },
          el(
            'div',
            { className: 'td-tower-card-top' },
            checkbox,
            el('span', { className: 'td-tower-name', text: tower.name }),
            tower.isCustom
              ? el('span', { className: 'role-tag', text: 'Custom' })
              : null,
            el('span', {
              className: 'td-tower-cost',
              text: `${tower.cost}M`,
            }),
          ),
          el(
            'div',
            { className: 'td-tower-card-meta' },
            el('span', {
              className: 'td-tower-footprint',
              text: `${tower.footprint[0]}×${tower.footprint[1]}`,
            }),
            countersWrap,
          ),
        );

        towerGrid.append(towerCard);
      }

      catGroup.append(towerGrid);
      categoriesWrap.append(catGroup);
    }
    rosterSection.append(categoriesWrap);

    panel.append(header, settingsGrid, domainsSection);
    if (warningBanner) {
      panel.append(warningBanner);
    }
    panel.append(rosterSection);

    // 5. Custom TD Packs (scoped strictly to modes: ['td'])
    if (!versus) {
      panel.append(this.units.renderCustomUnitsBar(
        custom,
        allCustomUnits,
        canEdit,
        locked,
        false,
        'Custom TD Packs',
      ));
    }

    this.root.append(panel);
    restoreFocus(this.root, focusSnap);

    this.units.renderCustomUnitsModal();
  }

  private buildTdSelectCard(
    key: string,
    label: string,
    desc: string,
    value: string,
    defaultValue: string,
    items: ReadonlyArray<{ key: string; label: string }>,
    disabled: boolean,
    onChange: (nextVal: string) => void,
  ): HTMLElement {
    const modified = value !== defaultValue;
    const card = el('article', {
      className: `modopt-card td-setting-card ${modified ? 'is-modified' : ''}`.trim(),
    });
    card.append(
      el(
        'div',
        { className: 'modopt-title-row' },
        el('label', {
          className: 'modopt-name',
          text: label,
          attrs: { for: `td-opt-${key}` },
        }),
        modified
          ? el('span', { className: 'modopt-badge', text: 'Modified' })
          : null,
      ),
    );

    const select = el('select', {
      className: 'input input-sm td-setting-select',
      attrs: {
        id: `td-opt-${key}`,
        ...(disabled ? { disabled: '' } : {}),
      },
    });
    for (const item of items) {
      const optEl = el('option', {
        text: item.label,
        attrs: { value: item.key },
      });
      if (item.key === value) optEl.selected = true;
      select.append(optEl);
    }
    select.value = value;
    select.addEventListener('change', () => {
      if (disabled) return;
      onChange(select.value);
    });
    card.append(select, el('p', { className: 'modopt-desc', text: desc }));
    return card;
  }

  private buildTdNumberCard(
    key: string,
    label: string,
    desc: string,
    rawValue: string,
    defaultValue: string,
    min: number,
    max: number,
    step: number,
    disabled: boolean,
  ): HTMLElement {
    const defNum = Number(defaultValue);
    const parsed = Number(rawValue);
    const numVal = Number.isFinite(parsed) ? parsed : defNum;
    const modified = Math.abs(numVal - defNum) > 1e-6;

    const card = el('article', {
      className: `modopt-card td-setting-card ${modified ? 'is-modified' : ''}`.trim(),
    });
    card.append(
      el(
        'div',
        { className: 'modopt-title-row' },
        el('label', {
          className: 'modopt-name',
          text: label,
          attrs: { for: `td-opt-${key}` },
        }),
        modified
          ? el('span', { className: 'modopt-badge', text: 'Modified' })
          : null,
      ),
    );

    const controlRow = el('div', { className: 'modopt-number-row' });
    const range = el('input', {
      className: 'modopt-range',
      attrs: {
        type: 'range',
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(numVal),
        'aria-label': `${label} slider`,
        ...(disabled ? { disabled: '' } : {}),
      },
    });
    range.value = String(numVal);

    const numInput = el('input', {
      className: 'input input-sm modopt-number-input',
      attrs: {
        id: `td-opt-${key}`,
        type: 'number',
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(numVal),
        ...(disabled ? { disabled: '' } : {}),
      },
    });
    numInput.value = String(numVal);

    const emitNum = (rawStr: string, delayMs: number) => {
      const n = Number(rawStr);
      if (!Number.isFinite(n)) return;
      const clamped = Math.max(min, Math.min(max, Math.round(n)));
      this.scheduleOptionUpdate(key, String(clamped), delayMs);
    };

    range.addEventListener('input', () => {
      if (disabled) return;
      numInput.value = range.value;
      emitNum(range.value, 180);
    });
    numInput.addEventListener('input', () => {
      if (disabled) return;
      range.value = numInput.value;
      emitNum(numInput.value, 250);
    });

    controlRow.append(range, numInput);
    card.append(controlRow, el('p', { className: 'modopt-desc', text: desc }));
    return card;
  }
}
