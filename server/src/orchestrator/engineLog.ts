/** Recoil logs the encoded launch script and live spectator credentials verbatim. */
export function redactEngineSecrets(text: string): string {
  return text.replace(/\b(SetupText\s*=|with password\s+)[^\r\n]*/gi, '$1[REDACTED]');
}

// Ignore player chat and client log messages that quote the server.
export function parseServerDesync(line: string): { firstFrame?: number } | undefined {
  const message = /^(?:\[t=[\d:.]+\]\s*)?\[GameServer\] (?:Error: )?(.+)$/.exec(line)?.[1];
  if (!message) return;
  if (message.startsWith('Desync detected.')) return {};
  const mismatch = /^Sync error for .+ in frame (\d+)\b/.exec(message);
  if (mismatch) return { firstFrame: Number(mismatch[1]) };
}
