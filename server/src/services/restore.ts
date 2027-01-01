// Offline escape hatch for a lost SSD or a monitor outage. No production mounts.
import { readdirSync } from 'node:fs';
import { Vault } from '../recovery/vault.js';

process.umask(0o077);
const id=Number(process.argv[2]);
if (readdirSync('/output').length) throw Error('Supply an empty private recovery directory');
await new Vault('/output','').recoverFrom('/vault',id);
console.log('Verified recovery tree prepared for snapshot',id);
