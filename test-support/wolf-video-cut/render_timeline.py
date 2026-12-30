"""Offline end-to-end timing proofs. No generated voices, new music or paid calls."""
import csv
from fractions import Fraction
import math
from pathlib import Path
import subprocess
import sys
import wave

import av
import numpy as np
from PIL import Image,ImageDraw,ImageFont
from local_samples import ROOT, SCRIPTS, load, save, simple_plan, item_for, samples
from test_timeline import decision, vote, summary
from creative_package import package, inspect, presentation_plan, write_companions
from event_inventory import validate_events, content_records, validate_ballots, export_sidecars
from build_reviewed_plan import aligned_boundaries
from check_delivery import check
from redub_identity import file_digest, fingerprint
from timeline_tools import render
from tighten_timeline import revise

FFMPEG=next((ROOT/'.video-venv').glob('**/ffmpeg*.exe'))
HISTORY=Path('D:/codex-data/wolf-video/xhs-1221-b812')
FONT='C:/Windows/Fonts/msyhbd.ttc'
def run(*args):
    subprocess.run(list(map(str,args)),check=True)
def local_audio(ident):
    path=HISTORY/'audio'/(ident+'.wav')
    meta=load(path.with_suffix('.json'))
    assert file_digest(path)==meta['audio_sha256']
    with wave.open(str(path)) as stream:
        duration=stream.getnframes()/stream.getframerate()
    return path,meta['recording']['text'],duration

def compose(folder,body,items,plan):
    audio,text,duration=local_audio('u0000')
    results=[__import__('json').loads(s) for s in (HISTORY/'redub-asr.jsonl').read_text(encoding='utf-8-sig').splitlines() if s]
    row=next(r for r in results if r['id']=='u0000' and r.get('prepared_audio_sha256')==file_digest(audio))
    clock,ratio=aligned_boundaries(text,row['segments'],0,duration)
    clock_path=folder/'clock.json'
    save(clock_path,dict(text=text,boundaries=clock.tolist(),audio_sha256=file_digest(audio),
                   evidence={'source':row['key'],'match':ratio,'scope':'existing ASR, no listening approval'}))
    config=folder/'packaging.json'
    w,h=plan['resolution']
    spec=dict(schema_version=1,font=FONT,opening=[dict(id='preview-a',kind='context',duration=3,
        narration=dict(speaker='旁白',voice='Aiden',text=text,audio=str(audio),word_times=str(clock_path),
                       quote_id=items[0]['id']),caption_region=[16,h-164,w-32,132],label_region=[16,24,150,44],
        visual=dict(event_id='source-start'),evidence=[items[0]['id']])])
    save(config,spec)
    inv=dict(items=items,protected_events=[dict(id='source-start',start=0,end=plan['duration'])])
    resolved=inspect(config,plan,inv)
    result=load(package(body,plan,resolved,FFMPEG,folder/'preview'))
    issues=validate_events(result,inv)+validate_ballots(items)
    if issues: raise ValueError(issues)
    with (folder/'preview/dialogue-map.csv').open(encoding='utf-8-sig') as stream:
        data=list(csv.DictReader(stream))
    assert data[0]['section']=='opening' and data[0]['parent_event_id']==items[0]['id']
    assert [r['id'] for r in data[1:]]==[i['id'] for i in items]
    for before,after in zip(content_records(plan),data[1:]):
        assert abs(float(after['output_start'])-before['output_start']-3)<1e-7
        for field in ['text','id','voter','target','stage','round']:
            assert after[field]==('' if before.get(field) is None else str(before[field]))
    report=check(result,folder/'preview/final.mp4',folder/'preview/subtitles.srt',FFMPEG)
    report.update(body_events=len(items),caption_only=len(plan['caption_events']),
                  full_audio_review=False,scope='Timing proof only. Original audio retained for full-length tests. Not a release.')
    save(folder/'media-check.json',report)
    print('CHECK',folder.name,report['decoded_frames'],report['issues'],flush=True)
    return result,report

def short(folder):
    movie=folder/'fixture.mp4'
    size=(360,640)
    f=ImageFont.truetype(FONT,19)
    # Deliberately irregular source PTS. The vote at 5 seconds is the first blue frame.
    audio,text,duration=local_audio('u0000')
    with av.open(str(movie),'w') as container:
        stream=container.add_stream('libx264',rate=20)
        stream.width,stream.height=size
        stream.pix_fmt='yuv420p'
        stream.codec_context.time_base=Fraction(1,1000)
        for ms in [0,100,210,770,1100,1700,2040,2840,3100,4130,4980,5000,5360,5500,6000,6470,7000,7940,7990]:
            im=Image.new('RGB',size,'#206fc6' if 5000<=ms<5500 else '#142031')
            draw=ImageDraw.Draw(im)
            msg=text if 100<=ms<2040 else ('1 号玩家投给 3 号。' if 5000<=ms<5500 else
                '首投结果，3号 1票。' if 6000<=ms<7000 else '等待' if ms<5000 else '结果已记录')
            draw.text((28,310),msg,font=f,fill='white')
            draw.text((28,65),'时间线验证  /  01',font=f,fill='white')
            vf=av.VideoFrame.from_image(im)
            vf.pts=ms
            vf.time_base=Fraction(1,1000)
            for pkt in stream.encode(vf): container.mux(pkt)
        for pkt in stream.encode(): container.mux(pkt)
    speech=item_for(dict(id='u0000',kind='commentary',eventKind='night',text=text,startedMs=100,endedMs=100+duration*1000,
                         speaker='旁白',voice='Aiden',prepared_audio_sha256=file_digest(audio)))
    items=[speech,vote(),summary('首投结果，3号 1票。')]
    plan=simple_plan(items,8)
    plan.update(resolution=list(size),source=str(movie),source_sha256=file_digest(movie),source_duration=8,
                chapters=[dict(start=5,title='逐票')],input_mode='json',source_audio_available=False)
    plan,mix,_=revise(plan,{},dict(items=items),None,decision((2.5,4.5)))
    info=load(audio.with_suffix('.json'))
    plan['utterances'][0].update(recording=info['recording'],preparation_fingerprint=info['fingerprint'])
    plan['segments'][0].update(kind='voice',audio=dict(id='u0000',offset=.1,duration=duration))
    actual=plan['utterances'][0]
    captions=dict(source_sha256=file_digest(movie),subtitle_region=[12,293,332,69],
        items=[dict(id='u0000',mode='static',text_sha256=fingerprint(text),
              source_start=actual['source_start'],source_end=actual['source_end'])])
    plan['caption_timing_sha256']=fingerprint(captions)
    save(folder/'captions.json',captions)
    save(folder/'plan.json',plan)
    save(folder/'mix.json',mix)
    render(plan,FFMPEG,folder/'picture.mp4')
    run(sys.executable,'-X','utf8','-B',SCRIPTS/'mix_redub.py','--plan',folder/'plan.json',
         '--audio-dir',HISTORY/'audio','--mix',folder/'mix.json','--ffmpeg',FFMPEG,'--picture',folder/'picture.mp4','--out',folder/'body')
    result,report=compose(folder,folder/'body/final.mp4',items,plan)
    times=[]
    for path,expected in [(movie,5),(folder/'body/final.mp4',3),(folder/'preview/final.mp4',6)]:
        with av.open(str(path)) as inp:
            actual=next(float(frame.time) for frame in inp.decode(video=0)
                       if frame.to_ndarray(format='rgb24')[210,108,2]>120)
            assert abs(actual-expected)<=1/20, (path,actual,expected)
            times.append(actual)
    assert result['caption_events'][0]['output_start']==6
    assert '00:00:06,000 --> 00:00:06,500' in (folder/'preview/subtitles.srt').read_text('utf8')
    save(folder/'frame-proof.json',dict(pts=times,srt=6,event=6,source_rate='variable',output_rate=20))
    print('FRAME PROOF',times)
    from check_caption_sync import audit
    proof=folder/'preview'
    result=audit(proof/'presentation-plan.json',proof/'final.mp4',folder/'captions.json',
                 HISTORY/'redub-asr.jsonl',proof/'caption-sync-check.json',audio_dir=HISTORY/'audio',
                 srt_path=proof/'subtitles.srt')
    print('OCR',result['status'],result['coverage'],result['unresolved_count'])
    assert result['coverage']['utterances_scanned']==4
    assert result['coverage']['utterances_expected']==4
    assert all(result['coverage']['frames_by_utterance'].values())
    if report['issues']: raise AssertionError(report['issues'])

def full(folder,label):
    _,video,_,t,_=next(x for x in samples() if x[0]==label)
    items=[item_for(e) for e in t['entries']]
    for e in items:
        e['speaker']=e.get('name') or '旁白'
        if e['id']==items[0]['id']: e['voice']='Aiden'
    with av.open(str(video)) as container:
        duration=container.duration/av.time_base
        source_frames=container.streams.video[0].frames
    # Keep every source event. Only extend the final still to the next whole output frame.
    end=math.ceil(max(duration,items[-1]['source_end'])*20)/20
    plan=simple_plan(items,end)
    plan.update(resolution=[540,960],source=str(video),source_duration=duration,source_sha256=file_digest(video),
                perspective=t['perspective'],recordingId=t['recordingId'],releaseReady=False,
                chapters=[dict(start=e['source_start'],title='第%d夜'%e['round']) for e in items if e.get('eventKind')=='night'])
    save(folder/'source-timing.json',dict(original=duration,source_frames=source_frames,
         last_event_end=items[-1]['source_end'],proxy_end=end,tail_pad=end-duration,delivery_eligible=False))
    save(folder/'plan.json',plan)
    export_sidecars(plan,folder)
    picture=folder/'picture.mp4'
    if not picture.exists(): render(plan,FFMPEG,picture)
    body=folder/'body.mp4'
    if not body.exists():
        run(FFMPEG,'-hide_banner','-loglevel','error','-n','-i',picture,'-i',video,'-map','0:v:0','-map','1:a:0',
            '-c:v','copy','-af','apad','-t',end,'-c:a','aac','-b:a','160k',body)
    result,report=compose(folder,body,items,plan)
    print('FULL',label,len(items),len(result['caption_events']),report['issues'],flush=True)
    if report['issues']: raise AssertionError(report['issues'])

if __name__=='__main__':
    target=Path(sys.argv[1]).resolve()
    for label in sys.argv[2:]:
        folder=target/label
        folder.mkdir(parents=True,exist_ok=True)
        if label=='short': short(folder)
        else: full(folder,label)
