import bundledChangelogMarkdown from '../../CHANGELOG.md?raw';

// Vite includes these files in both local and Docker builds.
const fragments = import.meta.glob<string>('./changelog/*.md', {
  query: '?raw', import: 'default', eager: true,
});

export type ChangelogCategory = 'feature' | 'improvement' | 'balance' | 'fix';

export interface ChangelogEntry {
  category: ChangelogCategory;
  /** ISO 8601 UTC minute string, e.g. "2026-12-20T22:57Z" */
  isoTimestamp: string;
  /** Canonical UTC label, e.g. "2026-12-20 22:57 UTC" */
  utcLabel: string;
  /** Unix epoch milliseconds for ordering checks */
  epochMs: number;
  /** Plain-English entry heading */
  title: string;
  /** Plain-English bullet points */
  changes: string[];
}

export interface ChangelogValidationResult {
  valid: boolean;
  entries: ChangelogEntry[];
  errors: string[];
}

const CATEGORY_RE = /^<!--\s*(feature|improvement|balance|fix)\s*-->$/;
const ENTRY_HEADING_RE =
  /^##\s+(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})\s+UTC\s+—\s+(.+)$/;

const ISO_MINUTE_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})Z$/;

function parseUtcMinuteParts(
  yearStr: string,
  monthStr: string,
  dayStr: string,
  hourStr: string,
  minuteStr: string,
): { epochMs: number; isoTimestamp: string; utcLabel: string } | null {
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const hour = Number(hourStr);
  const minute = Number(minuteStr);

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  const epochMs = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(epochMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  ) {
    return null;
  }

  return {
    epochMs,
    isoTimestamp: `${yearStr}-${monthStr}-${dayStr}T${hourStr}:${minuteStr}Z`,
    utcLabel: `${yearStr}-${monthStr}-${dayStr} ${hourStr}:${minuteStr} UTC`,
  };
}

export function validateChangelogMarkdown(
  raw: string,
): ChangelogValidationResult {
  const normalized = raw.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const entries: ChangelogEntry[] = [];
  const errors: string[] = [];

  let current: (Omit<ChangelogEntry, 'category'> & { lineNumber: number; category?: ChangelogCategory }) | null = null;
  let seenAnyHeading = false;

  const finalizeCurrent = () => {
    if (!current) return;
    if (current.changes.length === 0) {
      errors.push(
        `Line ${current.lineNumber}: entry "${current.title}" must include at least one bullet ("- ...").`,
      );
    }
    entries.push({
      // Legacy notes without a category should never displace a feature.
      category: current.category ?? 'improvement',
      isoTimestamp: current.isoTimestamp,
      utcLabel: current.utcLabel,
      epochMs: current.epochMs,
      title: current.title,
      changes: current.changes,
    });
    current = null;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const lineNumber = i + 1;
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    if (trimmed.startsWith('## ')) {
      finalizeCurrent();
      seenAnyHeading = true;

      const match = ENTRY_HEADING_RE.exec(trimmed);
      if (!match) {
        errors.push(
          `Line ${lineNumber}: heading must match "## YYYY-MM-DD HH:MM UTC — Title" (minute precision, no seconds). Got: "${trimmed}"`,
        );
        continue;
      }

      const [, y, m, d, hh, mm, rawTitle] = match;
      const title = rawTitle.trim();
      if (!title) {
        errors.push(`Line ${lineNumber}: entry title must not be empty.`);
        continue;
      }

      const parsedDate = parseUtcMinuteParts(y, m, d, hh, mm);
      if (!parsedDate) {
        errors.push(
          `Line ${lineNumber}: invalid calendar date or time "${y}-${m}-${d} ${hh}:${mm} UTC".`,
        );
        continue;
      }

      current = {
        ...parsedDate,
        title,
        changes: [],
        lineNumber,
      };
      continue;
    }

    if (!seenAnyHeading) {
      // Allow optional document title (# ...) and short intro prose above first entry.
      continue;
    }

    const category = CATEGORY_RE.exec(trimmed);
    if (category && current && !current.category && current.changes.length === 0) {
      current.category = category[1] as ChangelogCategory;
      continue;
    }

    if (trimmed.startsWith('- ')) {
      const bullet = trimmed.slice(2).trim();
      if (!bullet) {
        errors.push(`Line ${lineNumber}: bullet item must not be empty.`);
        continue;
      }
      if (current) {
        current.changes.push(bullet);
      }
      continue;
    }

    if (current) {
      errors.push(
        `Line ${lineNumber}: unexpected line inside changelog entry (expected "- <player-friendly note>"): "${trimmed}"`,
      );
    }
  }

  finalizeCurrent();

  if (entries.length === 0) {
    errors.push('Changelog must contain at least one valid entry.');
  }

  for (let i = 1; i < entries.length; i += 1) {
    if (entries[i].epochMs > entries[i - 1].epochMs) {
      errors.push(
        `Entries must be ordered newest-first: "${entries[i].utcLabel} — ${entries[i].title}" is newer than "${entries[i - 1].utcLabel} — ${entries[i - 1].title}".`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    entries,
    errors,
  };
}

export function parseChangelogMarkdown(raw: string): ChangelogEntry[] {
  return validateChangelogMarkdown(raw).entries;
}

export function formatChangelogTimestamp(
  isoTimestamp: string,
  options?: { locale?: string; timeZone?: string },
): string {
  const match = ISO_MINUTE_RE.exec(isoTimestamp.trim());
  if (!match) {
    return isoTimestamp;
  }

  const [, y, m, d, hh, mm] = match;
  const parsed = parseUtcMinuteParts(y, m, d, hh, mm);
  if (!parsed) {
    return isoTimestamp;
  }

  try {
    const formatter = new Intl.DateTimeFormat(options?.locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(options?.timeZone ? { timeZone: options.timeZone } : {}),
    });
    return formatter.format(new Date(parsed.epochMs));
  } catch {
    return parsed.utcLabel;
  }
}

/** Keep historical ordering for ties, then use fragment filenames for reproducible builds. */
export function validateChangelogSources(
  history: string,
  sources: Record<string, string>,
): ChangelogValidationResult {
  const { entries, errors } = validateChangelogMarkdown(history);
  const seen = new Set(entries.map(entry => entry.isoTimestamp + ' ' + entry.title));
  for (const name of Object.keys(sources).sort()) {
    const raw = sources[name];
    const result = validateChangelogMarkdown(raw);
    errors.push(...result.errors.map(error => name + ': ' + error));
    if (result.entries.length !== 1 || !raw.trimStart().startsWith('## ')) {
      errors.push(name + ': expected exactly one entry starting with a dated heading.');
      continue;
    }
    if (!raw.split(/\r?\n/).some(line => CATEGORY_RE.test(line.trim()))) {
      errors.push(name + ': include a category before the bullets.');
    }
    const [entry] = result.entries;
    const key = entry.isoTimestamp + ' ' + entry.title;
    if (seen.has(key)) {
      errors.push(name + ': duplicate entry ' + key);
      continue;
    }
    seen.add(key);
    entries.push(entry);
  }
  entries.sort((a, b) => b.epochMs - a.epochMs);
  return { valid: !errors.length, entries, errors };
}

export function validateBundledChangelog(): ChangelogValidationResult {
  return validateChangelogSources(bundledChangelogMarkdown, fragments);
}

let cachedBundledEntries: readonly ChangelogEntry[] | null = null;

export function getBundledChangelogEntries(): readonly ChangelogEntry[] {
  return cachedBundledEntries ??= validateBundledChangelog().entries;
}
