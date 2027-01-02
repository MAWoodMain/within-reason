'use strict';
const fs = require('node:fs');

function clampBounds(bounds, workArea, minWidth = 840, minHeight = 600) {
  const maxWidth = Math.max(1, Math.floor(workArea.width));
  const maxHeight = Math.max(1, Math.floor(workArea.height));
  const width = Math.min(maxWidth, Math.max(Math.min(minWidth, maxWidth), Math.round(bounds.width)));
  const height = Math.min(maxHeight, Math.max(Math.min(minHeight, maxHeight), Math.round(bounds.height)));
  const minX = Math.floor(workArea.x);
  const minY = Math.floor(workArea.y);
  const maxX = minX + maxWidth - width;
  const maxY = minY + maxHeight - height;
  const x = Math.min(maxX, Math.max(minX, Math.round(bounds.x)));
  const y = Math.min(maxY, Math.max(minY, Math.round(bounds.y)));
  return { x, y, width, height };
}

function loadWindowState(filePath, getWorkArea, defaults = {}) {
  const width = defaults.width || 1360;
  const height = defaults.height || 880;
  const minWidth = defaults.minWidth || 840;
  const minHeight = defaults.minHeight || 600;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!raw || typeof raw !== 'object') return { width, height, maximized: false };
    const maximized = Boolean(raw.maximized);
    if (![raw.x, raw.y, raw.width, raw.height].every(Number.isFinite) || raw.width <= 0 || raw.height <= 0) {
      return { width, height, maximized };
    }
    const rect = { x: Math.round(raw.x), y: Math.round(raw.y), width: Math.round(raw.width), height: Math.round(raw.height) };
    const workArea = getWorkArea(rect);
    if (!workArea || ![workArea.x, workArea.y, workArea.width, workArea.height].every(Number.isFinite) ||
        workArea.width <= 0 || workArea.height <= 0) {
      return { width, height, maximized };
    }
    return { ...clampBounds(rect, workArea, minWidth, minHeight), maximized };
  } catch {
    return { width, height, maximized: false };
  }
}

function saveWindowState(filePath, state) {
  if (!state || ![state.x, state.y, state.width, state.height].every(Number.isFinite)) return;
  const payload = {
    x: Math.round(state.x),
    y: Math.round(state.y),
    width: Math.round(state.width),
    height: Math.round(state.height),
    maximized: Boolean(state.maximized),
  };
  try {
    fs.writeFileSync(filePath, JSON.stringify(payload), { mode: 0o600 });
  } catch { /* Ignore transient filesystem errors when persisting window geometry. */ }
}

module.exports = { clampBounds, loadWindowState, saveWindowState };
