import { availableActions, directorActions, type DirectorSample, type DirectorRequest } from '@within-reason/shared';

// Reports come from playing clients. Only the synced gadget can apply a change.
const report = /^wrd1:(\d+):(\d+):(\d+):(\d+):(\d+):(PREP|WAVE_ACTIVE|VICTORY|DEFEAT|DRAW):(\d+):(\d+):(\d+):([01]):([01]):([01]):(start|leaks|clean|stopped|pause|resume|manual|adaptive|easier|harder|ease10|raise10):(\d+):(\d+):(\d+)$/;
export function parseDirector(data:string, mode:string, at=Date.now()): DirectorSample | undefined {
  if (data.length > 150 || !['observe','manual','adaptive'].includes(mode) || !report.test(data)) return;
  const fields=data.split(':');
  const [,frame,wave,lives,maxLives,creeps,,percent,effective,revision,paused,stopped,automatic,,lastWave,lastFrame,totalWaves]=fields.map(Number);
  if (fields.some(f=>/^\d/.test(f) && f.length>9) || percent<70 || percent>130 || percent%5 ||
    lives>maxLives || !maxLives || lastFrame>frame || lastWave>wave || effective>wave+2) return;
  return { mode:mode as DirectorSample['mode'], at, frame,wave,lives,maxLives,creeps,state:fields[6],
    percent,effective,revision,paused:!!paused,stopped:!!stopped,automatic:!!automatic,reason:fields[13],lastWave,lastFrame,totalWaves };
}

export function directorCommand(sample:DirectorSample|undefined, request:DirectorRequest, now=Date.now()) {
  if (!sample || !directorActions.includes(request.action) || request.wave!==sample.wave ||
      request.revision!==sample.revision || !availableActions(sample,now).includes(request.action)) return;
  return ['/luarules wrd', sample.revision, sample.wave, sample.frame, request.action].join(' ');
}
