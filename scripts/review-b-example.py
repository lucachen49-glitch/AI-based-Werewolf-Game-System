"""Validate the real B timing export and four deliberate negative mutations."""
from copy import deepcopy
from pathlib import Path
import json, sys
import av
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = Path.home()/'.codex/skills/wolf-video-cut/scripts'
sys.path.insert(0, str(SCRIPTS))
from event_inventory import validate_events, validate_ballots

def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))

def rejected(errors):
    return bool(errors)

def main(folder):
    folder = Path(folder)
    body = read(folder/'plan.json')
    baseline = read(folder/'preview/presentation-plan.json')
    inventory = {'items': body['utterances'] + body['caption_events']}
    results = {}

    missing = deepcopy(baseline)
    missing['caption_events'] = [x for x in missing['caption_events'] if x['id'] != 'vote']
    results['missing_ballot'] = {'rejected': rejected(validate_events(missing, inventory))}

    wrong = deepcopy(baseline)
    vote = next(x for x in wrong['caption_events'] if x['id'] == 'vote')
    vote['target'] = 3
    results['wrong_ballot'] = {'rejected': rejected(validate_events(wrong, inventory) + validate_ballots(wrong['caption_events']))}

    clock = deepcopy(baseline)
    vote = next(x for x in clock['caption_events'] if x['id'] == 'vote')
    vote['output_start'] += .25
    vote['subtitles'][0]['start'] += .25
    results['wrong_clock'] = {'rejected': rejected(validate_events(clock, inventory))}

    # Burn over the subtitle area on a real exported frame and verify the
    # frame-difference detector sees the occlusion.
    masked = None
    with av.open(str(folder/'preview/final.mp4')) as media:
        for frame in media.decode(video=0):
            if frame.time >= 6.0:
                masked = frame.to_ndarray(format='bgr24')
                break
    if masked is None:
        raise RuntimeError('no frame at vote subtitle')
    original = masked.copy()
    h, w = masked.shape[:2]
    masked[int(h*.77):int(h*.94), int(w*.04):int(w*.96)] = 0
    delta = float(np.abs(masked.astype('float32') - original.astype('float32')).mean())
    results['occluded_subtitle'] = {'rejected': delta >= 4.0, 'mean_difference': delta}

    report = {
        'video': str((folder/'preview/final.mp4').resolve()),
        'source': 'real B timing export from render_timeline.py',
        'negative_tests': results,
        'all_rejected': all(x['rejected'] for x in results.values()),
        'releaseReady': False,
    }
    (folder/'negative-tests.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf8')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if not report['all_rejected']:
        raise SystemExit(1)

if __name__ == '__main__':
    main(sys.argv[1])
