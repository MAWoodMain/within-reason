// One signed-off registry image, independently pinned deployments. A change
// outside a service-exclusive path deliberately rolls the whole application.
export function plan(from, to) {
  if (!from.parts || !to.parts) throw Error('Service fingerprints required');
  const full = from.parts.core !== to.parts.core;
  return { full, services: ['replay','frontend'].filter(k => full || from.parts[k] !== to.parts[k]) };
}

export async function deployServices(job, host, commit) {
  if (!job.services?.length) return;
  host.ensure(job.to);
  host.ensure(job.from);
  while (job.services.length) {
    if (host.guard?.policy().stopped && !job.restore) return;
    const service = job.services[0];
    job.changing = service;
    commit('Updating ' + service + ' · ' + job.to.sha.slice(0, 10));
    if (!host.healthy(service, job.to)) host.replace(service, job.to);
    await host.waitService(service, job.to);
    job.services.shift();
    delete job.changing;
    commit('Verified ' + service);
  }
}
