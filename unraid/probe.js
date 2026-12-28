// Piped into Node inside the target. The admin credential never leaves it.
(async () => {
  const [, , operation, idle] = process.argv;
  const token = process.env.WITHIN_REASON_ADMIN_TOKEN?.trim();
  if (!token) throw Error();
  const request = async (path, method = 'GET', onlyIfEmpty = false) => {
    const res = await fetch('http://127.0.0.1:' + (process.env.PORT || 8453) + '/api/' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(3500),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: method === 'POST' ? JSON.stringify({ idleSeconds: Number(idle), onlyIfEmpty }) : undefined,
    });
    if (res.status === 409 && method === 'POST') process.exit(2);
    if (!res.ok) throw Error();
    return res.json();
  };
  if (operation === 'release') {
    if ((await request('admin/maintenance', 'DELETE')).locked !== false) throw Error();
    return;
  }
  const { rooms, capacity } = await request('admin/rooms');
  if (!Array.isArray(rooms) || !Number.isInteger(capacity.inUse)) throw Error();
  const members = rooms.reduce((n, r) => n + r.connectedCount, 0);
  if (!Number.isInteger(members)) throw Error();
  const busy = capacity.inUse !== 0 || rooms.some(r =>
    r.connectedCount !== 0 || r.processCount !== 0 || r.assignedPort !== null ||
    !Number.isFinite(Date.parse(r.idleSince)));
  if (operation === 'status') {
    console.log(rooms.length, members, capacity.inUse, Number(busy));
  } else if (operation === 'bootstrap') {
    if (rooms.length || busy) process.exit(2);
  } else if (operation === 'lock') {
    if (busy || (await request('admin/maintenance', 'POST', rooms.length === 0)).locked !== true) process.exit(2);
  } else if (operation === 'verify') {
    if (busy || (await request('health')).ok !== true ||
        (await request('admin/maintenance')).locked !== true) throw Error();
  } else throw Error();
})().catch(() => process.exit(1));
