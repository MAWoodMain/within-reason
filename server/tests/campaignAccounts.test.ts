import type { Request, Response } from 'express';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LAST_TOLL_CAMPAIGN as story, type CampaignDefinition } from '@within-reason/shared';
import { Accounts } from '../src/security/accounts.js';

let dir: string;
let accounts: Accounts;
let now: number;
let code: string;

function open() {
  return new Accounts({
    file: path.join(dir, 'accounts.sqlite'),
    send: async message => { code = message.text.match(/^\d{6}$/m)![0]; },
  }, () => now);
}

beforeEach(() => {
  now = Date.now();
  const root = path.resolve('.test-sandbox');
  mkdirSync(root, { recursive: true });
  dir = mkdtempSync(path.join(root, 'campaign-accounts-'));
  accounts = open();
});

afterEach(() => {
  accounts.close();
  rmSync(dir, { recursive: true, force: true });
});

async function signup(email: string) {
  const challenge = await accounts.requestCode(email, 'test');
  const req = { headers: {}, secure: true, body: { challenge, code } } as Request;
  const res = {} as Response;
  res.cookie = (key, value) => { req.headers.cookie = `${key}=${value}`; return res; };
  res.clearCookie = () => { delete req.headers.cookie; return res; };
  const verified = accounts.verify(req, res);
  if (!('registration' in verified)) throw new Error('Expected a new account');
  req.body = { registration: verified.registration, name: 'Echo' };
  const { account } = accounts.register(req, res);
  return { id: account.id, req, res };
}

it('persists only contiguous wins for each co-op partner, including after a restart', async () => {
  const a = await signup('first@example.org');
  const b = await signup('second@example.org');
  const crew = [a.id, b.id];
  const progress = () => crew.map(id => accounts.campaignCompleted(id, story));
  for (const mission of ['0', '01', '1.0', '2', '10', '']) accounts.completeCampaignMission(crew, story, mission);
  accounts.completeCampaignMission([], story, '1');
  expect(progress()).toEqual([0, 0]);
  accounts.completeCampaignMission([a.id, a.id], story, '1');
  accounts.completeCampaignMission(crew, story, '2');
  expect(progress()).toEqual([2, 0]);
  accounts.close();
  accounts = open();
  expect(progress()).toEqual([2, 0]);
  accounts.completeCampaignMission(crew, story, '1');
  expect(progress()).toEqual([2, 1]);
  for (const mission of story.missions) {
    accounts.completeCampaignMission(crew, story, mission);
    accounts.completeCampaignMission(crew, story, mission);
  }
  accounts.completeCampaignMission(crew, story, '10');
  expect(progress()).toEqual([9, 9]);
});

it('separates stories sharing a mode and advances by the declared order of mission IDs', async () => {
  const { id } = await signup('reader@example.org');
  const sequel: CampaignDefinition = {
    ...story, id: 'second-story', missions: ['departure', '1', 'arrive-home'],
  };
  accounts.completeCampaignMission([id], story, '1');
  accounts.completeCampaignMission([id], sequel, '1');
  expect(accounts.campaignCompleted(id, sequel)).toBe(0);
  accounts.completeCampaignMission([id], sequel, 'departure');
  accounts.completeCampaignMission([id], sequel, 'arrive-home');
  expect(accounts.campaignCompleted(id, sequel)).toBe(1);
  accounts.completeCampaignMission([id], sequel, '1');
  accounts.completeCampaignMission([id], sequel, 'arrive-home');
  accounts.close();
  accounts = open();
  expect(accounts.campaignCompleted(id, sequel)).toBe(3);
  expect(accounts.campaignCompleted(id, story)).toBe(1);
});

it('deletes progress with the account and tolerates stale participants in a delayed result', async () => {
  const a = await signup('first@example.org');
  const b = await signup('second@example.org');
  const crew = [a.id, b.id];
  accounts.completeCampaignMission(crew, story, '1');
  now += 61_000;
  a.req.body = { accountId: a.id };
  const challenge = await accounts.requestDeletion(a.req, 'test');
  a.req.body = { challenge, code };
  accounts.deleteAccount(a.req, a.res, () => [], () => {});
  expect(accounts.campaignCompleted(a.id, story)).toBe(0);
  now += 61_000;
  const replacement = await signup('first@example.org');
  accounts.completeCampaignMission(crew, story, '2');
  accounts.completeCampaignMission(crew, story, '1');
  expect(accounts.campaignCompleted(a.id, story)).toBe(0);
  expect(accounts.campaignCompleted(b.id, story)).toBe(2);
  expect(accounts.campaignCompleted(replacement.id, story)).toBe(0);
});
