import { afterEach, expect, it, vi } from 'vitest';
import { AutomationPanel } from '../src/features/admin/Automation.js';
import { type FakeNode, createFakeDom, collectText, flushMicrotasks, findNodes } from './fixtures/admin.js';

afterEach(() => vi.unstubAllGlobals());

it('shows requester text and the exact build in the queue and confirmation modal without changing the approval payload', async () => {
  const { body } = createFakeDom();
  const note = 'Fix <reconnect> failures. Running matches continue.';
  const sha = 'd'.repeat(40);
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_, init) => {
    if (init?.body) sent.push(JSON.parse(String(init.body)));
    return Response.json({
      revision: 9,
      principal: 'reviewer',
      proposals: [
        { id: 8, actor: 'agent', owner: 'operator', state: 'pending', action: 'deploy', revision: 24, sha, note, expires: Date.now() + 12000 },
        { id: 1, state: 'expired', action: 'backup', actor: 'older client' },
      ],
    });
  }));
  const panel = new AutomationPanel('approvals');
  try {
    await flushMicrotasks();
    expect(collectText(panel.root as unknown as FakeNode)).toContain(note);
    expect(collectText(panel.root as unknown as FakeNode)).toContain('No note provided.');
    const click = (text: string) => findNodes(panel.root, n => n.textContent === text)[0]!.click();
    click('Approve');
    await flushMicrotasks();
    const dialog = body.querySelector('.admin-confirm-dialog');
    expect(dialog).not.toBeNull();
    const dialogText = collectText(dialog!);
    expect(dialogText).toContain(note);
    expect(dialogText).toContain(sha);
    dialog!.querySelector('.admin-confirm-accept')!.click();
    await flushMicrotasks();
    expect(sent[0]).toEqual({ action: 'approve', id: 8, revision: 9 });
    findNodes(panel.root, n => n.tagName === 'TEXTAREA')[0]!.value = 'Before maintenance';
    click('Request verified backup');
    await flushMicrotasks();
    expect(sent[1]).toEqual({ action: 'request', operation: 'backup', revision: 9, note: 'Before maintenance' });
  } finally {
    panel.destroy();
  }
});
