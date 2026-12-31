// Executed inside the lobby. Never return environment variables or player data.
let input = '';
for await (const chunk of process.stdin) input += chunk;
const { operation, report } = JSON.parse(input);
async function request(path, method = 'GET', body) {
  const response = await fetch('http://127.0.0.1:' + process.env.PORT + '/api/' + path, {
    method, signal: AbortSignal.timeout(4000), body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + process.env.WITHIN_REASON_ADMIN_TOKEN, 'Content-Type': 'application/json' },
  });
  if (response.status === 409 && operation === 'lock') return { locked: false };
  if (!response.ok) throw Error('Probe failed');
  return response.json();
}
async function probe() {
  if (operation === 'authorize') return request('admin/automation/authorize','POST',report);
  if (operation === 'backup') {
    const {revision}=await request('admin/resilience');
    const {backups}=await request('admin/resilience','POST',{revision,action:'backup'});
    return {verified:backups[0]?.verified===true};
  }
  if (operation === 'fence') return request('admin/workers/fence', 'PUT', report);
  if (operation === 'report') return request('admin/releases/status', 'PUT', report);
  if (operation === 'lock') return request('admin/maintenance', 'POST', { rolling: true, idleSeconds: 300 });
  if (operation === 'unlock') return request('admin/maintenance', 'DELETE');
  await request('health');
  const { workers, capacity } = await request('admin/infrastructure');
  const { locked } = await request('admin/maintenance');
  return { workers, capacity, locked, build: process.env.GIT_SHA };
}
console.log(JSON.stringify(await probe()));
