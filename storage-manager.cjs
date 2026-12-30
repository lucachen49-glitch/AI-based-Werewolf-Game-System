'use strict';

const nodePath = typeof require === 'function' ? require('node:path') : null;

const PROTECTED_KINDS = new Set(['original', 'transcript', 'approved_audio', 'approved_video', 'running', 'shared_cache', 'symlink']);

function normalized(value) {
  return String(value || '').replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
}

function inside(root, candidate) {
  const base = normalized(root);
  const item = normalized(candidate);
  return item === base || item.startsWith(base + '/');
}

function planCleanup({ root, entries = [], olderThanDays = 14, now = Date.now(), apply = false } = {}) {
  if (!root) throw new Error('缺少存储根目录');
  const reclaimable = [], protectedRows = [], issues = [];
  for (const item of entries) {
    const row = { ...item, bytes: Number(item.bytes) || 0 };
    if (!inside(root, row.path)) {
      row.reason = '目录外路径';
      protectedRows.push(row);
      issues.push({ kind: 'outside_root', path: row.path });
      continue;
    }
    const oldEnough = Number(row.ageDays) >= Number(olderThanDays);
    if (PROTECTED_KINDS.has(row.kind) || row.shared || row.running || row.symlink) {
      row.reason = row.kind || '受保护项';
      protectedRows.push(row);
      continue;
    }
    if (oldEnough) reclaimable.push(row);
  }
  return { root, apply: apply === true, olderThanDays, generatedAt: new Date(now).toISOString(), reclaimable, protected: protectedRows, issues, estimatedReleaseBytes: reclaimable.reduce((sum, row) => sum + row.bytes, 0) };
}

function validateCleanupPlan(report = {}) {
  const issues = [];
  if (report.apply) issues.push({ kind: 'apply_requires_confirmation' });
  for (const row of report.reclaimable || []) {
    if (PROTECTED_KINDS.has(row.kind) || row.running || row.shared || row.symlink) issues.push({ kind: 'protected_reclaimable', path: row.path });
    if (!inside(report.root, row.path)) issues.push({ kind: 'outside_root', path: row.path });
  }
  return issues;
}

function resolveStorageConfig({ materialRoot, legacyRoot = null, audioRoot = null, ocrRoot = null, outputRoot = null } = {}) {
  if (!materialRoot) throw new Error('必须配置素材根目录');
  const roots = { materialRoot, legacyRoot, audioRoot, ocrRoot, outputRoot };
  return Object.fromEntries(Object.entries(roots).filter(([, value]) => value).map(([key, value]) => [key, nodePath ? nodePath.normalize(value) : String(value).replaceAll('\\', '/').replace(/\/+$/, '')]));
}

function inventorySummary(entries = []) {
  const byKind = {};
  let bytes = 0;
  for (const row of entries) {
    const size = Number(row.bytes) || 0;
    bytes += size;
    byKind[row.kind || 'unknown'] = (byKind[row.kind || 'unknown'] || 0) + size;
  }
  return { bytes, byKind, references: entries.filter((row) => row.references?.length).map((row) => ({ path: row.path, references: row.references })) };
}

const storageManagerApi = { PROTECTED_KINDS, planCleanup, validateCleanupPlan, resolveStorageConfig, inventorySummary };
if (typeof module === 'object' && module.exports) module.exports = storageManagerApi;
else globalThis.NightfallStorage = storageManagerApi;
