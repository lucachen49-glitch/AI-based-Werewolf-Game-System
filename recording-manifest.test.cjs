const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  EVENT_SCHEMA_VERSION,
  eventFingerprint,
  recordingManifest,
  isPublishableRecording,
} = require('./recording-manifest.cjs');

test('录制事件指纹包含文本、时间、票型和人物稳定标识，字段顺序不影响结果', () => {
  const a = eventFingerprint({
    id: 'e1',
    text: '3号改票',
    startedMs: 10,
    endedMs: 20,
    eventKind: 'dialogue',
    characterId: 'cast-3',
    target: 2,
  });
  const b = eventFingerprint({
    target: 2,
    characterId: 'cast-3',
    endedMs: 20,
    startedMs: 10,
    text: '3号改票',
    eventKind: 'dialogue',
    id: 'e1',
  });
  assert.equal(a, b);
  assert.notEqual(a, eventFingerprint({ id: 'e1', text: '3号投票', startedMs: 10, endedMs: 20 }));
});

test('saving 录像不会被标记为可发布，ready 且 complete 才能进入发布链', () => {
  assert.equal(isPublishableRecording({ status: 'saving', complete: true }), false);
  assert.equal(isPublishableRecording({ status: 'failed', complete: true }), false);
  assert.equal(isPublishableRecording({ status: 'ready', complete: false }), false);
  assert.equal(isPublishableRecording({ status: 'ready', complete: true }), false);
  assert.equal(isPublishableRecording({status:'ready',complete:true,publishable:true,releaseReady:false}),false);
  assert.equal(isPublishableRecording({status:'ready',complete:true,releaseReady:true,machineChecked:true,humanReviewed:true}), true);
});

test('录制清单保留事件顺序和指纹，状态写入清单版本', () => {
  const manifest = recordingManifest(
    { id: 'r1', status: 'ready', complete: true, perspective: 'god' },
    [
      { id: 'b', sequence: 2, startedMs: 20, endedMs: 30, text: '后' },
      { id: 'a', sequence: 1, startedMs: 10, endedMs: 20, text: '先', audioMode: 'caption_only' },
    ],
  );
  assert.equal(manifest.schemaVersion, EVENT_SCHEMA_VERSION);
  assert.equal(manifest.complete, true);
  assert.deepEqual(
    manifest.entries.map((entry) => entry.id),
    ['a', 'b'],
  );
  assert.equal(manifest.entries[0].audioMode, 'caption_only');
  assert.match(manifest.entries[0].eventFingerprint, /^[a-f0-9]{64}$/);
});

test('录制清单保留平台、内容模式和来源版本，供剪辑端继续追踪', () => {
  const manifest = recordingManifest({
    id: 'r-content',
    status: 'recording',
    complete: false,
    contentSpec: {
      target_platform: 'xhs',
      content_mode: 'highlights',
      source_version: 'g2-v1',
    },
  });
  assert.deepEqual(manifest.contentSpec, {
    target_platform: 'xhs',
    content_mode: 'highlights',
    source_version: 'g2-v1',
    frame_version: 'v1',
    caption_version: 'v1',
    title_version: 'v1',
    review_status: 'pending',
  });
});
