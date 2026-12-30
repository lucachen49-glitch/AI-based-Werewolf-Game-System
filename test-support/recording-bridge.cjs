'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createServer } = require('../server.cjs');
const fixture = require('./recording-v3.json');

async function bridge(root, sample) {
  const server = createServer({
    recoverVideoJobs: false,
    recordingOptions: { root, transcode: async (_, dest) => fs.copyFile(sample, dest) },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function call(route, method = 'GET', body) {
    const res = await fetch(base + '/api/recordings' + route, {
      method,
      headers: { Origin: base, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw Error(JSON.stringify(data));
    return data;
  }
  try {
    const job = await call('', 'POST', { edition: 'zodiac', roomSize: 12, perspective: 'public' });
    const id = '/' + job.id;
    await call(id + '/chunks/0', 'PUT', { sample: true });
    await call(id + '/transcript', 'PUT', { entries: fixture.entries });
    await call(id + '/finish', 'POST', { complete: true, expected: 1 });
    for (let i = 0; i < 100; i++) {
      const state = await call(id);
      if (state.status === 'ready') {
        const disk = path.join(root, job.id, 'transcript.json');
        const download = await call(id + '/transcript/json');
        await fs.writeFile(path.join(root, 'download.json'), JSON.stringify(download));
        return { disk, video: path.join(root, job.filename) };
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error('Timed out');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
if (require.main === module)
  bridge(...process.argv.slice(2)).then((paths) => process.stdout.write(JSON.stringify(paths)));
