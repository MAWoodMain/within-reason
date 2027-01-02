export const pages = [
  ['matches', 'Live lobbies & archive', 'Activity', 'Live lobbies, archived recordings and player feedback'],
  ['director', 'Live director', 'Activity', 'Watch and tune opted-in Tower Defense games'],
  ['replays', 'Replay analysis', 'Activity', 'Collection schedule, coverage and analysis queue'],
  ['players', 'Players', 'Insights', 'Participation, playtime and individual histories'],
  ['campaigns', 'Campaign balance', 'Insights', 'Mission completion and stage difficulty'],
  ['td', 'TD Leaderboard', 'Insights', 'Compare runs across game settings'],
  ['infrastructure', 'Game servers', 'Infrastructure', 'Capacity, worker scaling and lobby timers'],
  ['ports', 'Port management', 'Infrastructure', 'Map public UDP ports to game servers and test forwarding'],
  ['recovery', 'Database backups', 'Infrastructure', 'Database backups, coverage, retention and isolated restores'],
  ['map-cache', 'Map cache', 'Infrastructure', 'Shared archives for game servers and replay analysis'],
  ['releases', 'Deployments', 'Operations', 'Service health, releases and rollback'],
  ['monitoring', 'Lobby metrics & alerts', 'Operations', 'Resource history, alerts and thresholds'],
  ['diagnostics', 'Health probes', 'Operations', 'Independent probes, container health and thresholds'],
  ['logs', 'Service logs', 'Operations', 'Search sanitised service events'],
  ['incidents', 'Incidents', 'Operations', 'Investigate failures and recovery timelines'],
  ['backups', 'Settings snapshots', 'Operations', 'Restore settings snapshots and manage service recovery'],
  ['feedback', 'Development issues', 'Development', 'Review recurring problems and prepare GitHub issues'],
  ['regressions', 'Release comparison', 'Development', 'Compare stable windows and adjust detection thresholds'],
  ['notifications', 'Inbox', 'Notifications', 'Incident escalation, recovery and delivery status'],
  ['subscriptions', 'Alert settings', 'Notifications', 'Your email subscription and shared alert rules'],
  ['reports', 'Health reports', 'Notifications', 'Daily and weekly operations summaries'],
  ['automation', 'Automation', 'Automation', 'Controller status, emergency stop and diagnostics'],
  ['rules', 'Recovery rules', 'Automation', 'Automatic repairs and safety limits'],
  ['history', 'Action history', 'Automation', 'Recovery attempts, approvals and outcomes'],
  ['approvals', 'Approvals', 'Automation', 'Review time-limited maintenance requests'],
  ['integrations', 'Integrations', 'Automation', 'MCP adapter and linked account permissions'],
  ['agents', 'Agents', 'Access', 'Browser approvals and linked installations'],
  ['permissions', 'Agent permissions', 'Access', 'Restrict what each installation can do'],
  ['audit', 'Audit history', 'Access', 'Agent commands, access changes and results'],
  ['accounts', 'Accounts', 'Access', 'Player access and permissions'],
  ['privacy', 'Privacy & data', 'Access', 'Policies, consent and deletion requests'],
] as const;

export function adminPath(tab: string, item = '', query = '') {
  return (
    '/admin/' +
    (tab === 'ports'
      ? 'infrastructure/ports'
      : tab === 'recovery'
        ? 'infrastructure/backups'
        : tab === 'map-cache'
          ? 'infrastructure/map-cache'
          : tab === 'subscriptions'
            ? 'notifications/settings'
            : ['rules', 'history'].includes(tab)
              ? 'automation/' + tab
              : tab === 'permissions'
                ? 'agents/permissions'
                : tab) +
    (item ? '/' + encodeURIComponent(item) : '') +
    (query ? '?' + query : '')
  );
}

export function adminLocation(
  location?: Pick<Location, 'pathname' | 'hash' | 'search'>,
) {
  const path = location?.hash?.startsWith('#admin')
    ? location.hash.slice(1)
    : location?.pathname;
  const [, slug, value] = (path ?? '').replace(/^\//, '').split('/');
  const tab =
    slug === 'infrastructure' && value === 'ports'
      ? 'ports'
      : slug === 'infrastructure' && value === 'backups'
        ? 'recovery'
        : slug === 'infrastructure' && value === 'map-cache'
          ? 'map-cache'
          : slug === 'notifications' && value === 'settings'
            ? 'subscriptions'
            : slug === 'automation' && (value === 'rules' || value === 'history')
              ? value
              : slug === 'agents' && value === 'permissions'
                ? 'permissions'
                : pages.find(([id]) => id === slug)?.[0] ?? 'matches';
  let item = '';
  if (
    value &&
    (slug === 'matches' ||
      slug === 'players' ||
      ((slug === 'incidents' || slug === 'feedback') && /^\d+$/.test(value)))
  ) {
    try {
      item = decodeURIComponent(value);
    } catch {
      /* Invalid path. Use the list. */
    }
  }
  return { tab, item, query: new URLSearchParams(location?.search) };
}
