"""Decode and compare the actual source PTS and presentation frames for every prompt, ballot and tally."""
from pathlib import Path
import argparse
import math
import csv
from collections import Counter
import numpy as np
import av

from local_samples import load,save
from check_caption_sync import crop_gray
from check_delivery import check_sidecars
from event_inventory import validate_events,validate_ballots
from redub_identity import file_digest

def masks(path,times,source=False):
    expected=sorted(set(times))
    result={}
    with av.open(str(path)) as inp:
        stream=inp.streams.video[0]
        stream.thread_type='AUTO'
        stream.codec_context.thread_count=3
        origin=float((stream.start_time or 0)*stream.time_base)
        i=0
        # Decode sequentially for exact frame identity, including sparse VFR frames.
        for frame in inp.decode(stream):
            if i>=len(expected): break
            t=float(frame.time)-origin
            if t<expected[i]-1e-6: continue
            if abs(t-expected[i])>1e-5:
                raise ValueError(f'No decoded frame at {expected[i]}, first later PTS {t}')
            resized=frame.reformat(width=540,height=960,format='yuv420p') if source else frame
            gray=crop_gray(resized,[31,800,509,892])
            result[expected[i]]=gray>123
            i+=1
    if len(result)!=len(expected): raise ValueError('Source or output frames missing')
    return result

def difference(a,b):
    return np.count_nonzero(a!=b)/max(1,np.count_nonzero(a|b))

def review(folder):
    final=folder/'preview/final.mp4'
    plan=load(folder/'preview/presentation-plan.json')
    inventory=load(folder/'inventory.json')
    errors=validate_events(plan,inventory)+validate_ballots(inventory['items'])+check_sidecars(plan,folder/'preview')
    checks=load(folder/'media-check.json')
    assert checks['video_sha256']==file_digest(final) and not checks['issues']
    assert plan['source_sha256']==file_digest(plan['source'])
    events=plan['caption_events']
    fps=plan['fps']
    starts=[round(r['output_start']*fps) for r in events]
    for r,n in zip(events,starts):
        assert abs(r['output_start']*fps-n)<1e-5
    original=masks(plan['source'],[r['source_start'] for r in events],True)
    decoded=masks(final,[i/fps for n in starts for i in range(n-2,n+4)])
    evidence=[]
    for i,(item,n) in enumerate(zip(events,starts)):
        ref=original[item['source_start']]
        other=[original[e['source_start']] for e in events if e['text']!=item['text']]
        metrics=[]
        for frame in range(n-2,n+4):
            mask=decoded[frame/fps]
            distance=difference(ref,mask)
            alternate=min(difference(other_mask,mask) for other_mask in other)
            metrics.append(dict(frame=frame,delta=frame-n,mask_error=distance,next_closest_error=alternate,
                                match=bool(distance<.18 and distance<alternate)))
        hit=next((m for m in metrics if m['match']),None)
        display=dict(id=item['id'],text=item['text'],source_start=item['source_start'],
                recorded_source_start=item['recorded_source_start'],output_start=item['output_start'],
                actual=None if not hit else hit['frame']/fps,delta_frames=None if not hit else hit['delta'],
                exposure=item['output_end']-item['output_start'],evidence=item['frame_evidence']['method'],metrics=metrics)
        evidence.append(display)
        if not hit or abs(hit['delta'])>1:
            errors.append(dict(kind='frame_landing',**display))
    result=dict(source=plan['source_sha256'],presentation=checks['video_sha256'],events=len(evidence),
                ballots=sum(r['eventKind']=='vote-reveal' for r in events),
                frame_offsets=dict(Counter(str(e['delta_frames']) for e in evidence)),
                methods=dict(Counter(r['evidence'] for r in evidence)),details=evidence,issues=errors,
                continuous_listening=False,release_ready=False)
    save(folder/'frame-landing.json',result)
    print(folder.name,len(events),result['frame_offsets'],len(errors),'issues',flush=True)
    return len(errors)
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('folders',nargs='+',type=Path)
    args=p.parse_args()
    raise SystemExit(2 if sum(review(folder) for folder in args.folders) else 0)
