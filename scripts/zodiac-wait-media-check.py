"""Validate the isolated M5 wait clips and their source-time mapping."""
import json, math, sys
from pathlib import Path
import av

root = Path(sys.argv[1]).resolve()
report = json.loads((root / 'wait-compression-report.json').read_text(encoding='utf8'))
rows = []
for item in report:
    for kind in ('before', 'after'):
        path = root / f"{item['id']}-{kind}.mp4"
        with av.open(str(path)) as container:
            video = container.streams.video[0]
            frames = 0
            pts = []
            for frame in container.decode(video):
                frames += 1
                if frame.pts is not None:
                    pts.append(float(frame.time))
            duration = float(video.duration * video.time_base) if video.duration else (pts[-1] if pts else 0)
            fps = float(video.average_rate) if video.average_rate else 0
            rows.append({
                'id': item['id'], 'kind': kind, 'path': str(path), 'exists': path.exists(),
                'frames': frames, 'durationSec': duration, 'fps': fps,
                'width': video.width, 'height': video.height, 'codec': video.codec_context.name,
                'hasAudio': bool(container.streams.audio),
                'monotonicPts': all(a < b for a, b in zip(pts, pts[1:])),
                'expectedOutputWaitSec': item['outputWaitSeconds'] if kind == 'after' else item['sourceWaitSeconds'],
            })
    before = next(x for x in rows if x['id'] == item['id'] and x['kind'] == 'before')
    after = next(x for x in rows if x['id'] == item['id'] and x['kind'] == 'after')
    item['derivedChecks'] = {
        'beforeDecoded': before['frames'] > 0 and before['monotonicPts'],
        'afterDecoded': after['frames'] > 0 and after['monotonicPts'],
        'afterRetainsAtMostFiveSecondWait': item['outputWaitSeconds'] <= 5,
        'mappingSourceDurationSec': round(sum(
            float(x.split('-')[1]) - float(x.split('-')[0]) for x in item['afterSegments']
        ), 3),
    }
out = {'clips': rows, 'mapping': report, 'allDecoded': all(x['frames'] > 0 for x in rows),
       'allMonotonic': all(x['monotonicPts'] for x in rows), 'releaseReady': False}
(root / 'wait-media-check.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps(out, ensure_ascii=False, indent=2))
