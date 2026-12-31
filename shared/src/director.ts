export const directorActions = ['pause','resume','manual','adaptive','easier','harder','ease10','raise10','voteeasy','votetough'] as const;
export type DirectorAction = typeof directorActions[number];
export interface DirectorRequest {
  attempt: string;
  wave: number;
  revision: number;
  action: DirectorAction;
}
export interface DirectorSample {
  mode: 'observe'|'manual'|'adaptive';
  at: number;
  frame: number;
  wave: number;
  lives: number;
  maxLives: number;
  totalWaves: number;
  creeps: number;
  state: string;
  percent: number;
  effective: number;
  revision: number;
  paused: boolean;
  stopped: boolean;
  automatic: boolean;
  reason: string;
  lastWave: number;
  lastFrame: number;
  pressure?: {
    seconds:number; expected:number; furthest:number; peakDps:number; requiredDps:number;
    startingMetal:number; easy:number; tough:number; operatorVoted:boolean;
  };
}
export interface DirectorGame extends DirectorSample {
  attempt: string;
  history: DirectorSample[];
  available: DirectorAction[];
}
export function availableActions(s: DirectorSample, now: number): DirectorAction[] {
  if (s.mode === 'observe' || s.stopped || !['PREP','WAVE_ACTIVE'].includes(s.state)) return [];
  if (now - s.at > 15000) return s.paused ? [] : ['pause'];
  if (s.paused) return ['resume'];
  const actions: DirectorAction[] = ['pause'];
  if (s.mode === 'adaptive') actions.push(s.automatic ? 'manual' : 'adaptive');
  if (!s.wave || (s.totalWaves && s.wave+2>s.totalWaves)) return actions;
  if (s.automatic && s.state==='WAVE_ACTIVE' && s.pressure && !s.pressure.operatorVoted) {
    actions.push('voteeasy','votetough');
  }
  if ((s.lastWave && (s.wave <= s.lastWave ||
    (s.wave < s.lastWave + 2 && s.frame < s.lastFrame + 3600)))) return actions;
  if (s.percent > 70) actions.push('easier','ease10');
  if (s.percent < 130) actions.push('harder','raise10');
  return actions;
}
