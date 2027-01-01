import crypto from 'node:crypto';

import type { ForwardedPort, ServerCapacityInfo } from '@within-reason/shared';

export const DEFAULT_BASE_PORT = 8452;
export const DEFAULT_MAX_GAME_SERVERS = 1;
export const DEFAULT_LOBBY_IDLE_TIMEOUT_MINUTES = 15;
export const DEFAULT_HOST_DISCONNECT_GRACE_SECONDS = 60;
const MAX_UDP_PORT = 65535;

export interface MultiLobbyPoolConfig {
  basePort: number;
  maxGameServers: number;
  lobbyIdleTimeoutMinutes: number;
  hostDisconnectGraceSeconds: number;
}

function parsePositiveIntConfig(
  fieldName: string,
  envVarName: string,
  overrideValue: number | undefined,
  envValue: string | undefined,
  defaultValue: number,
): number {
  if (overrideValue !== undefined) {
    if (
      typeof overrideValue !== 'number' ||
      !Number.isSafeInteger(overrideValue) ||
      overrideValue <= 0
    ) {
      throw new Error(
        `Invalid ${fieldName} (${envVarName}): expected a positive integer, got ${String(overrideValue)}`,
      );
    }
    return overrideValue;
  }

  if (envValue === undefined || envValue.trim() === '') {
    return defaultValue;
  }

  const trimmed = envValue.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(
      `Invalid ${envVarName} (${fieldName}): expected a positive integer, got "${envValue}"`,
    );
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(
      `Invalid ${envVarName} (${fieldName}): expected a positive integer, got "${envValue}"`,
    );
  }

  return parsed;
}

function validatePortPoolRange(basePort: number, maxGameServers: number): number {
  if (!Number.isSafeInteger(basePort) || basePort < 1 || basePort > MAX_UDP_PORT) {
    throw new Error(
      `Invalid basePort (BAR_HOST_PORT): expected an integer between 1 and ${MAX_UDP_PORT}, got ${String(basePort)}`,
    );
  }
  if (!Number.isSafeInteger(maxGameServers) || maxGameServers < 1) {
    throw new Error(
      `Invalid maxGameServers (WITHIN_REASON_MAX_GAME_SERVERS): expected a positive integer, got ${String(maxGameServers)}`,
    );
  }
  const maxPort = basePort + maxGameServers - 1;
  if (maxPort > MAX_UDP_PORT) {
    throw new Error(
      `Invalid game server port range: basePort=${basePort} with maxGameServers=${maxGameServers} exceeds maximum UDP port ${MAX_UDP_PORT} (computed maxPort=${maxPort})`,
    );
  }
  return maxPort;
}

export function parseMultiLobbyConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides?: Partial<MultiLobbyPoolConfig>,
): MultiLobbyPoolConfig {
  const basePort = parsePositiveIntConfig(
    'basePort',
    'BAR_HOST_PORT',
    overrides?.basePort,
    env.BAR_HOST_PORT,
    DEFAULT_BASE_PORT,
  );
  const maxGameServers = parsePositiveIntConfig(
    'maxGameServers',
    'WITHIN_REASON_MAX_GAME_SERVERS',
    overrides?.maxGameServers,
    env.WITHIN_REASON_MAX_GAME_SERVERS,
    DEFAULT_MAX_GAME_SERVERS,
  );
  const lobbyIdleTimeoutMinutes = parsePositiveIntConfig(
    'lobbyIdleTimeoutMinutes',
    'WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES',
    overrides?.lobbyIdleTimeoutMinutes,
    env.WITHIN_REASON_LOBBY_IDLE_TIMEOUT_MINUTES,
    DEFAULT_LOBBY_IDLE_TIMEOUT_MINUTES,
  );
  const hostDisconnectGraceSeconds = parsePositiveIntConfig(
    'hostDisconnectGraceSeconds',
    'WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS',
    overrides?.hostDisconnectGraceSeconds,
    env.WITHIN_REASON_HOST_DISCONNECT_GRACE_SECONDS,
    DEFAULT_HOST_DISCONNECT_GRACE_SECONDS,
  );

  validatePortPoolRange(basePort, maxGameServers);

  return {
    basePort,
    maxGameServers,
    lobbyIdleTimeoutMinutes,
    hostDisconnectGraceSeconds,
  };
}

export interface PortReservation {
  roomId: string;
  port: number;
  attemptId: string;
  reservedAt: number;
  release: () => boolean;
}

interface InternalReservation {
  roomId: string;
  port: number;
  attemptId: string;
  reservedAt: number;
  release: () => boolean;
}

export class ServerPool {
  private readonly basePort: number;
  private admissionLimit: number;
  private readonly maxPort: number;
  // Even a short-lived reservation between two worker polls invalidates its lease.
  private starts = 0;
  get reservationGeneration() { return this.starts; }

  private readonly byAttemptId = new Map<string, InternalReservation>();
  private readonly byRoomId = new Map<string, InternalReservation>();
  private readonly byPort = new Map<number, InternalReservation>();

  constructor(basePort: number, maxGameServers: number) {
    this.maxPort = validatePortPoolRange(basePort, maxGameServers);
    this.basePort = basePort;
    this.admissionLimit = maxGameServers;
  }

  private mappings?: Map<number, number>;
  private checking = new Set<number>();

  publicPort(port: number) { return this.mappings?.get(port) ?? port; }

  includes(port: number) {
    return this.mappings ? this.mappings.has(port) : port >= this.basePort && port <= this.maxPort;
  }

  canApply(ports?: ForwardedPort[]) {
    return [...this.byPort.keys()].every(port => ports
      ? ports.some(p => p.containerPort === port && p.publicPort === this.publicPort(port))
      : port >= this.basePort && port <= this.maxPort && this.publicPort(port) === port);
  }

  async checkPort<T>(port: number, check: () => Promise<T>) {
    if (this.byPort.has(port) || this.checking.has(port)) return 'busy';
    this.checking.add(port);
    try { return await check(); }
    finally { this.checking.delete(port); }
  }

  setAdmissionLimit(limit: number, ports?: ForwardedPort[]): void {
    if (!Number.isInteger(limit) || limit < (ports?.length === 0 ? 0 : 1) || limit > (ports?.length ?? this.maxPort - this.basePort + 1)) {
      throw new RangeError('Admission limit outside configured UDP range');
    }
    this.mappings = ports && new Map(ports.map(p => [p.containerPort, p.publicPort]));
    this.admissionLimit = limit;
  }

  private online?: () => Set<number>;

  useWorkers(online: () => Set<number>) { this.online = online; }

  restore(roomId: string, port: number, attemptId: string, reservedAt: number) {
    if (!Number.isInteger(port) || !this.includes(port) ||
        this.byPort.has(port) || this.byRoomId.has(roomId) || this.byAttemptId.has(attemptId)) {
      throw new Error('Cannot reconcile active match with configured port pool');
    }
    return this.claim(roomId, port, attemptId, reservedAt);
  }

  private *ports() {
    if (this.mappings) yield* this.mappings.keys();
    else for (let port = this.basePort; port <= this.maxPort; port++) yield port;
  }

  /**
   * Synchronously and atomically reserves the first available configured UDP port for `roomId`.
   * Returns `null` when all slots are in use.
   * Throws `Error('ROOM_ALREADY_RESERVED')` if `roomId` already holds an active reservation.
   */
  reserve(roomId: string): PortReservation | null {
    if (!roomId || typeof roomId !== 'string') {
      throw new Error('roomId must be a non-empty string');
    }
    if (this.byRoomId.has(roomId)) {
      throw new Error('ROOM_ALREADY_RESERVED');
    }

    // Count all outstanding attempts, including leases on higher ports.
    if (this.byPort.size >= this.admissionLimit) return null;
    const online = this.online?.();
    let chosenPort: number | null = null;
    for (const port of this.ports()) {
      if (this.checking.has(port)) continue;
      if ((!online || online.has(port)) && !this.byPort.has(port)) {
        chosenPort = port;
        break;
      }
    }
    if (chosenPort === null) {
      return null;
    }

    return this.claim(roomId, chosenPort, crypto.randomUUID(), Date.now());
  }

  private claim(roomId: string, chosenPort: number, attemptId: string, reservedAt: number) {
    const release = (): boolean => this.release(attemptId);
    const record: InternalReservation = {
      roomId,
      port: chosenPort,
      attemptId,
      reservedAt,
      release,
    };

    this.starts++;
    this.byAttemptId.set(attemptId, record);
    this.byRoomId.set(roomId, record);
    this.byPort.set(chosenPort, record);

    return {
      roomId: record.roomId,
      port: record.port,
      attemptId: record.attemptId,
      reservedAt: record.reservedAt,
      release: record.release,
    };
  }

  /**
   * Idempotently releases the reservation bound to `attemptId`.
   * Returns `true` only on the first release for that exact `attemptId`;
   * unknown or stale `attemptId`s return `false` and never affect newer attempts.
   */
  release(attemptId: string): boolean {
    const existing = this.byAttemptId.get(attemptId);
    if (!existing) {
      return false;
    }
    this.byAttemptId.delete(attemptId);
    if (this.byRoomId.get(existing.roomId)?.attemptId === attemptId) {
      this.byRoomId.delete(existing.roomId);
    }
    if (this.byPort.get(existing.port)?.attemptId === attemptId) {
      this.byPort.delete(existing.port);
    }
    return true;
  }

  getReservation(roomId: string): PortReservation | null {
    const record = this.byRoomId.get(roomId);
    if (!record) {
      return null;
    }
    return {
      roomId: record.roomId,
      port: record.port,
      attemptId: record.attemptId,
      reservedAt: record.reservedAt,
      release: record.release,
    };
  }

  getCapacity(): ServerCapacityInfo {
    const inUse = this.byPort.size;
    const online = this.online?.();
    const free = online ? [...online].filter(port => this.includes(port) && !this.checking.has(port) && !this.byPort.has(port)).length
      : (this.mappings?.size ?? this.maxPort - this.basePort + 1) - inUse - [...this.checking].filter(p => this.includes(p)).length;
    const available = Math.max(0, Math.min(free, this.admissionLimit - inUse));
    return {
      total: inUse + available,
      inUse,
      available,
      basePort: this.basePort,
      maxPort: this.maxPort,
    };
  }

  listReservations(): Array<{
    roomId: string;
    port: number;
    attemptId: string;
    reservedAt: number;
  }> {
    return [...this.byPort.values()]
      .sort((a, b) => a.port - b.port)
      .map((r) => ({
        roomId: r.roomId,
        port: r.port,
        attemptId: r.attemptId,
        reservedAt: r.reservedAt,
      }));
  }
}
