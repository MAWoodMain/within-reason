import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

import { BAR_WATER_LAVA_DEFAULTS as lavaDefaults, type MapDefaultLavaConfig } from '@within-reason/shared';
import type {
  BarAiCatalogEntry,
  BarAiProfile,
  BarModOptionsCatalog,
  ModOptionListItem,
  ModOptionSchema,
  ModOptionSection,
  ModOptionType,
} from '@within-reason/shared';

const VALID_OPTION_TYPES = new Set<ModOptionType>([
  'bool',
  'number',
  'list',
  'string',
  'subheader',
  'separator',
  'link',
]);

const BARB_PROFILE_LABELS: Record<string, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  hard_aggressive: 'Hard (Aggressive)',
};

const BARB_PROFILE_ORDER = ['easy', 'medium', 'hard', 'hard_aggressive'];

const DEFAULT_ENGINE_VERSION = '2026.09.03';
const DEFAULT_GAME_TYPE = 'Beyond All Reason test-32279-1d0dc3b';

const LOGICAL_SECTION_ORDER: Record<string, number> = {
  options_main: 1,
  modes: 2,
  options_gamemodes: 2,
  options_extra: 3,
  options_experimental: 4,
  raptor_defense_options: 5,
  options_raptors: 5,
  scav_defense_options: 6,
  options_scavengers: 6,
  options: 7,
  options_cheats: 8,
  dev: 98,
  mapmetadata: 99,
};

function sortModOptionSections(sections: ModOptionSection[]): ModOptionSection[] {
  return sections
    .map((section, idx) => ({ section, idx }))
    .sort((a, b) => {
      const rankA =
        LOGICAL_SECTION_ORDER[a.section.key.toLowerCase()] ??
        50 - (a.section.weight ?? 0);
      const rankB =
        LOGICAL_SECTION_ORDER[b.section.key.toLowerCase()] ??
        50 - (b.section.weight ?? 0);
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      if (a.idx !== b.idx) {
        return a.idx - b.idx;
      }
      return a.section.name.localeCompare(b.section.name);
    })
    .map(({ section }) => section);
}

// ---------------------------------------------------------------------------
// Lua Tokenizer & Table Parser (pure TypeScript, zero external dependencies)
// ---------------------------------------------------------------------------

type LuaTokenType =
  | 'ident'
  | 'string'
  | 'number'
  | 'boolean'
  | 'nil'
  | 'punct';

interface LuaToken {
  type: LuaTokenType;
  value: string | number | boolean | null;
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isHexDigit(ch: string): boolean {
  return (
    isDigit(ch) ||
    (ch >= 'a' && ch <= 'f') ||
    (ch >= 'A' && ch <= 'F')
  );
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v';
}

/**
 * Matches a Lua long bracket opener `[=*[` at `pos`, returning the number of
 * `=` signs, or `-1` if `src[pos]` is not a long bracket opener.
 */
function matchLongBracketOpen(src: string, pos: number): number {
  if (src[pos] !== '[') {
    return -1;
  }
  let idx = pos + 1;
  while (idx < src.length && src[idx] === '=') {
    idx += 1;
  }
  if (idx < src.length && src[idx] === '[') {
    return idx - pos - 1;
  }
  return -1;
}

function readLongBracketContent(
  src: string,
  pos: number,
  eqCount: number,
): { text: string; nextPos: number } {
  // Advance past `[=*[`
  let idx = pos + 2 + eqCount;
  // Lua strips an immediate newline right after the opening long bracket
  if (src[idx] === '\r' && src[idx + 1] === '\n') {
    idx += 2;
  } else if (src[idx] === '\n' || src[idx] === '\r') {
    idx += 1;
  }
  const closeBracket = `]${'='.repeat(eqCount)}]`;
  const closeIdx = src.indexOf(closeBracket, idx);
  if (closeIdx === -1) {
    return { text: src.slice(idx), nextPos: src.length };
  }
  return {
    text: src.slice(idx, closeIdx),
    nextPos: closeIdx + closeBracket.length,
  };
}

function readQuotedString(
  src: string,
  pos: number,
  quote: '"' | "'",
): { text: string; nextPos: number } {
  let idx = pos + 1;
  let out = '';
  while (idx < src.length) {
    const ch = src[idx];
    if (ch === quote) {
      return { text: out, nextPos: idx + 1 };
    }
    if (ch === '\n' || ch === '\r') {
      // Unterminated line string; bail safely to avoid swallowing file
      return { text: out, nextPos: idx };
    }
    if (ch !== '\\') {
      out += ch;
      idx += 1;
      continue;
    }

    idx += 1;
    if (idx >= src.length) {
      break;
    }
    const esc = src[idx];
    switch (esc) {
      case 'a':
        out += '\x07';
        idx += 1;
        break;
      case 'b':
        out += '\b';
        idx += 1;
        break;
      case 'f':
        out += '\f';
        idx += 1;
        break;
      case 'n':
        out += '\n';
        idx += 1;
        break;
      case 'r':
        out += '\r';
        idx += 1;
        break;
      case 't':
        out += '\t';
        idx += 1;
        break;
      case 'v':
        out += '\v';
        idx += 1;
        break;
      case '\\':
      case '"':
      case "'":
        out += esc;
        idx += 1;
        break;
      case '\r':
        out += '\n';
        idx += src[idx + 1] === '\n' ? 2 : 1;
        break;
      case '\n':
        out += '\n';
        idx += 1;
        break;
      case 'z': {
        idx += 1;
        while (idx < src.length && isWhitespace(src[idx])) {
          idx += 1;
        }
        break;
      }
      case 'x': {
        const hex = src.slice(idx + 1, idx + 3);
        if (hex.length === 2 && isHexDigit(hex[0]) && isHexDigit(hex[1])) {
          out += String.fromCharCode(Number.parseInt(hex, 16));
          idx += 3;
        } else {
          out += 'x';
          idx += 1;
        }
        break;
      }
      case 'u': {
        if (src[idx + 1] === '{') {
          const endBrace = src.indexOf('}', idx + 2);
          if (endBrace !== -1) {
            const hex = src.slice(idx + 2, endBrace);
            const cp = Number.parseInt(hex, 16);
            if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) {
              out += String.fromCodePoint(cp);
              idx = endBrace + 1;
              break;
            }
          }
        }
        out += 'u';
        idx += 1;
        break;
      }
      default: {
        if (isDigit(esc)) {
          let digits = esc;
          let look = idx + 1;
          while (digits.length < 3 && look < src.length && isDigit(src[look])) {
            digits += src[look];
            look += 1;
          }
          const code = Number.parseInt(digits, 10) & 0xff;
          out += String.fromCharCode(code);
          idx = look;
        } else {
          out += esc;
          idx += 1;
        }
        break;
      }
    }
  }
  return { text: out, nextPos: idx };
}

function tokenizeLua(src: string): LuaToken[] {
  const tokens: LuaToken[] = [];
  let pos = 0;

  while (pos < src.length) {
    const ch = src[pos];

    if (isWhitespace(ch)) {
      pos += 1;
      continue;
    }

    // Comments: `--` line or `--[=*[` block
    if (ch === '-' && src[pos + 1] === '-') {
      const eqCount = matchLongBracketOpen(src, pos + 2);
      if (eqCount >= 0) {
        const { nextPos } = readLongBracketContent(src, pos + 2, eqCount);
        pos = nextPos;
      } else {
        const nl = src.indexOf('\n', pos + 2);
        pos = nl === -1 ? src.length : nl + 1;
      }
      continue;
    }

    // Long string `[[ ... ]]` or `[=[ ... ]=]`
    if (ch === '[') {
      const eqCount = matchLongBracketOpen(src, pos);
      if (eqCount >= 0) {
        const { text, nextPos } = readLongBracketContent(src, pos, eqCount);
        tokens.push({ type: 'string', value: text });
        pos = nextPos;
        continue;
      }
    }

    // Quoted strings
    if (ch === '"' || ch === "'") {
      const { text, nextPos } = readQuotedString(src, pos, ch);
      tokens.push({ type: 'string', value: text });
      pos = nextPos;
      continue;
    }

    // Numbers (hex, decimal, float, scientific)
    if (isDigit(ch) || (ch === '.' && pos + 1 < src.length && isDigit(src[pos + 1]))) {
      const start = pos;
      if (ch === '0' && (src[pos + 1] === 'x' || src[pos + 1] === 'X')) {
        pos += 2;
        while (pos < src.length && isHexDigit(src[pos])) pos += 1;
        if (src[pos] === '.') {
          pos += 1;
          while (pos < src.length && isHexDigit(src[pos])) pos += 1;
        }
        if (src[pos] === 'p' || src[pos] === 'P') {
          pos += 1;
          if (src[pos] === '+' || src[pos] === '-') pos += 1;
          while (pos < src.length && isDigit(src[pos])) pos += 1;
        }
      } else {
        while (pos < src.length && isDigit(src[pos])) pos += 1;
        if (src[pos] === '.' && src[pos + 1] !== '.') {
          pos += 1;
          while (pos < src.length && isDigit(src[pos])) pos += 1;
        }
        if (src[pos] === 'e' || src[pos] === 'E') {
          pos += 1;
          if (src[pos] === '+' || src[pos] === '-') pos += 1;
          while (pos < src.length && isDigit(src[pos])) pos += 1;
        }
      }
      const rawNum = src.slice(start, pos);
      const parsed = Number(rawNum);
      tokens.push({
        type: 'number',
        value: Number.isFinite(parsed) ? parsed : 0,
      });
      continue;
    }

    // Identifiers & literals
    if (isIdentStart(ch)) {
      const start = pos;
      pos += 1;
      while (pos < src.length && isIdentPart(src[pos])) {
        pos += 1;
      }
      const word = src.slice(start, pos);
      if (word === 'true') {
        tokens.push({ type: 'boolean', value: true });
      } else if (word === 'false') {
        tokens.push({ type: 'boolean', value: false });
      } else if (word === 'nil') {
        tokens.push({ type: 'nil', value: null });
      } else {
        tokens.push({ type: 'ident', value: word });
      }
      continue;
    }

    // Multi-char punctuation `..`
    if (ch === '.' && src[pos + 1] === '.') {
      tokens.push({ type: 'punct', value: '..' });
      pos += 2;
      continue;
    }

    tokens.push({ type: 'punct', value: ch });
    pos += 1;
  }

  return tokens;
}

class LuaTokenParser {
  private pos = 0;

  constructor(
    private readonly tokens: LuaToken[],
    private readonly env: Record<string, unknown> = {},
  ) {}

  get position(): number {
    return this.pos;
  }

  set position(next: number) {
    this.pos = next;
  }

  peek(offset = 0): LuaToken | undefined {
    return this.tokens[this.pos + offset];
  }

  consume(): LuaToken | undefined {
    const tok = this.tokens[this.pos];
    if (tok) {
      this.pos += 1;
    }
    return tok;
  }

  matchPunct(p: string): boolean {
    const tok = this.peek();
    if (tok?.type === 'punct' && tok.value === p) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  matchIdent(word: string): boolean {
    const tok = this.peek();
    if (tok?.type === 'ident' && tok.value === word) {
      this.pos += 1;
      return true;
    }
    return false;
  }

  parseExpression(): unknown {
    return this.parseConcat();
  }

  private parseConcat(): unknown {
    let left = this.parseAdditive();
    while (this.matchPunct('..')) {
      const right = this.parseAdditive();
      const lStr = left === undefined || left === null ? '' : String(left);
      const rStr = right === undefined || right === null ? '' : String(right);
      left = `${lStr}${rStr}`;
    }
    return left;
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative();
    while (true) {
      if (this.matchPunct('+')) {
        const right = this.parseMultiplicative();
        left = Number(left ?? 0) + Number(right ?? 0);
      } else if (this.matchPunct('-')) {
        const right = this.parseMultiplicative();
        left = Number(left ?? 0) - Number(right ?? 0);
      } else {
        break;
      }
    }
    return left;
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary();
    while (true) {
      if (this.matchPunct('*')) {
        const right = this.parseUnary();
        left = Number(left ?? 0) * Number(right ?? 0);
      } else if (this.matchPunct('/')) {
        const right = this.parseUnary();
        const denom = Number(right ?? 1);
        left = denom === 0 ? 0 : Number(left ?? 0) / denom;
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): unknown {
    if (this.matchPunct('-')) {
      const val = this.parseUnary();
      return typeof val === 'number' ? -val : -Number(val ?? 0);
    }
    if (this.matchPunct('+')) {
      const val = this.parseUnary();
      return typeof val === 'number' ? val : Number(val ?? 0);
    }
    if (this.matchPunct('#')) {
      const val = this.parseUnary();
      if (Array.isArray(val)) return val.length;
      if (typeof val === 'string') return val.length;
      return 0;
    }
    return this.parsePrimary();
  }

  private parsePrimary(): unknown {
    const tok = this.peek();
    if (!tok) {
      return undefined;
    }

    if (tok.type === 'string' || tok.type === 'number' || tok.type === 'boolean') {
      this.pos += 1;
      return tok.value;
    }

    if (tok.type === 'nil') {
      this.pos += 1;
      return undefined;
    }

    if (tok.type === 'punct' && tok.value === '{') {
      return this.parseTable();
    }

    if (tok.type === 'punct' && tok.value === '(') {
      this.pos += 1;
      const val = this.parseExpression();
      this.matchPunct(')');
      return val;
    }

    if (tok.type === 'ident') {
      this.pos += 1;
      let val: unknown = this.env[String(tok.value)];
      // Handle simple field/index/call suffixes safely
      while (true) {
        if (this.matchPunct('.')) {
          const field = this.peek();
          if (field?.type === 'ident') {
            this.pos += 1;
            if (val && typeof val === 'object') {
              val = (val as Record<string, unknown>)[String(field.value)];
            } else {
              val = undefined;
            }
          } else {
            break;
          }
        } else if (this.matchPunct('[')) {
          const idx = this.parseExpression();
          this.matchPunct(']');
          if (Array.isArray(val) && typeof idx === 'number') {
            val = val[idx - 1];
          } else if (val && typeof val === 'object' && idx !== undefined) {
            val = (val as Record<string, unknown>)[String(idx)];
          } else {
            val = undefined;
          }
        } else if (this.matchPunct('(')) {
          // Skip function call arguments so expressions like Foo("a") don't break surrounding table
          let depth = 1;
          while (this.pos < this.tokens.length && depth > 0) {
            const inner = this.consume();
            if (inner?.type === 'punct' && inner.value === '(') depth += 1;
            else if (inner?.type === 'punct' && inner.value === ')') depth -= 1;
          }
          val = undefined;
        } else {
          break;
        }
      }
      return val;
    }

    return undefined;
  }

  parseTable(): unknown[] | Record<string, unknown> {
    this.matchPunct('{');
    const arrayItems: unknown[] = [];
    const mapEntries: Record<string, unknown> = {};
    let hasMapKeys = false;

    while (this.pos < this.tokens.length) {
      if (this.matchPunct('}')) {
        break;
      }

      const first = this.peek();
      const second = this.peek(1);

      // `[expr] = expr`
      if (first?.type === 'punct' && first.value === '[') {
        this.pos += 1;
        const keyVal = this.parseExpression();
        this.matchPunct(']');
        if (this.matchPunct('=')) {
          const value = this.parseExpression();
          if (keyVal !== undefined && keyVal !== null) {
            mapEntries[String(keyVal)] = value;
            hasMapKeys = true;
          }
        }
      } else if (
        first?.type === 'ident' &&
        second?.type === 'punct' &&
        second.value === '='
      ) {
        // `ident = expr`
        const key = String(first.value);
        this.pos += 2;
        const value = this.parseExpression();
        mapEntries[key] = value;
        hasMapKeys = true;
      } else {
        const startPos = this.pos;
        const value = this.parseExpression();
        if (this.pos === startPos) {
          // Safeguard against unexpected token inside table
          this.pos += 1;
        } else {
          arrayItems.push(value);
        }
      }

      if (!this.matchPunct(',')) {
        this.matchPunct(';');
      }
    }

    if (!hasMapKeys) {
      return arrayItems;
    }
    if (arrayItems.length > 0) {
      arrayItems.forEach((item, idx) => {
        mapEntries[String(idx + 1)] = item;
      });
    }
    return mapEntries;
  }
}

// ---------------------------------------------------------------------------
// ModOptions & LuaAI Parsing
// ---------------------------------------------------------------------------

/**
 * Strips Spring/BAR inline color escape sequences (`\255\r\g\b`, i.e. `\u00ff`
 * followed by 3 RGB bytes) from UI display strings.
 */
function stripSpringColorCodes(value: string): string {
  return value.replace(/\u00ff[\u0000-\u00ff]{3}/g, '');
}

function asCleanString(value: unknown, stripColors = true): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  return stripColors ? stripSpringColorCodes(value) : value;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items = value.filter((v): v is string => typeof v === 'string');
  return items.length > 0 ? items : undefined;
}

function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toModOptionListItem(raw: unknown): ModOptionListItem | null {
  if (typeof raw === 'string') {
    return { key: raw, name: raw, desc: '' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const key =
    typeof obj.key === 'string'
      ? obj.key
      : typeof obj.key === 'number'
        ? String(obj.key)
        : '';
  if (!key) {
    return null;
  }
  const name = asCleanString(obj.name) ?? key;
  const desc = asCleanString(obj.desc) ?? '';
  const lock = asStringArray(obj.lock);
  const unlock = asStringArray(obj.unlock);

  const item: ModOptionListItem = { key, name, desc };
  if (lock) item.lock = lock;
  if (unlock) item.unlock = unlock;
  return item;
}

function parseRawOptionEntries(luaSource: string): Record<string, unknown>[] {
  const tokens = tokenizeLua(luaSource);
  const entries: Record<string, unknown>[] = [];
  const env: Record<string, unknown> = { options: entries };

  let foundOptions = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const t0 = tokens[i];
    const t1 = tokens[i + 1];
    const t2 = tokens[i + 2];
    const t3 = tokens[i + 3];

    // Match `local options = {` or `options = {`
    if (
      !foundOptions &&
      t0?.type === 'ident' &&
      t0.value === 'local' &&
      t1?.type === 'ident' &&
      t1.value === 'options' &&
      t2?.type === 'punct' &&
      t2.value === '=' &&
      t3?.type === 'punct' &&
      t3.value === '{'
    ) {
      const parser = new LuaTokenParser(tokens, env);
      parser.position = i + 3;
      const parsed = parser.parseTable();
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            entries.push(item as Record<string, unknown>);
          }
        }
      }
      foundOptions = true;
      i = parser.position - 1;
      continue;
    }

    if (
      !foundOptions &&
      t0?.type === 'ident' &&
      t0.value === 'options' &&
      t1?.type === 'punct' &&
      t1.value === '=' &&
      t2?.type === 'punct' &&
      t2.value === '{'
    ) {
      const parser = new LuaTokenParser(tokens, env);
      parser.position = i + 2;
      const parsed = parser.parseTable();
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            entries.push(item as Record<string, unknown>);
          }
        }
      }
      foundOptions = true;
      i = parser.position - 1;
      continue;
    }

    // Fallback: top-level `return { ... }` if no `options = { ... }` was defined
    if (
      !foundOptions &&
      t0?.type === 'ident' &&
      t0.value === 'return' &&
      t1?.type === 'punct' &&
      t1.value === '{'
    ) {
      const parser = new LuaTokenParser(tokens, env);
      parser.position = i + 1;
      const parsed = parser.parseTable();
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            entries.push(item as Record<string, unknown>);
          }
        }
      }
      foundOptions = true;
      i = parser.position - 1;
      continue;
    }

    // Expand `for <var> = <start>, <end> [, <step>] do ... end` loops appending to `options`
    if (
      t0?.type === 'ident' &&
      t0.value === 'for' &&
      t1?.type === 'ident' &&
      t2?.type === 'punct' &&
      t2.value === '='
    ) {
      const loopVar = String(t1.value);
      const headerParser = new LuaTokenParser(tokens, env);
      headerParser.position = i + 3;
      const startVal = headerParser.parseExpression();
      if (!headerParser.matchPunct(',')) {
        continue;
      }
      const endVal = headerParser.parseExpression();
      let stepVal: unknown = 1;
      if (headerParser.matchPunct(',')) {
        stepVal = headerParser.parseExpression();
      }
      if (!headerParser.matchIdent('do')) {
        continue;
      }

      const bodyStart = headerParser.position;
      let depth = 1;
      let cursor = bodyStart;
      while (cursor < tokens.length && depth > 0) {
        const tok = tokens[cursor];
        if (tok.type === 'ident') {
          if (tok.value === 'do' || tok.value === 'if' || tok.value === 'function') {
            // Note: `for ... do` hits `do` once, so only count `if`/`function` or nested `for`...`do`
            if (tok.value === 'if' || tok.value === 'function') {
              depth += 1;
            }
          } else if (tok.value === 'for') {
            depth += 1;
          } else if (tok.value === 'end') {
            depth -= 1;
            if (depth === 0) {
              break;
            }
          }
        }
        cursor += 1;
      }
      const bodyEnd = cursor;
      const startNum = Number(startVal);
      const endNum = Number(endVal);
      const stepNum = Number(stepVal) || 1;

      if (
        Number.isFinite(startNum) &&
        Number.isFinite(endNum) &&
        stepNum > 0 &&
        endNum - startNum <= 500
      ) {
        const bodyTokens = tokens.slice(bodyStart, bodyEnd);
        for (let v = startNum; v <= endNum; v += stepNum) {
          const loopEnv = { ...env, [loopVar]: v };
          for (let b = 0; b < bodyTokens.length; b += 1) {
            // Match `options[...] = { ... }`
            if (
              bodyTokens[b]?.type === 'ident' &&
              bodyTokens[b].value === 'options' &&
              bodyTokens[b + 1]?.type === 'punct' &&
              bodyTokens[b + 1].value === '['
            ) {
              const bp = new LuaTokenParser(bodyTokens, loopEnv);
              bp.position = b + 2;
              bp.parseExpression(); // index expression
              if (bp.matchPunct(']') && bp.matchPunct('=')) {
                const tableVal = bp.parseExpression();
                if (tableVal && typeof tableVal === 'object' && !Array.isArray(tableVal)) {
                  entries.push(tableVal as Record<string, unknown>);
                }
                b = bp.position - 1;
              }
            }
          }
        }
      }

      i = bodyEnd;
    }
  }

  return entries;
}

export function parseLuaModOptions(luaSource: string): {
  sections: ModOptionSection[];
  options: ModOptionSchema[];
} {
  const rawEntries = parseRawOptionEntries(luaSource);
  const sections: ModOptionSection[] = [];
  const options: ModOptionSchema[] = [];
  const seenOptionKeys = new Set<string>();

  for (const entry of rawEntries) {
    const rawType = typeof entry.type === 'string' ? entry.type.trim() : '';
    const key =
      typeof entry.key === 'string'
        ? entry.key.trim()
        : typeof entry.key === 'number'
          ? String(entry.key)
          : '';

    if (!key) {
      continue;
    }

    if (rawType === 'section') {
      const section: ModOptionSection = {
        key,
        name: asCleanString(entry.name) ?? key,
        desc: asCleanString(entry.desc) ?? '',
      };
      const weight = asFiniteNumber(entry.weight);
      if (weight !== undefined) section.weight = weight;
      if (typeof entry.hidden === 'boolean') section.hidden = entry.hidden;
      sections.push(section);
      continue;
    }

    if (!VALID_OPTION_TYPES.has(rawType as ModOptionType)) {
      continue;
    }
    const type = rawType as ModOptionType;

    const option: ModOptionSchema = {
      key,
      name: asCleanString(entry.name) ?? (type === 'separator' ? '' : key),
      desc: asCleanString(entry.desc) ?? '',
      section: typeof entry.section === 'string' ? entry.section : 'options_main',
      type,
    };

    const hint = asCleanString(entry.hint);
    if (hint !== undefined) option.hint = hint;

    if (
      typeof entry.def === 'string' ||
      typeof entry.def === 'number' ||
      typeof entry.def === 'boolean'
    ) {
      option.def = entry.def;
    }

    const min = asFiniteNumber(entry.min);
    if (min !== undefined) option.min = min;
    const max = asFiniteNumber(entry.max);
    if (max !== undefined) option.max = max;
    const step = asFiniteNumber(entry.step);
    if (step !== undefined) option.step = step;
    const maxlen = asFiniteNumber(entry.maxlen);
    if (maxlen !== undefined) option.maxlen = maxlen;

    if (Array.isArray(entry.items)) {
      const items = entry.items
        .map(toModOptionListItem)
        .filter((item): item is ModOptionListItem => item !== null);
      if (items.length > 0) {
        option.items = items;
      }
    }

    if (typeof entry.hidden === 'boolean') {
      option.hidden = entry.hidden;
    }

    const lock = asStringArray(entry.lock);
    if (lock) option.lock = lock;
    const unlock = asStringArray(entry.unlock);
    if (unlock) option.unlock = unlock;

    options.push(option);
    seenOptionKeys.add(key);
  }

  // Ensure BAR's 1..29 tweakunits/tweakdefs loop entries are expanded if the loop syntax was present
  const hasTweakLoop = /for\s+\w+\s*=\s*1\s*,\s*29\s+do/i.test(luaSource);
  if (hasTweakLoop) {
    if (/tweakunits/i.test(luaSource)) {
      for (let i = 1; i <= 29; i += 1) {
        const key = `tweakunits${i}`;
        if (!seenOptionKeys.has(key)) {
          options.push({
            key,
            name: `Tweak Units ${i}`,
            desc: 'A base64 encoded lua table of unit parameters to change.',
            section: 'options_extra',
            type: 'string',
            def: '',
            hidden: true,
          });
          seenOptionKeys.add(key);
        }
      }
    }
    if (/tweakdefs/i.test(luaSource)) {
      for (let i = 1; i <= 29; i += 1) {
        const key = `tweakdefs${i}`;
        if (!seenOptionKeys.has(key)) {
          options.push({
            key,
            name: `Tweak Defs ${i}`,
            desc: 'A base64 encoded snippet of code that modifies game definitions.',
            section: 'options_extra',
            type: 'string',
            def: '',
            hidden: true,
          });
          seenOptionKeys.add(key);
        }
      }
    }
  }

  return { sections: sortModOptionSections(sections), options };
}

/** Read static unit definitions for the atlas generator without executing any game code. */
export function parseUnitTable(luaSource: string): Record<string, unknown> | null {
  const parser = new LuaTokenParser(tokenizeLua(luaSource));
  if (!parser.matchIdent('return') || parser.peek()?.value !== '{') return null;
  const table = parser.parseTable();
  return Array.isArray(table) ? null : table;
}

export function parseLuaAiList(luaSource: string): BarAiCatalogEntry[] {
  const tokens = tokenizeLua(luaSource);
  let rawList: unknown = null;

  for (let i = 0; i < tokens.length; i += 1) {
    const t0 = tokens[i];
    const t1 = tokens[i + 1];
    if (
      t0?.type === 'ident' &&
      t0.value === 'return' &&
      t1?.type === 'punct' &&
      t1.value === '{'
    ) {
      const parser = new LuaTokenParser(tokens);
      parser.position = i + 1;
      rawList = parser.parseTable();
      break;
    }
  }

  if (!Array.isArray(rawList)) {
    return [];
  }

  const results: BarAiCatalogEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) {
      continue;
    }
    const desc = typeof obj.desc === 'string' ? stripSpringColorCodes(obj.desc) : '';
    results.push({
      shortName: name,
      name,
      desc,
      kind: 'lua',
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Rapid / SDP / Engine Inspection Helpers
// ---------------------------------------------------------------------------

interface SdpFileEntry {
  name: string;
  md5Hex: string;
}

function isValidMd5Hex(md5: string): boolean {
  return /^[a-f0-9]{32}$/i.test(md5);
}

export function parseSdpEntries(rootDir: string, md5: string): SdpFileEntry[] | null {
  if (!isValidMd5Hex(md5)) {
    return null;
  }
  const sdpPath = path.join(rootDir, 'packages', `${md5.toLowerCase()}.sdp`);
  if (!fs.existsSync(sdpPath)) {
    return null;
  }
  try {
    const gz = fs.readFileSync(sdpPath);
    const buf = zlib.gunzipSync(gz);
    const entries: SdpFileEntry[] = [];
    let offset = 0;
    while (offset < buf.length) {
      const nameLen = buf[offset];
      offset += 1;
      if (offset + nameLen + 24 > buf.length) {
        break;
      }
      const name = buf.subarray(offset, offset + nameLen).toString('utf8');
      offset += nameLen;
      const md5Hex = buf.subarray(offset, offset + 16).toString('hex');
      offset += 16;
      // 4-byte crc + 4-byte size
      offset += 8;
      entries.push({ name, md5Hex });
    }
    return entries;
  } catch {
    return null;
  }
}

function findVersionsGzPaths(searchDir: string): string[] {
  const preferred = path.join(
    searchDir,
    'rapid',
    'repos-cdn.beyondallreason.dev',
    'byar',
    'versions.gz',
  );
  const found: string[] = [];
  if (fs.existsSync(preferred)) {
    found.push(preferred);
  }

  const rapidRoot = path.join(searchDir, 'rapid');
  if (!fs.existsSync(rapidRoot)) {
    return found;
  }

  const visit = (dir: string, depth: number): void => {
    if (depth > 4) return;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents) {
      if (!d.isDirectory()) continue;
      const full = path.join(dir, d.name);
      if (d.name === 'byar') {
        const candidate = path.join(full, 'versions.gz');
        if (candidate !== preferred && fs.existsSync(candidate)) {
          found.push(candidate);
        }
      } else {
        visit(full, depth + 1);
      }
    }
  };

  visit(rapidRoot, 0);
  return found;
}

interface ParsedRapidVersionLine {
  tag: string;
  md5: string;
  gameType: string;
}

function parseVersionsGz(versionsGzPath: string): ParsedRapidVersionLine[] {
  try {
    const raw = zlib.gunzipSync(fs.readFileSync(versionsGzPath)).toString('utf8');
    const lines: ParsedRapidVersionLine[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(',');
      if (parts.length < 4) continue;
      const tag = parts[0].trim();
      const md5 = parts[1].trim().toLowerCase();
      const gameType = parts.slice(3).join(',').trim();
      if (tag && isValidMd5Hex(md5) && gameType) {
        lines.push({ tag, md5, gameType });
      }
    }
    return lines;
  } catch {
    return [];
  }
}

export function resolveLatestBarRapidVersion(
  searchDirs: string[],
): { gameType: string; md5: string; rootDir: string } | null {
  let firstUninstalledTest: { gameType: string; md5: string; rootDir: string } | null = null;
  let latestInstalledFallback: { gameType: string; md5: string; rootDir: string } | null = null;

  for (const rootDir of searchDirs) {
    if (!rootDir) continue;
    const versionFiles = findVersionsGzPaths(rootDir);
    for (const vPath of versionFiles) {
      const entries = parseVersionsGz(vPath);
      if (entries.length === 0) continue;

      const testEntry = entries.find((e) => e.tag === 'byar:test');
      if (testEntry) {
        const sdpExists = fs.existsSync(
          path.join(rootDir, 'packages', `${testEntry.md5}.sdp`),
        );
        if (sdpExists) {
          return {
            gameType: testEntry.gameType,
            md5: testEntry.md5,
            rootDir,
          };
        }
        if (!firstUninstalledTest) {
          firstUninstalledTest = {
            gameType: testEntry.gameType,
            md5: testEntry.md5,
            rootDir,
          };
        }
      }

      if (!latestInstalledFallback) {
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          const e = entries[i];
          if (!e.tag.startsWith('byar:')) continue;
          const sdpExists = fs.existsSync(
            path.join(rootDir, 'packages', `${e.md5}.sdp`),
          );
          if (sdpExists) {
            latestInstalledFallback = {
              gameType: e.gameType,
              md5: e.md5,
              rootDir,
            };
            break;
          }
        }
      }
    }
  }

  return latestInstalledFallback ?? firstUninstalledTest;
}

function resolveRapidByGameType(
  searchDirs: string[],
  gameType: string,
): { gameType: string; md5: string; rootDir: string } | null {
  const lowerTarget = gameType.trim().toLowerCase();
  for (const rootDir of searchDirs) {
    if (!rootDir) continue;
    for (const vPath of findVersionsGzPaths(rootDir)) {
      const entries = parseVersionsGz(vPath);
      const match = entries.find(
        (e) =>
          e.gameType.toLowerCase() === lowerTarget &&
          fs.existsSync(path.join(rootDir, 'packages', `${e.md5}.sdp`)),
      );
      if (match) {
        return {
          gameType: match.gameType,
          md5: match.md5,
          rootDir,
        };
      }
    }
  }
  return null;
}

export function readFileFromSdp(
  rootDir: string,
  md5: string,
  targetFileLower: string,
): string | null {
  const entries = parseSdpEntries(rootDir, md5);
  if (!entries) {
    return null;
  }
  const wanted = targetFileLower.toLowerCase();
  const match = entries.find((e) => e.name.toLowerCase() === wanted);
  if (!match) {
    return null;
  }
  return readPoolFile(rootDir, match);
}

export function poolFilePath(rootDir: string, match: SdpFileEntry): string {
  return path.join(
    rootDir,
    'pool',
    match.md5Hex.slice(0, 2),
    `${match.md5Hex.slice(2)}.gz`,
  );
}

function readPoolFile(rootDir: string, match: SdpFileEntry): string | null {
  const poolPath = poolFilePath(rootDir, match);
  if (!fs.existsSync(poolPath)) {
    return null;
  }
  try {
    return zlib.gunzipSync(fs.readFileSync(poolPath)).toString('utf8');
  } catch {
    return null;
  }
}

export function listBarbProfilesFromSdp(rootDir: string, md5: string): BarAiProfile[] {
  const entries = parseSdpEntries(rootDir, md5);
  if (!entries) {
    return [];
  }
  const profiles = new Set<string>();
  const prefix = 'luarules/configs/barb/stable/config/';
  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    if (!lower.startsWith(prefix)) continue;
    const rest = entry.name.slice(prefix.length);
    const slash = rest.indexOf('/');
    if (slash > 0) {
      profiles.add(rest.slice(0, slash));
    }
  }

  return [...profiles]
    .sort((a, b) => {
      const ia = BARB_PROFILE_ORDER.indexOf(a.toLowerCase());
      const ib = BARB_PROFILE_ORDER.indexOf(b.toLowerCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    })
    .map((key) => {
      const lower = key.toLowerCase();
      const friendly =
        BARB_PROFILE_LABELS[lower] ??
        key
          .split('_')
          .filter(Boolean)
          .map((part) => part[0].toUpperCase() + part.slice(1))
          .join(' ');
      return {
        key,
        name: friendly,
      };
    });
}

function compareEngineVersionsDesc(a: string, b: string): number {
  const pa = a.split(/[.\-_]/).map((s) => Number.parseInt(s, 10));
  const pb = b.split(/[.\-_]/).map((s) => Number.parseInt(s, 10));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const na = Number.isFinite(pa[i]) ? pa[i] : 0;
    const nb = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (na !== nb) return nb - na;
  }
  return b.localeCompare(a);
}

export function detectInstalledEngineVersion(
  barDataDir: string,
  engineDirOverride?: string,
): string {
  const override = engineDirOverride?.trim() || process.env.BAR_ENGINE_DIR?.trim();
  const candidates: string[] = [];

  if (override) {
    const base = path.basename(override);
    const directMatch = /^recoil_(.+)$/i.exec(base);
    if (directMatch && fs.existsSync(override)) {
      candidates.push(directMatch[1]);
    }
    for (const sub of [override, path.join(override, 'engine')]) {
      if (!fs.existsSync(sub)) continue;
      try {
        for (const entry of fs.readdirSync(sub, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const m = /^recoil_(.+)$/i.exec(entry.name);
          if (m) candidates.push(m[1]);
        }
      } catch {
        // ignore unreadable dir
      }
    }
  }

  if (barDataDir) {
    const engineRoot = path.join(barDataDir, 'engine');
    if (fs.existsSync(engineRoot)) {
      try {
        for (const entry of fs.readdirSync(engineRoot, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const m = /^recoil_(.+)$/i.exec(entry.name);
          if (m) candidates.push(m[1]);
        }
      } catch {
        // ignore unreadable dir
      }
    }
  }

  if (candidates.length === 0) {
    return DEFAULT_ENGINE_VERSION;
  }
  candidates.sort(compareEngineVersionsDesc);
  return candidates[0];
}

// ---------------------------------------------------------------------------
// Fallback Catalog & Skirmish AI Detection
// ---------------------------------------------------------------------------

function defaultBarbProfiles(): BarAiProfile[] {
  return [
    { key: 'easy', name: 'Easy' },
    { key: 'medium', name: 'Medium' },
    { key: 'hard', name: 'Hard' },
    { key: 'hard_aggressive', name: 'Hard (Aggressive)' },
  ];
}

function defaultLuaAIs(): BarAiCatalogEntry[] {
  return [
    { shortName: 'RaptorsAI', name: 'RaptorsAI', desc: 'Raptor Defence', kind: 'lua' },
    { shortName: 'ScavengersAI', name: 'ScavengersAI', desc: 'Infinite Games', kind: 'lua' },
    { shortName: 'SimpleAI', name: 'SimpleAI', desc: 'EasyAI', kind: 'lua' },
    { shortName: 'SimpleDefenderAI', name: 'SimpleDefenderAI', desc: 'EasyAI', kind: 'lua' },
    { shortName: 'SimpleConstructorAI', name: 'SimpleConstructorAI', desc: 'EasyAI', kind: 'lua' },
  ];
}

function parseAiInfoLua(luaSource: string): Record<string, string> {
  const tokens = tokenizeLua(luaSource);
  const info: Record<string, string> = {};
  for (let i = 0; i < tokens.length; i += 1) {
    if (
      tokens[i]?.type === 'ident' &&
      tokens[i].value === 'return' &&
      tokens[i + 1]?.type === 'ident'
    ) {
      break;
    }
    if (
      tokens[i]?.type === 'ident' &&
      tokens[i + 1]?.type === 'punct' &&
      tokens[i + 1].value === '=' &&
      tokens[i + 2]?.type === 'punct' &&
      tokens[i + 2].value === '{'
    ) {
      const parser = new LuaTokenParser(tokens);
      parser.position = i + 2;
      const tbl = parser.parseTable();
      if (Array.isArray(tbl)) {
        for (const item of tbl) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
          const rec = item as Record<string, unknown>;
          if (typeof rec.key === 'string' && typeof rec.value === 'string') {
            info[rec.key] = rec.value;
          }
        }
      }
      break;
    }
  }
  return info;
}

function detectSkirmishAIs(
  barDataDir: string,
  engineVersion: string,
  engineDirOverride: string | undefined,
  barbProfiles: BarAiProfile[],
): BarAiCatalogEntry[] {
  const profiles = barbProfiles.length > 0 ? barbProfiles : defaultBarbProfiles();
  const candidates: string[] = [];
  if (engineDirOverride) {
    candidates.push(path.join(engineDirOverride, 'AI', 'Skirmish'));
    candidates.push(
      path.join(engineDirOverride, `recoil_${engineVersion}`, 'AI', 'Skirmish'),
    );
  }
  if (barDataDir) {
    candidates.push(
      path.join(barDataDir, 'engine', `recoil_${engineVersion}`, 'AI', 'Skirmish'),
    );
  }

  const byShortName = new Map<string, BarAiCatalogEntry>();
  for (const skirmishDir of candidates) {
    if (!fs.existsSync(skirmishDir)) continue;
    let aiDirs: fs.Dirent[];
    try {
      aiDirs = fs.readdirSync(skirmishDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const aiDir of aiDirs) {
      if (!aiDir.isDirectory()) continue;
      const shortName = aiDir.name;
      if (byShortName.has(shortName)) continue;

      const aiPath = path.join(skirmishDir, shortName);
      let version: string | undefined;
      let displayName = shortName;
      let desc = '';

      try {
        const versions = fs.readdirSync(aiPath, { withFileTypes: true }).filter((d) => d.isDirectory());
        if (versions.length > 0) {
          version = versions[0].name;
          const infoPath = path.join(aiPath, version, 'AIInfo.lua');
          if (fs.existsSync(infoPath)) {
            const parsed = parseAiInfoLua(fs.readFileSync(infoPath, 'utf8'));
            if (parsed.version) version = parsed.version;
            if (parsed.name) displayName = parsed.name;
            if (parsed.description) desc = parsed.description;
          }
        }
      } catch {
        // ignore unreadable AI dir
      }

      const entry: BarAiCatalogEntry = {
        shortName,
        name: shortName === 'BARb' ? 'BARbarian AI' : displayName,
        desc,
        kind: 'skirmish',
        ...(version ? { version } : {}),
        ...(shortName === 'BARb' ? { profiles } : {}),
      };
      byShortName.set(shortName, entry);
    }
    if (byShortName.size > 0) {
      break;
    }
  }

  if (!byShortName.has('BARb')) {
    byShortName.set('BARb', {
      shortName: 'BARb',
      name: 'BARbarian AI',
      desc: 'BAR standard skirmish AI',
      kind: 'skirmish',
      version: 'stable',
      profiles,
    });
  }
  if (!byShortName.has('NullAI')) {
    byShortName.set('NullAI', {
      shortName: 'NullAI',
      name: 'NullAI',
      desc: 'Passive test AI that does nothing',
      kind: 'skirmish',
      version: '0.1',
    });
  }

  return [...byShortName.values()].sort((a, b) => {
    if (a.shortName === 'BARb') return -1;
    if (b.shortName === 'BARb') return 1;
    if (a.shortName === 'NullAI') return 1;
    if (b.shortName === 'NullAI') return -1;
    return a.shortName.localeCompare(b.shortName);
  });
}

export function trimBarMapVersion(mapName: string): string {
  return mapName.trim().replace(/\s+v*[\d.]+$/i, '');
}

export function parseLuaLavaConfig(source: string): MapDefaultLavaConfig | null {
  try {
    const tokens = tokenizeLua(source);
    const start = tokens.findIndex((token, i) => token.value === '{' &&
      (tokens[i - 1]?.value === '=' || tokens[i - 1]?.value === 'return'));
    if (start < 0) return null;
    const parser = new LuaTokenParser(tokens);
    parser.position = start;
    const table = parser.parseTable();
    if (tokens[parser.position - 1]?.value !== '}' || Array.isArray(table)) return null;
    const numeric = (value: unknown, fallback: number) =>
      typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    const tideRhythm = [];
    if (Array.isArray(table.tideRhythm)) {
      for (const row of table.tideRhythm) {
        if (!Array.isArray(row) || row.length !== 3 || !row.every(Number.isFinite)) continue;
        const [targetLevel, speed, dwellSeconds] = row;
        if (speed > 0 && dwellSeconds >= 0) tideRhythm.push({ targetLevel, speed, dwellSeconds });
      }
    }
    if (!tideRhythm.length) tideRhythm.push({
      targetLevel: lavaDefaults.DEFAULT_STATIC_LAVA_LEVEL, speed: lavaDefaults.DEFAULT_STATIC_LAVA_SPEED,
      dwellSeconds: lavaDefaults.DEFAULT_STATIC_LAVA_DWELL,
    });
    return {
      source: 'sdp', initialLevel: numeric(table.level, 1), initialGrow: numeric(table.grow, 7.5),
      damagePerSecond: numeric(table.damage, 100), tideRhythm,
    };
  } catch {
    return null;
  }
}

function waterOptions(): ModOptionSchema[] {
  function option(key: keyof typeof lavaDefaults, name: string, type: ModOptionType,
    extra: Partial<ModOptionSchema> = {}): ModOptionSchema {
    return { key, name, desc: name, section: 'options_extra', type, def: lavaDefaults[key], ...extra };
  }
  const levels = { min: 0, max: 10000, step: 1 };
  const dwell = { min: 1, max: 30000, step: 1 };
  const item = (key: string, name: string) => ({ key, name, desc: name });
  return [
    option('map_waterlevel', 'Water level', 'number', { ...levels, min: -10000 }),
    option('map_waterislava', 'Water is lava', 'bool'),
    option('map_lavatiderhythm', 'Lava tides', 'list', {
      items: [item('default', 'Map default'), item('enabled', 'Custom'), item('disabled', 'Disabled')],
    }),
    option('map_lavatidemode', 'Starting tide', 'list', {
      items: [item('lavastartlow', 'Low'), item('lavastarthigh', 'High')],
    }),
    option('map_lavahighlevel', 'High tide level', 'number', levels),
    option('map_lavahighdwell', 'High tide duration (seconds)', 'number', dwell),
    option('map_lavalowlevel', 'Low tide level', 'number', levels),
    option('map_lavalowdwell', 'Low tide duration (seconds)', 'number', dwell),
    option('map_tweaklava', 'Custom lava schedule', 'string', { hidden: true }),
    option('disablemapdamage', 'Disable map deformation', 'bool'),
  ];
}

function buildFallbackCatalog(
  gameType: string,
  engineVersion: string,
  skirmishAIs: BarAiCatalogEntry[],
): BarModOptionsCatalog {
  const sections: ModOptionSection[] = [
    { key: 'options_main', name: 'Main', desc: 'Core game options', weight: 7 },
    { key: 'options_gamemodes', name: 'GameModes', desc: 'Alternative game modes', weight: 6 },
    { key: 'options_raptors', name: 'Raptors', desc: 'Raptor Defence options', weight: 5 },
    { key: 'options_scavengers', name: 'Scavengers', desc: 'Scavengers Invasion options', weight: 4 },
    { key: 'options_extra', name: 'Extras', desc: 'Gameplay tweaks and multipliers', weight: 3 },
    { key: 'options_experimental', name: 'Experimental', desc: 'Experimental features', weight: 2 },
    { key: 'options_cheats', name: 'Cheats', desc: 'Sandbox, tweaks, and debug options', weight: 1 },
  ];

  const options: ModOptionSchema[] = [
    {
      key: 'startmetal',
      name: 'Starting Metal',
      desc: 'Determines amount of metal and metal storage that each player will start with',
      section: 'options_main',
      type: 'number',
      def: 1000,
      min: 0,
      max: 10000,
      step: 100,
    },
    {
      key: 'startenergy',
      name: 'Starting Energy',
      desc: 'Determines amount of energy and energy storage that each player will start with',
      section: 'options_main',
      type: 'number',
      def: 1000,
      min: 0,
      max: 10000,
      step: 100,
    },
    {
      key: 'maxunits',
      name: 'Max Units Per Player',
      desc: 'Maximum units allowed per player',
      section: 'options_main',
      type: 'number',
      def: 2000,
      min: 500,
      max: 32000,
      step: 1,
    },
    {
      key: 'deathmode',
      name: 'Game End Mode',
      desc: 'What it takes to eliminate a team',
      section: 'options_main',
      type: 'list',
      def: 'com',
      items: [
        { key: 'neverend', name: 'Never ending', desc: 'Teams are never eliminated' },
        { key: 'com', name: 'Kill all enemy Commanders', desc: 'When a team has no Commanders left, it loses' },
        { key: 'builders', name: 'Kill all Builders', desc: 'When a team has no builders left, it loses' },
        { key: 'killall', name: 'Kill everything', desc: 'Every last unit must be eliminated' },
      ],
    },
    {
      key: 'norushtimer',
      name: 'No Rush Time [minutes]',
      desc: 'Prevents leaving startboxes until timer expires',
      section: 'options_main',
      type: 'number',
      def: 0,
      min: 0,
      max: 60,
      step: 1,
    },
    {
      key: 'coop',
      name: 'Co-op Mode',
      desc: 'Allows multiple players to share control of the same team',
      section: 'options_gamemodes',
      type: 'bool',
      def: false,
    },
    {
      key: 'raptor_difficulty',
      name: 'Raptors Difficulty',
      desc: 'Difficulty level for Raptors AI',
      section: 'options_raptors',
      type: 'list',
      def: 'normal',
      items: [
        { key: 'veryeasy', name: 'Very Easy', desc: 'Very Easy' },
        { key: 'easy', name: 'Easy', desc: 'Easy' },
        { key: 'normal', name: 'Normal', desc: 'Normal' },
        { key: 'hard', name: 'Hard', desc: 'Hard' },
        { key: 'veryhard', name: 'Very Hard', desc: 'Very Hard' },
        { key: 'epic', name: 'Epic', desc: 'Epic' },
      ],
    },
    {
      key: 'raptor_graceperiodmult',
      name: 'Raptors Grace Period Multiplier',
      desc: 'Multiplier for initial grace period before Raptor waves',
      section: 'options_raptors',
      type: 'number',
      def: 1,
      min: 0.25,
      max: 4,
      step: 0.25,
    },
    {
      key: 'scav_difficulty',
      name: 'Scavengers Difficulty',
      desc: 'Difficulty level for Scavengers AI',
      section: 'options_scavengers',
      type: 'list',
      def: 'normal',
      items: [
        { key: 'veryeasy', name: 'Very Easy', desc: 'Very Easy' },
        { key: 'easy', name: 'Easy', desc: 'Easy' },
        { key: 'normal', name: 'Normal', desc: 'Normal' },
        { key: 'hard', name: 'Hard', desc: 'Hard' },
        { key: 'veryhard', name: 'Very Hard', desc: 'Very Hard' },
        { key: 'epic', name: 'Epic', desc: 'Epic' },
      ],
    },
    {
      key: 'scav_graceperiodmult',
      name: 'Scavengers Grace Period Multiplier',
      desc: 'Multiplier for initial grace period before Scavenger waves',
      section: 'options_scavengers',
      type: 'number',
      def: 1,
      min: 0.25,
      max: 4,
      step: 0.25,
    },
    {
      key: 'multiplier_resourceincome',
      name: 'Resource Income Multiplier',
      desc: 'Multiplies both metal and energy income',
      section: 'options_extra',
      type: 'number',
      def: 1,
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    {
      key: 'multiplier_metalextraction',
      name: 'Metal Extraction Multiplier',
      desc: 'Multiplies metal extractor output',
      section: 'options_extra',
      type: 'number',
      def: 1,
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    {
      key: 'multiplier_energyproduction',
      name: 'Energy Production Multiplier',
      desc: 'Multiplies energy producer output',
      section: 'options_extra',
      type: 'number',
      def: 1,
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    {
      key: 'multiplier_buildpower',
      name: 'Buildpower Multiplier',
      desc: 'Multiplies builder and factory buildpower',
      section: 'options_extra',
      type: 'number',
      def: 1,
      min: 0.1,
      max: 10,
      step: 0.1,
    },
    {
      key: 'experimentalextraunits',
      name: 'Extra Units',
      desc: 'Enables extra units pack',
      section: 'options_experimental',
      type: 'bool',
      def: false,
    },
    {
      key: 'experimentallegionfaction',
      name: 'Legion Faction',
      desc: 'Enables the experimental Legion faction',
      section: 'options_experimental',
      type: 'bool',
      def: false,
    },
    {
      key: 'tweakunits',
      name: 'Tweak Units',
      desc: 'A base64 encoded lua table of unit parameters to change.',
      hint: 'Input must be base64',
      section: 'options_cheats',
      type: 'string',
      def: '',
    },
    {
      key: 'tweakdefs',
      name: 'Tweak Defs',
      desc: 'A base64 encoded snippet of code that modifies game definitions.',
      hint: 'Input must be base64',
      section: 'options_cheats',
      type: 'string',
      def: '',
    },
  ];

  return {
    gameType,
    engineVersion,
    source: 'fallback',
    sections: sortModOptionSections(sections),
    options: [...options, ...waterOptions()],
    luaAIs: defaultLuaAIs(),
    skirmishAIs,
  };
}

function defaultBarDataDir(): string {
  if (process.env.BAR_DATA_DIR) {
    return process.env.BAR_DATA_DIR;
  }
  const flatpakDir = path.join(
    os.homedir(),
    '.var',
    'app',
    'info.beyondallreason.bar',
    'data',
  );
  if (fs.existsSync(flatpakDir)) {
    return flatpakDir;
  }
  const nativeDir = path.join(os.homedir(), '.local', 'share', 'Beyond All Reason');
  if (fs.existsSync(nativeDir)) {
    return nativeDir;
  }
  return flatpakDir;
}

function defaultAssetCacheDir(): string {
  if (process.env.WITHIN_REASON_CACHE_DIR?.trim()) {
    return process.env.WITHIN_REASON_CACHE_DIR.trim();
  }
  if (process.env.BAR_RESUME_CACHE_DIR?.trim()) {
    return process.env.BAR_RESUME_CACHE_DIR.trim();
  }
  return path.join(os.homedir(), '.within-reason', 'data');
}

export interface ModOptionsCatalogServiceOptions {
  barDataDir?: string;
  assetCacheDir?: string;
  engineDir?: string;
}

export class ModOptionsCatalogService {
  private readonly barDataDir: string;
  private readonly assetCacheDir: string;
  private readonly engineDir?: string;
  private readonly cache = new Map<string, BarModOptionsCatalog>();

  constructor(options?: ModOptionsCatalogServiceOptions) {
    this.barDataDir = options?.barDataDir ?? defaultBarDataDir();
    this.assetCacheDir = options?.assetCacheDir ?? defaultAssetCacheDir();
    this.engineDir = options?.engineDir ?? process.env.BAR_ENGINE_DIR;
  }

  private getSearchDirs(): string[] {
    const seen = new Set<string>();
    const dirs: string[] = [];
    for (const dir of [this.barDataDir, this.assetCacheDir]) {
      if (dir && !seen.has(dir)) {
        seen.add(dir);
        dirs.push(dir);
      }
    }
    return dirs;
  }

  resolveDefaultRapidPackage() {
    return resolveLatestBarRapidVersion(this.getSearchDirs());
  }

  resolveDefaultGameAndEngine(): { engineVersion: string; gameType: string } {
    const engineVersion = detectInstalledEngineVersion(this.barDataDir, this.engineDir);
    const rapid = this.resolveDefaultRapidPackage();
    return {
      engineVersion,
      gameType: rapid?.gameType ?? DEFAULT_GAME_TYPE,
    };
  }

  // The base game in the start script must match both LuaUI and LuaRules.
  // Never substitute a different Rapid version for a missing dependency.
  readQuickStartConfig(gameType: string): string | null {
    const rapid = resolveRapidByGameType(this.getSearchDirs(), gameType);
    return rapid && readFileFromSdp(rapid.rootDir, rapid.md5, 'luarules/configs/quick_start_build_defs.lua');
  }

  // Index once per installed package, never cache arbitrary names from HTTP requests.
  private lavaPackage = '';
  private lavaMaps = new Map<string, MapDefaultLavaConfig>();

  getMapDefaultLavaConfig(mapName: string, requestedGameType?: string): MapDefaultLavaConfig | null {
    const dirs = this.getSearchDirs();
    const rapid = (requestedGameType && resolveRapidByGameType(dirs, requestedGameType))
      || resolveLatestBarRapidVersion(dirs);
    if (!rapid) return null;
    if (this.lavaPackage !== rapid.md5) {
      this.lavaMaps.clear();
      const entries = parseSdpEntries(rapid.rootDir, rapid.md5);
      if (!entries) return null;
      for (const entry of entries) {
        const match = /^common\/configs\/lavamaps\/([^/]+)\.lua$/i.exec(entry.name);
        if (!match) continue;
        const config = parseLuaLavaConfig(readPoolFile(rapid.rootDir, entry) ?? '');
        if (config) this.lavaMaps.set(match[1].toLowerCase(), config);
      }
      this.lavaPackage = rapid.md5;
    }
    const name = mapName.trim().toLowerCase();
    return this.lavaMaps.get(name) ?? this.lavaMaps.get(trimBarMapVersion(name)) ?? null;
  }

  getCatalog(requestedGameType?: string): BarModOptionsCatalog {
    const cleanRequested = requestedGameType?.trim() || undefined;
    const searchDirs = this.getSearchDirs();
    const resolved = cleanRequested
      ? resolveRapidByGameType(searchDirs, cleanRequested)
      : resolveLatestBarRapidVersion(searchDirs);

    const engineVersion = detectInstalledEngineVersion(this.barDataDir, this.engineDir);
    const gameType = cleanRequested ?? resolved?.gameType ?? DEFAULT_GAME_TYPE;

    const cached = this.cache.get(gameType);
    if (cached) {
      return cached;
    }

    let catalog: BarModOptionsCatalog | null = null;
    if (resolved) {
      const modOptionsLua = readFileFromSdp(resolved.rootDir, resolved.md5, 'modoptions.lua');
      if (modOptionsLua) {
        const { sections, options } = parseLuaModOptions(modOptionsLua);
        if (options.length > 0) {
          const luaAiSource = readFileFromSdp(resolved.rootDir, resolved.md5, 'luaai.lua');
          const parsedLuaAIs = luaAiSource ? parseLuaAiList(luaAiSource) : [];
          const barbProfiles = listBarbProfilesFromSdp(resolved.rootDir, resolved.md5);
          const skirmishAIs = detectSkirmishAIs(
            this.barDataDir,
            engineVersion,
            this.engineDir,
            barbProfiles,
          );
          catalog = {
            gameType,
            engineVersion,
            source: 'sdp',
            sections,
            options,
            luaAIs: parsedLuaAIs.length > 0 ? parsedLuaAIs : defaultLuaAIs(),
            skirmishAIs,
          };
        }
      }
    }

    if (!catalog) {
      const skirmishAIs = detectSkirmishAIs(
        this.barDataDir,
        engineVersion,
        this.engineDir,
        defaultBarbProfiles(),
      );
      catalog = buildFallbackCatalog(gameType, engineVersion, skirmishAIs);
    }

    this.cache.set(gameType, catalog);
    return catalog;
  }
}
