export interface ForwardedPort { publicPort: number; containerPort: number }

type Range = { basePort: number; maxPort: number };

export function usablePorts(ports: ForwardedPort[], range?: Range) {
  return range ? ports.filter(p => p.containerPort >= range.basePort && p.containerPort <= range.maxPort) : ports;
}

export function portPoolError(ports: ForwardedPort[], range?: Range) {
  if (!Array.isArray(ports) || !ports.length) return 'Enter at least one forwarded UDP port.';
  const external = new Set<number>();
  const internal = new Set<number>();
  for (const pair of ports) {
    if (!pair || Object.keys(pair).length !== 2 ||
        ![pair.publicPort, pair.containerPort].every(n => Number.isInteger(n) && n >= 1 && n <= 65535))
      return 'Use whole port numbers from 1 to 65535.';
    if (external.has(pair.publicPort) || internal.has(pair.containerPort))
      return 'Each public port and each container port can appear only once.';
    external.add(pair.publicPort);
    internal.add(pair.containerPort);
  }
  if (range && !usablePorts(ports, range).length)
    return 'Include at least one worker port in ' + range.basePort + '–' + range.maxPort + '.';
}

export type PortCheck = 'verified' | 'local' | 'busy' | 'unavailable' | 'timeout' | 'offline';
