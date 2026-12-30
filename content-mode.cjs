'use strict';

const PLATFORMS = new Set(['douyin', 'xhs', 'bili']);
const MODES = new Set(['full_game', 'highlights', 'short_clip']);

function normalizeContentSpec(input = {}) {
  const target_platform = String(input.target_platform || '').trim();
  const content_mode = String(input.content_mode || '').trim();
  if (!PLATFORMS.has(target_platform)) throw new Error(`未知 target_platform: ${target_platform}`);
  if (!MODES.has(content_mode)) throw new Error(`未知 content_mode: ${content_mode}`);
  const source_version = String(input.source_version || '').trim();
  if (!source_version) throw new Error('source_version 不能为空');
  return {
    target_platform,
    content_mode,
    source_version,
    frame_version: String(input.frame_version || 'v1'),
    caption_version: String(input.caption_version || 'v1'),
    title_version: String(input.title_version || 'v1'),
    review_status: String(input.review_status || 'pending'),
  };
}

function canReuseArtifact(artifact = {}, spec = {}) {
  try {
    const target = normalizeContentSpec(spec);
    return artifact.target_platform === target.target_platform && artifact.content_mode === target.content_mode && artifact.source_version === target.source_version && artifact.frame_version === target.frame_version && artifact.caption_version === target.caption_version && artifact.title_version === target.title_version && artifact.review_status === 'approved';
  } catch {
    return false;
  }
}

module.exports = { PLATFORMS, MODES, normalizeContentSpec, canReuseArtifact };
