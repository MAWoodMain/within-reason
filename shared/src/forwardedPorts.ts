export interface ForwardedPort { publicPort: number; containerPort: number }

export function portPoolError(ports: ForwardedPort[], range?: { basePort: number; maxPort: number }) {
  if (!Array.isArray(ports) || !ports.length) return 'Enter at least one forwarded UDP port.';
  const external = new Set<number>();
  const internal = new Set<number>();
  for (const pair of ports) {
    if (!pair || Object.keys(pair).length !== 2 ||
        ![pair.publicPort, pair.containerPort].every(n => Number.isInteger(n) && n >= 1 && n <= 65535))
      return 'Use whole port numbers from 1 to 65535.';
    if (range && (pair.containerPort < range.basePort || pair.containerPort > range.maxPort))
      return 'Worker container ports must be in ' + range.basePort + '–' + range.maxPort + '.';
    if (external.has(pair.publicPort) || internal.has(pair.containerPort))
      return 'Each public port and each container port can appear only once.';
    external.add(pair.publicPort);
    internal.add(pair.containerPort);
  }
}
