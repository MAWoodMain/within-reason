import { describe, expect, it } from 'vitest';
import {
  isLauncherVersionOutdated,
  MIN_RECOMMENDED_LAUNCHER_VERSION,
} from '../src/index.js';
import { HOST_SECRET, connectWs, startCustomTestApp } from './fixtures/customRoom.js';

describe('Custom lobby launcher integration', () => {
  it('evaluates isLauncherVersionOutdated against MIN_RECOMMENDED_LAUNCHER_VERSION', () => {
    expect(MIN_RECOMMENDED_LAUNCHER_VERSION).toBe('0.3.0');
    expect(isLauncherVersionOutdated(null)).toBe(true);
    expect(isLauncherVersionOutdated('')).toBe(true);
    expect(isLauncherVersionOutdated('not-a-version')).toBe(true);
    expect(isLauncherVersionOutdated('0.1.0')).toBe(true);
    expect(isLauncherVersionOutdated('0.2.0')).toBe(true);
    expect(isLauncherVersionOutdated('0.2.9')).toBe(true);
    expect(isLauncherVersionOutdated('0.3.0')).toBe(false);
    expect(isLauncherVersionOutdated('v0.3.0')).toBe(false);
    expect(isLauncherVersionOutdated('0.3.1')).toBe(false);
    expect(isLauncherVersionOutdated('1.0.0')).toBe(false);
  });

  it('emits launcher_handshake WS events on native launcher /launch requests and ignores web-preview', async () => {
    const { baseUrl, wsBaseUrl, roomManager } = await startCustomTestApp();

    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-host-secret': HOST_SECRET,
      },
      body: JSON.stringify({
        mode: 'custom',
        passcode: 'handshake-pass',
        hostName: 'HandshakeHost',
        mapName: 'Supreme Isthmus v2.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      roomId: string;
      hostToken: string;
    };

    // Join a second member to verify launcher_handshake is scoped to the launching memberId
    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.roomId}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        passcode: 'handshake-pass',
        displayName: 'OtherPlayer',
      }),
    });
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as { joinToken: string };

    const hostWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(created.hostToken)}`,
    );
    const otherWs = await connectWs(
      `${wsBaseUrl}/ws?room=${encodeURIComponent(created.roomId)}&token=${encodeURIComponent(joined.joinToken)}`,
    );
    await hostWs.waitForMessage((m) => m.type === 'room_state');
    await otherWs.waitForMessage((m) => m.type === 'room_state');

    roomManager.beginMatchAttempt(created.roomId, 8452, 'test-handshake');
    roomManager.updateMatchStatus(created.roomId, 'WAITING_FOR_CLIENTS');
    const launchUrl = `${baseUrl}/api/rooms/${created.roomId}/launch?token=${encodeURIComponent(created.hostToken)}`;

    // 1. Web UI Verify Launch preview must NOT emit launcher_handshake
    const previewRes = await fetch(launchUrl, {
      headers: {
        'x-within-reason-client': 'web-preview',
        'user-agent': 'Go-http-client/1.1',
      },
    });
    expect(previewRes.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(
      hostWs.messages.filter((m) => m.type === 'launcher_handshake'),
    ).toHaveLength(0);

    // 2. Native 0.3.0 launcher with X-Within-Reason-Launcher-Version emits outdated: false
    const modernHandshakePromise = hostWs.waitNextMessage(
      (m) => m.type === 'launcher_handshake',
    );
    const modernRes = await fetch(launchUrl, {
      headers: {
        'x-within-reason-launcher-version': '0.3.0',
        'user-agent': 'within-reason-launcher/0.3.0',
      },
    });
    expect(modernRes.status).toBe(200);
    const modernMsg = await modernHandshakePromise;
    expect(modernMsg).toEqual({
      type: 'launcher_handshake',
      launcherVersion: '0.3.0',
      minRecommendedVersion: '0.3.0',
      outdated: false,
    });

    // 2b. Legacy bar-resume-launcher 0.2.0 still emits launcher_handshake with outdated: true
    const legacyBarHandshakePromise = hostWs.waitNextMessage(
      (m) => m.type === 'launcher_handshake',
    );
    const legacyBarRes = await fetch(launchUrl, {
      headers: {
        'x-bar-resume-launcher-version': '0.2.0',
        'user-agent': 'bar-resume-launcher/0.2.0',
      },
    });
    expect(legacyBarRes.status).toBe(200);
    const legacyBarMsg = await legacyBarHandshakePromise;
    expect(legacyBarMsg).toEqual({
      type: 'launcher_handshake',
      launcherVersion: '0.2.0',
      minRecommendedVersion: '0.3.0',
      outdated: true,
    });

    // 3. Legacy 0.1.0 Go launcher (Go-http-client/1.1, no version header) emits launcherVersion: null, outdated: true
    const legacyHandshakePromise = hostWs.waitNextMessage(
      (m) => m.type === 'launcher_handshake',
    );
    const legacyRes = await fetch(launchUrl, {
      headers: {
        'user-agent': 'Go-http-client/1.1',
      },
    });
    expect(legacyRes.status).toBe(200);
    const legacyMsg = await legacyHandshakePromise;
    expect(legacyMsg).toEqual({
      type: 'launcher_handshake',
      launcherVersion: null,
      minRecommendedVersion: '0.3.0',
      outdated: true,
    });

    // Confirm no launcher_handshake leaked to the other member
    expect(
      otherWs.messages.filter((m) => m.type === 'launcher_handshake'),
    ).toHaveLength(0);

    hostWs.ws.close();
    otherWs.ws.close();
  });
});
