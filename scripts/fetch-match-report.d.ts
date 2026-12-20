/// <reference types="node" />

export declare function parseDotEnv(content: string): Record<string, string>;
export declare function loadEnvConfig(env?: Record<string, string | undefined>, cwd?: string): { url: string; token: string };
export interface CliOptions {
  mode?: string;
  hasReports: boolean;
  hasErrors: boolean;
  pinned: boolean;
  map?: string;
  since?: string;
  limit?: string;
  days?: string;
  json: boolean;
  out?: string;
  replayOnly: boolean;
  matchId?: string;
  help: boolean;
}
export declare function parseCliArgs(args: string[]): { command: string; options: CliOptions };
export declare function buildApiUrl(baseUrl: string, endpoint: string, queryParams?: Record<string, any>): string;
export declare function runCli(argv?: string[], env?: Record<string, string | undefined>, cwd?: string, fetchImpl?: typeof global.fetch): Promise<number>;
