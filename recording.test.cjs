'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createServer } = require('./server.cjs');
const { run, inspect } = require('./video-media.cjs');
const { recordingLatestPlayback, recordingStatusForJobs } = require('./recording.js');

test('录像库只删除对应录像、片段及台词，拒绝操作录制中、合成中和跨站请求', async (t) => {
  let resume;
  const gate = new Promise((resolve) => {
    resume = resolve;
  });
  const { root, base, request, wait } = await setup(t, {
    transcode: async (source, target) => {
      await gate;
      await fs.copyFile(source, target);
    },
  });
  t.after(resume);
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 12 });
  const { data: other } = await request('/api/recordings', 'POST', { roomSize: 12 });
  const prefix = '/api/recordings/' + job.id;
  assert.equal((await request(prefix, 'DELETE')).response.status, 409);
  await request(prefix + '/chunks/0', 'PUT', Buffer.from('active'));
  await request(prefix + '/finish', 'POST', { complete: true, expected: 1 });
  assert.equal((await request(prefix, 'DELETE')).response.status, 409);
  resume();
  await wait(job.id, 'ready');
  assert.equal(
    (await fetch(base + prefix, { method: 'DELETE', headers: { Origin: 'http://example.com' } }))
      .status,
    403,
  );
  const folder = path.join(root, job.id);
  await fs.writeFile(path.join(folder, 'transcript.json'), '{}');
  await fs.writeFile(path.join(folder, '000000003.chunk.part'), 'part');
  await fs.writeFile(path.join(root, job.filename + '.part.mp4'), 'part');
  await fs.writeFile(path.join(folder, 'keep.txt'), 'user file');
  assert.equal((await request(prefix, 'DELETE')).response.status, 409);
  assert.equal(await fs.readFile(path.join(root, job.filename), 'utf8'), 'active');
  await fs.unlink(path.join(folder, 'keep.txt'));
  const row = (await request('/api/recordings?library=1')).data.recordings.find(
    (j) => j.id === job.id,
  );
  assert.equal(row.canDelete, true);
  assert.ok(row.bytes > 6);
  const result = await request(prefix, 'DELETE');
  assert.equal(result.data.deleted, true);
  assert.equal(result.data.bytes, row.bytes);
  assert.deepEqual(await fs.readdir(root), [other.id]);
  assert.equal(
    (await request(prefix + '/transcript', 'PUT', { entries: [] })).response.status,
    404,
  );
  assert.equal((await request(prefix, 'GET')).response.status, 404);
  assert.equal((await request(prefix, 'DELETE')).response.status, 404);
});

test('十人历史录像文件缺失仍可清理，拒绝删除名称冒用其他编号的录像', async (t) => {
  const { root, request } = await setup(t);
  const id = '10000000-0000-4000-8000-000000000001';
  const wrong = '10000000-0000-4000-8000-000000000002';
  const filename = 'nightfall-2026-12-12T07-16-37-274-10-' + id;
  for (const entry of [id, wrong]) {
    await fs.mkdir(path.join(root, entry));
    await fs.writeFile(
      path.join(root, entry, 'recording.json'),
      JSON.stringify({
        id: entry,
        filename,
        roomSize: 10,
        createdAt: new Date().toISOString(),
        status: 'ready',
        chunks: 1,
      }),
    );
  }
  const { recordings } = (await request('/api/recordings?library=1')).data;
  assert.equal(recordings.length, 1);
  assert.equal(recordings[0].status, 'missing');
  assert.equal(recordings[0].url, null);
  assert.equal((await request('/api/recordings/' + wrong, 'DELETE')).response.status, 404);
  assert.equal((await request('/api/recordings/' + id, 'DELETE')).response.status, 200);
  assert.deepEqual(await fs.readdir(root), [wrong]);
});

async function setup(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nightfall-recording-'));
  const server = createServer({ recoverVideoJobs: false, recordingOptions: { root, ...options } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  async function request(url, method = 'GET', body) {
    const headers = { Origin: base };
    if (body !== undefined && !(body instanceof Buffer)) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    }
    const response = await fetch(base + url, { method, headers, body });
    return { response, data: await response.json() };
  }
  async function wait(id, status) {
    for (let i = 0; i < 300; i++) {
      const { data } = await request('/api/recordings/' + id);
      if (data.status === status) return data;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw Error('录像未到达状态 ' + status);
  }
  return { root, server, request, wait, base };
}

test('录制片段按顺序写入，重复上传去重，合成失败后保留原始录像并可重试', async (t) => {
  let attempts = 0;
  const { request, wait, root, base } = await setup(t, {
    transcode: async (source, target) => {
      attempts++;
      if (attempts === 1) throw Error('测试合成失败');
      await fs.copyFile(source, target);
    },
  });
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 6 });
  const prefix = '/api/recordings/' + job.id;
  assert.equal((await request(prefix + '/chunks/1', 'PUT', Buffer.from('b'))).response.status, 409);
  await request(prefix + '/chunks/0', 'PUT', Buffer.from('a'));
  await request(prefix + '/chunks/0', 'PUT', Buffer.from('different'));
  await request(prefix + '/chunks/1', 'PUT', Buffer.from('b'));
  await request(prefix + '/finish', 'POST', { complete: true, expected: 2 });
  const failed = await wait(job.id, 'failed');
  assert.equal(failed.complete, true);
  assert.equal(await (await fetch(base + failed.rawUrl)).text(), 'ab');
  await request(prefix + '/retry', 'POST', {});
  const ready = await wait(job.id, 'ready');
  assert.equal(await fs.readFile(path.join(root, ready.filename), 'utf8'), 'ab');
  assert.equal((await fetch(base + prefix + '/media/webm')).status, 404);
  assert.equal(
    (await fetch(base + prefix + '/media/mp4', { headers: { Origin: 'http://example.com' } }))
      .status,
    403,
  );
});

test('录制创建与台词导出贯通 target_platform、content_mode 和来源版本', async (t) => {
  const { request } = await setup(t);
  const { data: job } = await request('/api/recordings', 'POST', {
    roomSize: 12,
    edition: 'zodiac',
    perspective: 'god',
    gameId: 'g2',
    target_platform: 'xhs',
    content_mode: 'highlights',
    source_version: 'g2-v1',
  });
  assert.equal(job.target_platform, 'xhs');
  assert.equal(job.content_mode, 'highlights');
  assert.equal(job.source_version, 'g2-v1');
  const { data: transcript } = await request('/api/recordings/' + job.id + '/transcript');
  assert.equal(transcript.manifest.contentSpec.target_platform, 'xhs');
  assert.equal(transcript.manifest.contentSpec.content_mode, 'highlights');
});

test('录制拒绝未知平台或内容模式，避免把过期包装混入清单', async (t) => {
  const { request } = await setup(t);
  const result = await request('/api/recordings', 'POST', {
    roomSize: 6,
    target_platform: 'unknown',
    content_mode: 'highlights',
    source_version: 'g2-v1',
  });
  assert.equal(result.response.status, 400);
  assert.match(result.data.error.message, /target_platform/);
});

test('合成恢复发现旧 WebM 少了分片时按完整分片重建', async (t) => {
  const { request, wait, root } = await setup(t, {
    transcode: (source, target) => fs.copyFile(source, target),
  });
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 6 });
  const prefix = '/api/recordings/' + job.id;
  assert.equal(
    (await request(prefix + '/chunks/0', 'PUT', Buffer.from('first'))).response.status,
    200,
  );
  await fs.writeFile(path.join(root, job.id, job.filename.replace(/\.mp4$/, '.webm')), 'first');
  assert.equal(
    (await request(prefix + '/chunks/1', 'PUT', Buffer.from('late'))).response.status,
    200,
  );
  await request(prefix + '/finish', 'POST', { complete: false, expected: 2 });
  const ready = await wait(job.id, 'ready');
  assert.equal(ready.chunks, 2);
  assert.equal(await fs.readFile(path.join(root, ready.filename), 'utf8'), 'firstlate');
});

test('录制达到总字节上限时返回 507 并保留已收到的片段', async (t) => {
  const { request, wait, base } = await setup(t, {
    maxTotalBytes: 3,
    minFreeBytes: 0,
    freeBytes: async () => null,
    transcode: async () => {
      throw Error('保留原始测试录像');
    },
  });
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 6 });
  const prefix = '/api/recordings/' + job.id;
  assert.equal(
    (await request(prefix + '/chunks/0', 'PUT', Buffer.from('ab'))).response.status,
    200,
  );
  const rejected = await request(prefix + '/chunks/1', 'PUT', Buffer.from('cd'));
  assert.equal(rejected.response.status, 507);
  assert.match(rejected.data.error.message, /上限/);
  const saved = await wait(job.id, 'failed');
  assert.equal(saved.chunks, 1);
  assert.equal(await (await fetch(base + saved.rawUrl)).text(), 'ab');
});

test('剩余磁盘空间不足时开录与分片上传均返回 507', async (t) => {
  let available = 9;
  const { request, wait } = await setup(t, {
    minFreeBytes: 10,
    freeBytes: async () => available,
    transcode: async () => {
      throw Error('无分片');
    },
  });
  const blocked = await request('/api/recordings', 'POST', { roomSize: 6 });
  assert.equal(blocked.response.status, 507);
  available = 100;
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 6 });
  available = 10;
  const rejected = await request(
    '/api/recordings/' + job.id + '/chunks/0',
    'PUT',
    Buffer.from('a'),
  );
  assert.equal(rejected.response.status, 507);
  assert.match(rejected.data.error.message, /磁盘剩余空间不足/);
  await wait(job.id, 'empty');
});

test('剪辑稿条目按稳定编号合并并导出 JSON、TXT、SRT、VTT', async (t) => {
  const { request, root, server, base } = await setup(t);
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 6 });
  const prefix = '/api/recordings/' + job.id;
  const first = [
    {
      id: 'speech-1',
      kind: 'dialogue',
      seat: 0,
      name: '薇拉',
      round: 1,
      phase: 'discussion',
      text: '第一句发言',
      startedMs: 100,
      endedMs: 240,
      speechStatus: 'played',
      attempts: 1,
    },
    {
      id: 'commentary-1',
      kind: 'commentary',
      text: '旁白说明',
      startedMs: 300,
      endedMs: 520,
      speechStatus: 'fallback-reading',
      attempts: 1,
    },
  ];
  let result = await request(prefix + '/transcript', 'PUT', { entries: first });
  assert.equal(result.response.status, 200);
  assert.equal(result.data.transcriptCount, 2);
  const long = '长'.repeat(1401);
  result = await request(prefix + '/transcript', 'PUT', {
    entries: [
      { ...first[0], text: '修订后的发言', endedMs: 260 },
      {
        id: 'speech-2',
        kind: 'dialogue',
        seat: 1,
        name: '莱恩',
        text: long,
        startedMs: 600,
        endedMs: 900,
        speechStatus: 'played',
      },
    ],
  });
  assert.equal(result.data.transcriptCount, 3);
  const json = (await request(prefix + '/transcript')).data;
  assert.equal(json.entries.length, 3);
  assert.equal(json.entries.find((entry) => entry.id === 'speech-1').text, '修订后的发言');
  assert.equal(json.entries.find((entry) => entry.id === 'speech-2').text.length, 1400);
  await request(prefix + '/chunks/0', 'PUT', Buffer.from('fixture'));
  const list = (await request('/api/recordings')).data.recordings.find(
    (entry) => entry.id === job.id,
  );
  assert.equal(list.transcriptCount, 3);
  assert.match(list.transcriptUrl, /transcript\/json$/);
  for (const [format, needle] of [
    ['txt', '修订后的发言'],
    ['srt', '00:00:00,100 --> 00:00:00,260'],
    ['vtt', 'WEBVTT'],
  ]) {
    const response = await fetch(base + prefix + '/transcript/' + format, {
      headers: { Origin: base },
    });
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.ok(body.includes(needle), format + ' export mismatch');
  }
  await new Promise((resolve) => server.close(resolve));
  const recovered = createServer({ recoverVideoJobs: false, recordingOptions: { root } });
  await new Promise((resolve) => recovered.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => recovered.close(resolve)));
  const recoveredBase = 'http://127.0.0.1:' + recovered.address().port;
  const recoveredResponse = await fetch(recoveredBase + prefix, {
    headers: { Origin: recoveredBase },
  });
  const recoveredJob = await recoveredResponse.json();
  assert.equal(recoveredJob.transcriptCount, 3);
  // 等待恢复任务写入最终状态后再清理目录，避免后台合成与测试清理并发。
  let recoveredState = recoveredJob;
  for (let attempt = 0; attempt < 100 && recoveredState.status === 'saving'; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    recoveredState = await (
      await fetch(recoveredBase + prefix, { headers: { Origin: recoveredBase } })
    ).json();
  }
  assert.notEqual(recoveredState.status, 'saving');
  await new Promise((resolve) => recovered.close(resolve));
});

test('剪辑稿并发增量写入保留不同条目，重试旧版本不会覆盖新稿', async (t) => {
  const { request } = await setup(t);
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 6 });
  const url = '/api/recordings/' + job.id + '/transcript';
  const old = { id: 'a', text: '旧稿', syncRevision: 1 };
  const results = await Promise.all([
    request(url, 'PUT', { entries: [{ ...old, text: '新版', syncRevision: 2 }] }),
    request(url, 'PUT', { entries: [{ id: 'b', text: '另一条对白', syncRevision: 1 }] }),
    request(url, 'PUT', { entries: [old] }),
  ]);
  assert.ok(results.every(({ response }) => response.ok));
  await request(url, 'PUT', { entries: [{ id: 'a', text: '旧格式重试' }] });
  assert.deepEqual(
    (await request(url)).data.entries.map(({ id, text }) => [id, text]),
    [
      ['a', '新版'],
      ['b', '另一条对白'],
    ],
  );
});

test('服务恢复后保存未完局片段，真实转码输出竖屏且保留音轨', async (t) => {
  const { request, wait, root, server } = await setup(t);
  const input = path.join(root, 'sample.webm');
  await run(
    [
      '-hide_banner',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=320x320:r=10',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '1',
      '-vf',
      'drawbox=x=70:y=0:w=180:h=320:color=red:t=fill',
      '-c:v',
      'libvpx',
      '-c:a',
      'libopus',
      input,
    ],
    30000,
  );
  const { data: job } = await request('/api/recordings', 'POST', { roomSize: 12, story: true });
  await request('/api/recordings/' + job.id + '/chunks/0', 'PUT', await fs.readFile(input));
  await new Promise((resolve) => server.close(resolve));
  const recovered = createServer({ recoverVideoJobs: false, recordingOptions: { root } });
  await new Promise((resolve) => recovered.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => recovered.close(resolve)));
  const address = `http://127.0.0.1:${recovered.address().port}`;
  let data;
  for (let i = 0; i < 300; i++) {
    data = await (await fetch(address + '/api/recordings/' + job.id)).json();
    if (data.status === 'ready') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(data.status, 'ready');
  assert.equal(data.complete, false);
  const details = await run(
    ['-hide_banner', '-i', path.join(root, data.filename), '-t', '0.05', '-f', 'null', '-'],
    30000,
  );
  assert.match(details, /1080x1920/);
  assert.match(details, /Audio:/);
  // Keep the square source intact within the portrait output, including its black sides.
  for (const [x, y, expectedBlack] of [
    [0, 960, 100],
    [250, 960, 0],
    [1070, 960, 100],
    [540, 10, 0],
  ]) {
    const pixels = await run(
      [
        '-hide_banner',
        '-i',
        path.join(root, data.filename),
        '-vf',
        'crop=10:10:' + x + ':' + y + ',blackframe=amount=0:threshold=32',
        '-frames:v',
        '1',
        '-f',
        'null',
        '-',
      ],
      30000,
    );
    assert.equal(
      Number(/pblack:(\d+)/.exec(pixels)?.[1]),
      expectedBlack,
      'unexpected pixel region at ' + x + ',' + y,
    );
  }
  assert.ok((await inspect(path.join(root, data.filename))).duration > 0);
});

test('最新录像回放入口只指向最新且已完成合成的 MP4', () => {
  const old = {
    id: 'old',
    createdAt: '2026-11-19T10:00:00.000Z',
    status: 'ready',
    url: '/old.mp4',
  };
  const saving = { id: 'new', createdAt: '2026-11-20T10:00:00.000Z', status: 'saving', url: null };
  assert.equal(recordingLatestPlayback([old, saving]), null);
  assert.equal(recordingLatestPlayback([{ ...saving, status: 'failed', url: null }, old]), null);
  const ready = { ...saving, status: 'ready', url: '/new.mp4' };
  assert.equal(recordingLatestPlayback([old, ready]), ready);
});

test('录像任务状态会同步到顶部状态栏', () => {
  const base = { id: 'latest', createdAt: '2026-11-20T10:00:00.000Z', chunks: 12 };
  assert.equal(recordingStatusForJobs([]), '录屏准备就绪 · 查看本地录像');
  assert.equal(
    recordingStatusForJobs([{ ...base, status: 'saving' }]),
    '录像合成中 · 已收到 12 个片段，完成后可打开回放。',
  );
  assert.equal(
    recordingStatusForJobs([{ ...base, status: 'ready', complete: true }]),
    '录像已保存 · 可打开最新回放。',
  );
  assert.equal(
    recordingStatusForJobs([{ ...base, status: 'ready', complete: false }]),
    '未完局录像已保存 · 可打开最新回放。',
  );
  assert.equal(
    recordingStatusForJobs([
      { ...base, status: 'failed', reason: 'MP4 合成失败，已保留原始 WebM。' },
    ]),
    '录像合成失败 · MP4 合成失败，已保留原始 WebM。',
  );
});

test('录制画布采用完整元素像素，回退区域按边界裁定且不会误用全标签页', () => {
  const surface = require('./recording-surface.js');
  assert.equal(surface.width, 1080);
  assert.equal(surface.height, 1920);
  const bounds = { x: 120, y: 40, width: 360, height: 640 };
  assert.deepEqual(surface.region(720, 1280, bounds, { width: 720, height: 1280 }, true), {
    x: 0,
    y: 0,
    width: 720,
    height: 1280,
  });
  assert.deepEqual(surface.region(720, 1280, bounds, { width: 720, height: 1280 }, false), bounds);
  assert.deepEqual(
    surface.region(
      100,
      100,
      { x: 90, y: 95, width: 30, height: 20 },
      { width: 100, height: 100 },
      false,
    ),
    { x: 90, y: 95, width: 10, height: 5 },
  );
});

test('录屏元数据保存有效区域和版本，非法边界拒绝创建', async (t) => {
  let converted;
  const f = await setup(t, {
    transcode: async (source, target, job) => {
      converted = job;
      await fs.copyFile(source, target);
    },
  });
  const capture = {
    version: 'portrait-1080-v2',
    width: 1080,
    height: 1920,
    mode: 'region',
    sourceWidth: 540,
    sourceHeight: 960,
    region: { x: 0, y: 0, width: 540, height: 960 },
  };
  const { data: job, response } = await f.request('/api/recordings', 'POST', {
    roomSize: 12,
    capture,
  });
  assert.equal(response.status, 201);
  assert.deepEqual(job.capture, capture);
  await f.request('/api/recordings/' + job.id + '/chunks/0', 'PUT', Buffer.from('fixture'));
  await f.request('/api/recordings/' + job.id + '/finish', 'POST', { complete: true, expected: 1 });
  await f.wait(job.id, 'ready');
  assert.deepEqual(converted.capture, capture);
  assert.equal(
    (
      await f.request('/api/recordings', 'POST', {
        roomSize: 6,
        capture: { ...capture, region: { ...capture.region, x: 200 } },
      })
    ).response.status,
    400,
  );
});

test('录屏启动校验完整取景框，拒绝截断比例并容纳像素取整', () => {
  const surface = require('./recording-surface.js');
  const rect = { width: 423.5625, height: 753 };
  assert.equal(surface.matchesFrame(608, 1080, rect), true);
  assert.equal(surface.matchesFrame(642, 1080, rect), false);
  assert.equal(surface.matchesFrame(0, 0, rect), false);
});

test('裁剪录屏逐帧复制完整画面并释放回调，非裁剪录屏跟随布局更新', async () => {
  const source = await fs.readFile(path.join(__dirname, 'recording-surface.js'), 'utf8');
  for (const cropped of [true, false]) {
    const callbacks = new Map();
    let nextCallback = 0,
      layoutReads = 0,
      paused = false,
      stopped = false;
    const schedule = (callback) => {
      callbacks.set(++nextCallback, callback);
      return nextCallback;
    };
    const nextFrame = () => {
      const [id, callback] = callbacks.entries().next().value;
      callbacks.delete(id);
      callback();
    };
    const draws = [],
      audio = {},
      outputAudio = [];
    const video = {
      videoWidth: 540,
      videoHeight: 960,
      play: async () => {},
      pause: () => {
        paused = true;
      },
      requestVideoFrameCallback: schedule,
      cancelVideoFrameCallback: (id) => callbacks.delete(id),
    };
    const canvas = {
      getContext: () => ({ fillRect() {}, drawImage: (...args) => draws.push(args) }),
      captureStream: (fps) => {
        assert.equal(fps, 30);
        return {
          addTrack: (track) => outputAudio.push(track),
          getVideoTracks: () => [
            {
              stop: () => {
                stopped = true;
              },
            },
          ],
        };
      },
    };
    const context = vm.createContext({
      document: { createElement: (name) => (name === 'video' ? video : canvas) },
      innerWidth: 540,
      innerHeight: 960,
      setTimeout,
      clearTimeout,
    });
    vm.runInContext(source, context);
    const frame = {
      getBoundingClientRect: () => {
        layoutReads++;
        return { x: 10, y: 20, width: 270, height: 480 };
      },
    };
    const pending = context.NightfallRecordingSurface.create(
      { getAudioTracks: () => [audio] },
      frame,
      { cropped },
    );
    await new Promise(setImmediate);
    if (cropped) {
      nextFrame();
      nextFrame();
    }
    const surface = await pending;
    assert.equal(canvas.width, 1080);
    assert.equal(canvas.height, 1920);
    assert.deepEqual(outputAudio, [audio]);
    const readsAfterStart = layoutReads;
    nextFrame();
    assert.equal(layoutReads, readsAfterStart + (cropped ? 0 : 1));
    assert.deepEqual(
      draws.at(-1).slice(1),
      cropped ? [0, 0, 540, 960, 0, 0, 1080, 1920] : [10, 20, 270, 480, 0, 0, 1080, 1920],
    );
    surface.stop();
    assert.equal(callbacks.size, 0);
    assert.equal(video.srcObject, null);
    assert.equal(paused, true);
    assert.equal(stopped, true);
  }
});

test('录屏启动限制采集帧率，优先 VP8 并兼容其他可用编码', async () => {
  const source = await fs.readFile(path.join(__dirname, 'recording.js'), 'utf8');
  for (const mime of ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']) {
    let captureOptions,
      recorderOptions,
      timeslice,
      cropped = false;
    const track = {
      getCaptureHandle: () => ({ handle: 'capture', origin: 'http://localhost' }),
      getSettings: () => ({ displaySurface: 'browser' }),
      cropTo: async () => {
        cropped = true;
      },
      addEventListener() {},
    };
    const stream = { getVideoTracks: () => [track], getAudioTracks: () => [{}] };
    const context = vm.createContext({
      epoch: 1,
      size: 12,
      selectedStoryId: '',
      crypto: { randomUUID: () => 'capture' },
      location: { origin: 'http://localhost' },
      navigator: {
        mediaDevices: {
          setCaptureHandleConfig() {},
          getDisplayMedia: async (options) => {
            captureOptions = options;
            return stream;
          },
        },
      },
      requestAnimationFrame: (callback) => callback(),
      setTimeout,
      clearTimeout,
      setInterval: () => 1,
      document: { getElementById: () => ({}) },
      CropTarget: { fromElement: async () => ({}) },
      NightfallRecordingSurface: { create: async () => ({ stream, metadata: {} }) },
      MediaRecorder: class {
        static isTypeSupported(type) {
          return type === mime || type === 'video/webm';
        }
        constructor(input, options) {
          assert.equal(input, stream);
          recorderOptions = options;
        }
        start(interval) {
          timeslice = interval;
        }
      },
    });
    vm.runInContext(source, context);
    vm.runInContext(
      [
        'autoRecording = true;',
        'recordingUpdateControls = () => {};',
        'recordingUpdateLatestPlayback = () => {};',
        'recordingStatus = () => {};',
        'refreshRecordings = async () => {};',
        'setPortraitMode = () => {};',
        "recordingRequest = async () => ({ id: 'test' });",
      ].join('\n'),
      context,
    );
    assert.equal(await context.prepareRecording(1), true);
    assert.equal(captureOptions.video.frameRate.ideal, 30);
    assert.equal(captureOptions.video.frameRate.max, 30);
    assert.equal(recorderOptions.mimeType, mime);
    assert.equal(cropped, true);
    assert.equal(timeslice, 3000);
  }
});

test('星座录制锁定十二席，v1 人物表由服务端生成，唱票来源可回查', async (t) => {
  const { request } = await setup(t);
  const opts = { edition: 'zodiac', perspective: 'public', roomSize: 12, cast: [{ name: '伪造' }] };
  for (const patch of [{ roomSize: 6 }, { perspective: 'all' }, { story: true }]) {
    assert.equal(
      (await request('/api/recordings', 'POST', { ...opts, ...patch })).response.status,
      400,
    );
  }
  const { data } = await request('/api/recordings', 'POST', opts);
  const url = '/api/recordings/' + data.id + '/transcript';
  await request(url, 'PUT', {
    entries: [
      {
        id: 'e1',
        kind: 'commentary',
        eventKind: 'vote-reveal',
        voter: 11,
        target: 0,
        text: '12号投给1号。',
        startedMs: 1200,
        endedMs: 1600,
        stage: 'pk',
        revealedRoles: ['狼人'],
      },
    ],
  });
  for (const route of [url, url + '/json']) {
    const { data: json } = await request(route);
    assert.equal(json.version, 1);
    assert.equal(json.eventSchemaVersion, 4);
    assert.equal(json.entries[0].audioMode, 'caption_only');
    assert.equal(json.recordingId, data.id);
    assert.equal(json.cast.length, 12);
    assert.equal(json.cast[0].name, '小燃');
    assert.equal(json.cast[11].seat, 11);
    assert.equal(json.perspective, 'public');
    assert.deepEqual(
      [json.entries[0].voter, json.entries[0].target, json.entries[0].stage],
      [11, 0, 'pk'],
    );
    assert.equal(json.entries[0].revealedRoles, undefined);
  }
  const { data: god } = await request('/api/recordings', 'POST', { ...opts, perspective: 'god' });
  const privateCue = { id: 'e2', kind: 'commentary', eventKind: 'night-cue', text: '夜间提示' };
  for (const job of [data, god]) {
    const endpoint = '/api/recordings/' + job.id + '/transcript';
    await request(endpoint, 'PUT', { entries: [privateCue] });
    const entry = (await request(endpoint)).data.entries.find((e) => e.id === 'e2');
    if (job === god) assert.equal(entry.eventKind, 'night-cue');
    else assert.equal(entry, undefined);
  }
});

test('录制授权后裁剪超时会解锁，迟到的画面不会意外开始录制', async () => {
  const source = await fs.readFile(path.join(__dirname, 'recording.js'), 'utf8');
  let timeout,
    ready,
    created = false;
  const context = vm.createContext({
    CropTarget: { fromElement: async () => ({}) },
    setTimeout: (fn) => {
      timeout = fn;
    },
    clearTimeout() {},
    NightfallRecordingSurface: {
      create() {
        created = true;
      },
    },
  });
  vm.runInContext(source, context);
  const pending = context.prepareCaptureSurface(
    {},
    {
      cropTo: () =>
        new Promise((resolve) => {
          ready = resolve;
        }),
    },
    {},
  );
  await new Promise(setImmediate);
  timeout();
  await assert.rejects(pending, /采集超时/);
  ready();
  await new Promise(setImmediate);
  assert.equal(created, false);
});

test('v4 完局保留 WebM、稳定指纹，合成与迟到补传共用最终清单，重启不改原稿', async (t) => {
  const fixture = require('./test-support/recording-v3.json');
  const { eventFingerprint } = require('./recording-manifest.cjs');
  const { request, root, wait, server } = await setup(t, {
    transcode: async (src, dst) => fs.copyFile(src, dst),
  });
  const { data: job } = await request('/api/recordings', 'POST', {
    roomSize: 12,
    edition: 'zodiac',
    perspective: 'public',
  });
  const url = '/api/recordings/' + job.id;
  const put = (entries) => request(url + '/transcript', 'PUT', { entries });
  const movie = path.join(root, 'tiny.mp4');
  await run(
    [
      '-hide_banner',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=96x160:r=10',
      '-t',
      '3',
      '-c:v',
      'libx264',
      movie,
    ],
    30000,
  );
  const media = await fs.readFile(movie);
  await request(url + '/chunks/0', 'PUT', media);
  await put([{ ...fixture.entries[0], eventFingerprint: 'stale' }, fixture.entries[1]]);
  await request(url + '/finish', 'POST', { complete: true, expected: 1 });
  const final = await wait(job.id, 'ready');
  const file = path.join(root, job.id, 'transcript.json');
  const check = async () => {
    const disk = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.deepEqual(disk, (await request(url + '/transcript/json')).data);
    assert.equal(disk.recordingStatus, 'ready');
    assert.equal(disk.materialReady, true);
    assert.equal(disk.releaseReady, false);
    assert.equal(disk.manifest.complete, true);
    assert.equal(disk.manifest.hasMp4, true);
    assert.equal(
      disk.manifest.mediaSha256,
      require('node:crypto').createHash('sha256').update(media).digest('hex'),
    );
    for (const [i, e] of disk.entries.entries()) {
      assert.equal(e.eventFingerprint, eventFingerprint(e));
      assert.equal(disk.manifest.entries[i].eventFingerprint, e.eventFingerprint);
    }
    assert.equal(disk.entries[0].characterId, 'aries');
    assert.equal(disk.entries[0].eventKind, 'dialogue');
    assert.equal(disk.entries[0].audioMode, 'voice');
    assert.equal(disk.entries[1].audioMode, 'caption_only');
    assert.equal(disk.entries[1].target, null);
    return disk;
  };
  await check();
  assert.deepEqual(
    await fs.readFile(path.join(root, job.id, final.filename.replace('.mp4', '.webm'))),
    media,
  );
  const late = { ...fixture.entries[2], syncRevision: 4 };
  await Promise.all([put([late]), put([{ ...late, syncRevision: 3, text: '旧稿' }]), put([late])]);
  const disk = await check();
  assert.equal(disk.entries.length, 3);
  assert.equal(disk.entries[2].text, late.text);
  await new Promise((resolve) => server.close(resolve));
  await fs.writeFile(
    file,
    JSON.stringify({
      ...disk,
      recordingStatus: 'recording',
      manifest: { ...disk.manifest, status: 'recording' },
    }),
  );
  const recovered = createServer({ recoverVideoJobs: false, recordingOptions: { root } });
  await new Promise((resolve) => recovered.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => recovered.close(resolve)));
  const base = 'http://127.0.0.1:' + recovered.address().port;
  const read = async () =>
    (await fetch(base + url + '/transcript/json', { headers: { Origin: base } })).json();
  assert.deepEqual(await read(), disk);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), disk);
  await fs.rename(path.join(root, final.filename), path.join(root, 'held.mp4'));
  assert.equal((await read()).materialReady, false);
});

test('未完、空转码或失败均不能交给剪辑，服务端按事件拒绝冲突', async (t) => {
  for (const state of ['interrupted', 'empty', 'failed']) {
    const { request, wait } = await setup(t, {
      transcode: async (src, dst) => {
        if (state === 'failed') throw Error('offline');
        await fs.writeFile(dst, state === 'empty' ? '' : 'video');
      },
    });
    const { data: j } = await request('/api/recordings', 'POST', {
      roomSize: 12,
      edition: 'zodiac',
      perspective: 'public',
    });
    const url = '/api/recordings/' + j.id;
    const entries = require('./test-support/recording-v3.json').entries;
    for (const bad of [
      { ...entries[0], characterId: 'pisces' },
      { ...entries[1], target: 0 },
      { ...entries[1], audioMode: 'voice' },
      { ...entries[1], target: 3 },
    ]) {
      const r = await request(url + '/transcript', 'PUT', { entries: [bad] });
      assert.equal(r.response.status, 400);
      assert.ok(JSON.stringify(r.data).includes(bad.id));
    }
    await request(url + '/transcript', 'PUT', { entries });
    await request(url + '/chunks/0', 'PUT', Buffer.from('raw'));
    await request(url + '/finish', 'POST', { complete: state !== 'interrupted', expected: 1 });
    await wait(j.id, state === 'interrupted' ? 'ready' : 'failed');
    const result = (await request(url + '/transcript')).data;
    assert.equal(result.materialReady, false);
    assert.equal(result.releaseReady, false);
    assert.equal(result.manifest.complete, false);
  }
});

test('实测分页保留首末显示、暂停扣时、逐字更新和快速换句边界', async () => {
  const input = await fs.readFile('recording.js', 'utf8');
  let now = 5000;
  const context = vm.createContext({
    Date: { now: () => now },
    AbortSignal,
    localStorage: { getItem: () => null, setItem() {} },
    console,
  });
  const run = (s) => vm.runInContext(s, context);
  run(input);
  run(
    "activeRecording={id:'demo',started:5000,transcriptEntries:[]};recordingTranscriptSync=()=>Promise.resolve();const a=recordingTranscriptBegin({text:'🙂10号，投12。'});recordingTranscriptCaption(a,{start:0,end:6,text:'🙂'})",
  );
  now += 70;
  run(
    "recordingTranscriptCaption(a,{start:0,end:6,text:'🙂10号，'});recordingSetPauseReason('test',true)",
  );
  now += 250;
  run(
    "recordingSetPauseReason('test',false);recordingTranscriptCaption(a,{start:6,end:10,text:'投12。'})",
  );
  now += 30;
  run(
    "recordingTranscriptEnd(a);const b=recordingTranscriptBegin({text:'下一句'});recordingTranscriptCaption(b,{start:0,end:3,text:'下'});recordingTranscriptCaption(a,{start:6,end:10,text:'投'})",
  );
  now += 10;
  run('recordingTranscriptEnd(b)');
  const [a, b] = JSON.parse(run('JSON.stringify(activeRecording.transcriptEntries)'));
  assert.deepEqual(a.captionPages, [
    { start: 0, end: 6, text: '🙂10号，', firstMs: 0, lastMs: 70 },
    { start: 6, end: 10, text: '投12。', firstMs: 70, lastMs: 100 },
  ]);
  assert.equal(b.captionPages[0].end, 1);
  assert.equal(b.captionPages[0].text, '下');
  assert.equal(b.captionPages[0].lastMs, 110);
});

test('星座完局预期数量防止末批丢失时过早就绪，补齐自动恢复', async (t) => {
  const { request, wait } = await setup(t, {
    transcode: async (src, dst) => fs.copyFile(src, dst),
  });
  const { data: j } = await request('/api/recordings', 'POST', {
    roomSize: 12,
    edition: 'zodiac',
    perspective: 'public',
  });
  const url = '/api/recordings/' + j.id;
  const entries = require('./test-support/recording-v3.json').entries;
  await request(url + '/chunks/0', 'PUT', Buffer.from('demo'));
  await request(url + '/transcript', 'PUT', { entries: entries.slice(0, 2) });
  await request(url + '/finish', 'POST', { complete: true, expected: 1, expectedEvents: 3 });
  assert.equal((await wait(j.id, 'ready')).materialReady, false);
  await request(url + '/transcript', 'PUT', { entries: [entries[2]] });
  assert.equal((await request(url + '/transcript')).data.materialReady, true);
  assert.equal(
    (await request(url + '/transcript', 'PUT', { recordingId: 'other', entries })).response.status,
    400,
  );
});
