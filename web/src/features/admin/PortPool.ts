import { portPoolError, usablePorts, type ForwardedPort, type InfrastructureStatus, type PortCheck } from '@within-reason/shared';
import { checkPort } from '../../api.js';
import { el } from '../../dom.js';

const labels: Record<PortCheck, string> = {
  verified: '✓ Verified', local: 'Local bind only', timeout: 'No reply',
  offline: 'Tester unavailable', unavailable: 'Cannot bind', busy: 'Busy',
};
const button = (text: string, tone: 'secondary' | 'danger' = 'secondary') =>
  el('button', { text, className: `btn btn-${tone} btn-sm`, attrs: { type: 'button' } });
const input = () => el('input', { className: 'input', attrs: { type: 'number', min: '1', max: '65535', required: '' } });

function createRow(pair?: ForwardedPort) {
  const external = input(), internal = input();
  external.value = String(pair?.publicPort ?? '');
  internal.value = String(pair?.containerPort ?? '');
  const status = el('span', { text: 'Untested', attrs: { role: 'status' } });
  const test = button('Retest'), remove = button('Remove', 'danger');
  const syncAria = () => {
    const ext = external.value || '?';
    const int = internal.value || '?';
    test.setAttribute('aria-label', `Retest port ${ext} to ${int}`);
    remove.setAttribute('aria-label', `Remove port ${ext} to ${int}`);
  };
  syncAria();
  const root = el('div', { className: 'port-pair' },
    el('label', {}, 'Public UDP', external), el('label', {}, 'Container UDP', internal),
    status, el('div', { className: 'ra-actions' }, test, remove));
  const value = () => ({ publicPort: Number(external.value), containerPort: Number(internal.value) });
  return { root, external, internal, status, test, remove, value, syncAria, generation: 0, locked: false };
}
type Row = ReturnType<typeof createRow>;

export class PortPool {
  private rows: Row[] = [];
  private readonly list = el('div', { className: 'ra-stack' });
  private readonly add = button('+ Add port');
  private readonly rangeButton = button('+ Add range');
  private readonly rangeBox = el('div', { className: 'ra-stack' });
  private readonly all = button('Test idle ports');
  private readonly summary = el('p', { className: 'field-hint' });
  readonly root = el('fieldset', { className: 'ra-stack port-pool' },
    el('div', { className: 'ra-heading' }, el('h3', { text: 'Forwarded UDP ports' }), el('div', { className: 'ra-actions' }, this.rangeButton, this.add)),
    el('p', { className: 'field-hint', text: 'Enter existing router forwards. Idle ports are checked after edits. A local bind alone cannot confirm external delivery.' }),
    this.rangeBox, el('div', { className: 'ra-actions' }, this.all, this.summary), this.list);
  private range?: InfrastructureStatus['capacity'];
  private queue = Promise.resolve();
  private reserved: number[] = [];
  private saved: ForwardedPort[] = [];
  constructor(private signal: AbortSignal, private change: () => void) {
    this.rangeBox.hidden = true;
    this.rangeButton.addEventListener('click', () => this.showRange());
    this.add.addEventListener('click', () => {
      const row = this.append();
      this.changed();
      row.external.focus();
    });
    this.all.addEventListener('click', () => this.rows.forEach(row => this.schedule(row)));
  }

  private showRange() {
    const start = input(), end = input(), target = input();
    for (const field of [start, end, target]) field.required = false;
    target.placeholder = 'Same as public';
    const insert = button('Add to list'), cancel = button('Cancel');
    const note = el('p', { className: 'field-hint', attrs: { role: 'status' } });
    const close = () => {
      this.rangeBox.replaceChildren();
      this.rangeBox.hidden = true;
    };
    cancel.addEventListener('click', close);
    insert.addEventListener('click', () => {
      const first = Number(start.value), last = Number(end.value), base = Number(target.value || start.value);
      if (![first, last, base].every(n => Number.isInteger(n) && n >= 1 && n <= 65535) ||
          last < first || base + last - first > 65535) {
        note.textContent = 'Enter an ascending range within 1–65535.';
        return;
      }
      const pairs = this.pairs;
      const existing = new Map(pairs.map(p => [p.containerPort, p.publicPort]));
      const added = Array.from({ length: last - first + 1 }, (_, i) =>
        ({ publicPort: first + i, containerPort: base + i })).filter(p => existing.get(p.containerPort) !== p.publicPort);
      const error = portPoolError([...pairs, ...added]);
      if (error) { note.textContent = error; return; }
      close();
      if (added.length) {
        added.forEach(p => this.schedule(this.append(p)));
        this.changed();
      }
    });
    this.rangeBox.replaceChildren(el('div', { className: 'ops-grid' },
      el('label', {}, 'First public port', start), el('label', {}, 'Last public port', end),
      el('label', {}, 'First container port', target)),
      el('div', { className: 'ra-actions' }, insert, cancel, note));
    this.rangeBox.hidden = false;
    start.focus();
  }

  get maximum() { return usablePorts(this.pairs, this.range).length; }
  get pairs() { return this.rows.map(row => row.value()); }
  get error() { return portPoolError(this.pairs, this.range); }

  fill(data: InfrastructureStatus, pairs?: ForwardedPort[]) {
    this.range = data.settings.scaling ? data.capacity : undefined;
    const ports = pairs ?? Array.from({ length: data.defaults.maxGameServers }, (_, i) => ({
      publicPort: data.capacity.basePort + i, containerPort: data.capacity.basePort + i,
    }));
    if (JSON.stringify(ports) !== JSON.stringify(this.pairs)) {
      this.list.replaceChildren();
      this.rows = [];
      ports.forEach(p => this.append(p));
    }
    this.saved = ports;
    this.lock(data.reservedPorts ?? []);
  }

  lock(ports: number[]) {
    this.reserved = ports;
    for (const row of this.rows) {
      const pair = row.value();
      const locked = ports.includes(pair.containerPort) && this.saved.some(p =>
        p.containerPort === pair.containerPort && p.publicPort === pair.publicPort);
      if (locked === row.locked) continue;
      row.generation++;
      row.locked = row.external.disabled = row.internal.disabled = row.test.disabled = row.remove.disabled = locked;
      row.status.className = '';
      row.status.textContent = locked ? 'In use' : 'Untested';
    }
    this.describe();
  }

  private describe() {
    this.summary.textContent = this.error ?? (this.rows.length + ' mappings · Maximum ' + this.maximum +
      ' concurrent games · ' + this.reserved.length + ' in use' +
      (this.rows.length > this.maximum ? ' · ' + (this.rows.length - this.maximum) + ' without workers' : ''));
    this.all.disabled = !!this.error;
  }

  private changed() {
    this.describe();
    this.change();
  }

  private append(pair?: ForwardedPort) {
    const row = createRow(pair);
    this.rows.push(row);
    this.list.append(row.root);
    row.remove.addEventListener('click', () => {
      this.rows.splice(this.rows.indexOf(row), 1);
      row.root.remove();
      this.changed();
    });
    row.test.addEventListener('click', () => this.schedule(row));
    for (const field of [row.external, row.internal]) field.addEventListener('input', () => {
      row.syncAria();
      this.changed();
      this.schedule(row, 700);
    });
    return row;
  }

  private schedule(row: Row, delay = 0) {
    if (row.locked) return;
    const generation = ++row.generation;
    const valid = () => !this.signal.aborted && generation === row.generation && this.rows.includes(row);
    const pair = row.value();
    row.status.className = '';
    row.status.textContent = 'Untested';
    if (portPoolError([pair])) return;
    row.status.textContent = 'Pending…';
    setTimeout(() => {
      this.queue = this.queue.then(async () => {
        if (!valid()) return;
        row.status.textContent = 'Checking…';
        try {
          const { result } = await checkPort(pair, this.signal);
          if (valid()) {
            row.status.className = result === 'verified' ? 'verified' : 'warning';
            row.status.textContent = labels[result];
          }
        } catch {
          if (valid()) row.status.textContent = 'Check failed';
        }
        await new Promise(resolve => setTimeout(resolve, 150));
      });
    }, delay);
  }
}
