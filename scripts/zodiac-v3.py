"""Frozen, batch-independent local verification. Never starts a model or synthesis."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import traceback

ROOT = Path(__file__).resolve().parent.parent
ARCHIVE = ROOT / 'output/recordings'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def save(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf8')


def sha(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for data in iter(lambda: f.read(2 ** 20), b''):
            h.update(data)
    return h.hexdigest()


def discover(root=ARCHIVE, limit=6):
    candidates, excluded = [], []
    for file in root.glob('*/recording.json'):
        try:
            job = read(file)
            row = dict(gameId=job.get('gameId'), recordingId=job['id'], createdAt=job['createdAt'], perspective=job.get('perspective'))
            if job.get('status') != 'ready' or job.get('complete') is not True or not row['gameId']:
                excluded.append(dict(**row, reason='未完局'))
            else:
                candidates.append(row)
        except (ValueError, KeyError) as error:
            excluded.append(dict(path=str(file), reason=str(error)))
    candidates.sort(key=lambda r: (r['createdAt'], r['recordingId']), reverse=True)
    games = list(dict.fromkeys(r['gameId'] for r in candidates))[:limit]
    selected = []
    for row in candidates:
        if row['gameId'] in games:
            selected.append(dict(**row, label='L' + str(games.index(row['gameId']) + 1) + ('-' + row['perspective'] if sum(r['gameId'] == row['gameId'] for r in candidates) > 1 else '')))
    return selected, excluded


def manifest_rows(file):
    data = read(file)
    rows = data.get('games', data.get('summary', data if isinstance(data, list) else [])) if isinstance(data, dict) else data
    prefix = 'M' if isinstance(data, dict) and 'games' in data else 'N' if isinstance(data, dict) and 'summary' in data else 'G'
    return [dict(label=r.get('label', prefix + str(r.get('n', i + 1))), gameId=r.get('gameId', r.get('game')),
                 recordingId=r.get('recordingId', r.get('recording', r.get('id'))), expectedMedia=r.get('mediaSHA256'),
                 expected={k: r[k] for k in ('events', 'votes', 'summaries', 'dl') if k in r}) for i, r in enumerate(rows)]


def freeze(rows, root=ARCHIVE):
    frozen, seen = [], set()
    for row in rows:
        r = dict(row, issues=[], fingerprints={})
        rid = r.get('recordingId')
        if not isinstance(rid, str) or not __import__('re').fullmatch(r'[a-fA-F0-9-]{36}', rid):
            r['issues'].append('无效录像编号')
            frozen.append(r)
            continue
        if rid in seen:
            r['issues'].append('重复录像输入')
        seen.add(rid)
        folder = root / rid
        try:
            job, transcript = read(folder / 'recording.json'), read(folder / 'transcript.json')
            if job['id'] != rid or transcript['recordingId'] != rid or r.get('gameId') and (job.get('gameId') != r['gameId'] or transcript.get('gameId') != r['gameId']):
                r['issues'].append('游戏或录像编号错配')
            r.update(gameId=job.get('gameId'), createdAt=job['createdAt'], perspective=job.get('perspective'))
            if job.get('status') != 'ready' or job.get('complete') is not True:
                r['issues'].append('未完局')
            mp4 = root / (job['filename'] + '.mp4')
            webm = next(iter(sorted(folder.glob('*' + rid + '.webm'))), folder / 'source.webm')
            if not webm.exists():
                webm = root / (job['filename'] + '.webm')
            r['media'] = str(mp4) if mp4.exists() else None
            r['rawWebm'] = str(webm) if webm.exists() else None
            if not r['media']:
                r['issues'].append('缺少原始 MP4' + ('，可用 WebM 单列保留' if r['rawWebm'] else ''))
            files = [folder / 'recording.json', folder / 'transcript.json']
            if r.get('gameId'):
                files.append(ROOT / 'logs/agent-games' / (r['gameId'] + '.jsonl'))
            if r['media']:
                files.append(mp4)
            elif r['rawWebm']:
                files.append(webm)
            for f in files:
                if f.exists():
                    r['fingerprints'][str(f)] = sha(f)
                else:
                    r['issues'].append('缺少 ' + str(f))
            expected = row.get('expectedMedia') or job.get('mediaSha256')
            if mp4.exists() and expected and r['fingerprints'][str(mp4)] != expected:
                r['issues'].append('媒体摘要错配')
        except (OSError, ValueError, KeyError) as error:
            r['issues'].append(str(error))
        frozen.append(r)
    return frozen


def imports(out, rows):
    cut = Path(os.environ.get('WOLF_CUT_SCRIPTS', Path.home() / '.codex/skills/wolf-video-cut/scripts')).resolve()
    sys.path.insert(0, str(cut))
    import import_transcript_json as importer
    import recording_protocol
    result = []
    for row in rows:
        label = row['label']
        try:
            source = out / 'inputs' / label / 'transcript.json'
            raw = read(source)
            media = row.get('media') or row.get('rawWebm') or str(ARCHIVE / row['recordingId'] / 'MISSING.mp4')
            normalized = importer.normalize(raw, Path(media), source, 0)
            assert [e['id'] for e in normalized['entries']] == [e['id'] for e in raw['entries']]
            for item, e in zip(normalized['entries'], raw['entries']):
                assert all(item['raw'].get(k) == e.get(k) for k in ('seat', 'voter', 'target', 'phase', 'round', 'stage', 'text', 'startedMs', 'endedMs'))
                assert raw.get('eventSchemaVersion', 0) < 4 or recording_protocol.valid_pages(item['raw'])
            result.append(dict(label=label, status='passed', entries=len(normalized['entries']), pages=sum(len(e.get('captionPages', [])) for e in raw['entries']), mediaStatus='original' if row.get('media') else 'missing_mp4', releaseReady=False))
        except FileNotFoundError as error:
            result.append(dict(label=label, status='missing', error=str(error)))
        except Exception:
            result.append(dict(label=label, status='failed', error=traceback.format_exc()))
    save(out / 'import.json', dict(modules=[importer.__file__, recording_protocol.__file__], results=result))
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--run', required=True)
    parser.add_argument('--manifest')
    parser.add_argument('--latest', type=int)
    parser.add_argument('--scope', default='all')
    args = parser.parse_args()
    if bool(args.manifest) == bool(args.latest):
        parser.error('指定一个输入入口')
    out = ROOT / 'output/zodiac-review/v3' / args.run
    out.mkdir(parents=True, exist_ok=False)
    rows, excluded = (manifest_rows(args.manifest), []) if args.manifest else discover(limit=args.latest)
    frozen = freeze(rows)
    save(out / 'frozen-manifest.json', frozen)
    save(out / 'selection.json', dict(manifest=args.manifest, latest=args.latest, excluded=excluded, games=len(set(r.get('gameId') for r in frozen)), recordings=len(frozen), missing=[r['label'] for r in frozen if r['issues']], inputsFrozen=True))
    results = dict(scope=args.scope, head=subprocess.check_output(['git', 'rev-parse', 'HEAD'], text=True).strip(), checks={})
    if not rows:
        results['checks']['selection'] = dict(status='missing', reason='空目录或清单')
    with (out / 'source.log').open('w', encoding='utf8') as log:
        code = subprocess.call(['node', 'scripts/zodiac-v3-source.cjs', str(out / 'frozen-manifest.json'), str(out / 'inputs')], stdout=log, stderr=subprocess.STDOUT)
    results['checks']['source'] = dict(status='failed' if code else 'completed', rows=read(out / 'source-results.json') if not code else [])
    if args.scope in ('all', 'import', 'baseline', 'privacy', 'capture'):
        results['checks']['import'] = imports(out, frozen)
    save(out / 'results.json', results)
    print(out)
    print(json.dumps({r['label']: r['issues'] for r in frozen}, ensure_ascii=False))
    failed = any(r.get('status') == 'failed' for r in results['checks']['source']['rows']) or any('错配' in issue or '重复' in issue for r in frozen for issue in r['issues'])
    return int(failed)


if __name__ == '__main__':
    raise SystemExit(main())
