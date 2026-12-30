"""Build and verify source-PTS-aligned full-length previews. Never certify release."""
import argparse
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import math
import sys

from local_samples import ROOT, load, save, item_for,samples
from event_clock import measured_inventory,review_proxy
from event_inventory import validate_events,validate_ballots,export_sidecars
from render_timeline import compose,run,render,FFMPEG
from redub_identity import file_digest
import av

def make_version(data,root,label,preview):
    _,source,_,t,_=next(r for r in samples() if r[0]==label)
    directory=data/label
    target=root/label
    target.mkdir(exist_ok=True,parents=True)
    proof=load(directory/'vote-timing.json')
    if proof['unresolved']:
        decisions=load(directory/'frame-review.json')
        scans=load(directory/'source-scans.json')['frames']
        for pending in proof['unresolved']:
            decision=next(r for r in decisions if pending['id']==r['id'])
            scan=next(r for r in scans if r['image_sha256']==decision['frame_sha256'])
            if not any(scan['frame']==f['frame'] for f in pending['candidates']):
                raise ValueError('Frame not among candidates')
            proof['events'].append(dict(**decision,method='frame_review',text=pending['text'],
                visible_start=scan['time'],source_start=pending['source_start'],source_end=pending['source_end'],
                ocr=scan['text'],frame=scan['path'],delta=scan['time']-pending['source_start']))
        proof.update(events=sorted(proof['events'],key=lambda r:r['source_start']),unresolved=[])
    items=[item_for(e) for e in t['entries']]
    for e in items:
        e['speaker']=e.get('name') or '旁白'
    items[0]['voice']='Aiden'
    with av.open(str(source)) as c:
        raw_duration=c.duration/av.time_base
    length=math.ceil(max(items[-1]['source_end'],raw_duration)*20)/20
    inv=measured_inventory(dict(items=items,source_sha256=file_digest(source)),proof,length)
    plan=review_proxy(inv,length,20)
    plan.update(source=str(source),source_sha256=inv['source_sha256'],recordingId=t['recordingId'],
                perspective=t['perspective'],resolution=[540,960],chapters=[dict(start=e['source_start'],
                     title='第%d夜'%e['round']) for e in items if e.get('eventKind')=='night'])
    errors=validate_events(plan,inv)+validate_ballots(inv['items'])
    if errors: raise ValueError(errors)
    save(target/'inventory.json',inv)
    save(target/'source-timing.json',dict(video=raw_duration,last_event=items[-1]['source_end'],
         proxy_end=length,tail_pad=length-raw_duration,measured=proof,original=source.name))
    save(target/'plan.json',plan)
    export_sidecars(plan,target)
    print(label,'mapped',len(plan['caption_events']),'events',flush=True)
    if not preview: return
    picture=target/'picture.mp4'
    if picture.exists():
        from timeline_tools import assert_render_current
        assert_render_current(plan,picture)
    else:
        render(plan,FFMPEG,picture)
    body=target/'body.mp4'
    if not body.exists():
        run(FFMPEG,'-hide_banner','-loglevel','error','-n','-i',picture,'-i',source,'-map','0:v:0','-map','1:a:0',
            '-c:v','copy','-af','apad','-t',length,'-c:a','aac','-b:a','160k',body)
    # The retained audio clock is unchanged. Only observed picture updates were resampled.
    result,checks=compose(target,body,inv['items'],plan)
    if checks['issues']:raise ValueError(checks['issues'])
    print(label,'verified full media',checks['decoded_frames'],flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('data',type=Path)
    parser.add_argument('root',type=Path)
    parser.add_argument('samples',nargs='+')
    parser.add_argument('--render',action='store_true')
    parser.add_argument('--workers',type=int,default=1)
    args=parser.parse_args()
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures=[pool.submit(make_version,args.data.resolve(),args.root.resolve(),label,args.render) for label in args.samples]
        for future in futures:future.result()
