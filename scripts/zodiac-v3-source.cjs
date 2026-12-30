'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { resolveSource } = require('../zodiac-source.cjs');
const { createReplay, scanReplayLeaks } = require('../perspective-replay.cjs');
const { direct } = require('../zodiac-director.cjs');
const [manifest, target] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(manifest, 'utf8'));
const results = [];
for (const row of rows) {
  try {
    const source = resolveSource(row.recordingId);
    if (row.gameId && source.transcript.gameId !== row.gameId) throw Error('游戏编号错配');
    const folder = path.join(target, row.label);
    fs.mkdirSync(folder, { recursive: true });
    const save = (name, data) => fs.writeFileSync(path.join(folder, name + '.json'), JSON.stringify(data, null, 2));
    save('transcript', source.transcript);
    const replay = createReplay(source.transcript);
    if (scanReplayLeaks(replay).length) throw Error('公开回放泄漏');
    save('public', replay);
    save('god', createReplay(source.transcript, { perspective: 'god' }));
    const topics = direct(source.transcript);
    save('topics', topics);
    const measured={events:source.transcript.entries.length,
      dialogue:source.transcript.entries.filter(e => e.kind === 'dialogue').length,
      votes:source.transcript.entries.filter(e => e.eventKind === 'vote-reveal').length,
      summaries:source.transcript.entries.filter(e => e.eventKind === 'vote-summary').length,
      pages:source.transcript.entries.reduce((n, e) => n + (e.captionPages?.length || 0), 0)};
    const expected=row.expected||{};
    for(const [field,count] of Object.entries({events:expected.events,dialogue:expected.dl,votes:expected.votes,summaries:expected.summaries}))
      if(count!==undefined&&measured[field]!==count)throw Error(row.label+' '+field+' '+measured[field]+' != '+count);
    results.push({ label: row.label, status: 'passed', ...measured,
      migrations: source.changes, diagnostics: topics.diagnostics, candidates: topics.items.map(t => ({ type: t.type, title: t.title, score: t.score })),
      season: source.season });
  } catch (error) {
    results.push({ label: row.label, status: error.code === 'ENOENT' ? 'missing' : 'failed', error: error.message });
  }
}
fs.writeFileSync(path.join(target, '..', 'source-results.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.map(({ season: _season, ...r }) => r), null, 2));
