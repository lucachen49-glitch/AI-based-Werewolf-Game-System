'use strict';

const DEFAULT_STEPS = ['import', 'voice', 'captions', 'topic', 'render', 'review', 'publish'];
const runLocks = new Map();

function copy(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function createProject({ gameId, recordingId = null, target_platform = null, content_mode = 'episode', steps = DEFAULT_STEPS } = {}) {
  const rows = {};
  for (const step of steps) rows[step] = { status: 'pending', inputFingerprint: null, evidence: [], error: '', charged: false, updatedAt: null };
  return {
    schemaVersion: 1,
    gameId: gameId || null,
    recordingId,
    target_platform,
    content_mode,
    createdAt: new Date().toISOString(),
    updatedAt: null,
    steps: rows,
    manualReview: { status: 'pending', evidence: [], notes: [] },
    release: { status: 'blocked', reasons: ['机器检查尚未完成', '人工复核尚未完成'] },
  };
}

function recordStep(project, step, result = {}) {
  const next = copy(project);
  if (!next.steps?.[step]) throw new Error('未知制作步骤: ' + step);
  const row = next.steps[step];
  row.status = ['passed', 'failed', 'running', 'pending', 'skipped'].includes(result.status) ? result.status : 'pending';
  if (result.inputFingerprint !== undefined) row.inputFingerprint = result.inputFingerprint;
  if (result.evidence !== undefined) row.evidence = Array.isArray(result.evidence) ? copy(result.evidence) : [copy(result.evidence)];
  if (result.error !== undefined) row.error = String(result.error || '');
  if (result.charged !== undefined) row.charged = result.charged === true;
  row.updatedAt = new Date().toISOString();
  next.updatedAt = row.updatedAt;
  next.release = summarizeRelease(next);
  return next;
}

function summarizeRelease(project) {
  const machine = Object.entries(project.steps || {});
  const failed = machine.filter(([, row]) => row.status === 'failed').map(([step, row]) => step + ': ' + (row.error || '失败'));
  const pending = machine.filter(([, row]) => !['passed', 'skipped'].includes(row.status)).map(([step]) => step);
  const manual = project.manualReview?.status !== 'passed';
  const reasons = [...failed, ...pending.map((step) => step + ' 未完成')];
  if (manual) reasons.push('人工复核尚未完成');
  return { status: reasons.length ? 'blocked' : 'ready', reasons };
}

function resumeProject(project, inputFingerprints = {}) {
  const next = copy(project);
  const rerun = [];
  for (const [step, row] of Object.entries(next.steps || {})) {
    const changed = Object.prototype.hasOwnProperty.call(inputFingerprints, step) && row.inputFingerprint !== inputFingerprints[step];
    if (row.status === 'failed' || changed) {
      row.status = 'pending';
      row.error = '';
      rerun.push(step);
    }
  }
  next.updatedAt = new Date().toISOString();
  next.release = summarizeRelease(next);
  return { project: next, rerun };
}

function acquireRunLock(gameId, owner) {
  const key = String(gameId || '');
  if (!key || !owner || runLocks.has(key)) return false;
  runLocks.set(key, String(owner));
  return true;
}

function releaseRunLock(gameId, owner) {
  const key = String(gameId || '');
  if (runLocks.get(key) !== String(owner)) return false;
  runLocks.delete(key);
  return true;
}

function statusPanels(project) {
  const machine = Object.values(project.steps || {});
  return {
    machine: machine.every((row) => ['passed', 'skipped'].includes(row.status)) ? 'passed' : machine.some((row) => row.status === 'failed') ? 'failed' : 'pending',
    manual: project.manualReview?.status || 'pending',
    publish: project.release?.status || summarizeRelease(project).status,
  };
}

const productionManagementApi = { DEFAULT_STEPS, createProject, recordStep, resumeProject, acquireRunLock, releaseRunLock, summarizeRelease, statusPanels };
if (typeof module === 'object' && module.exports) module.exports = productionManagementApi;
else globalThis.NightfallProduction = productionManagementApi;
