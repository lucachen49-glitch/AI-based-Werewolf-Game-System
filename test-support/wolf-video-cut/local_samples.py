"""Read-only local integration checks. Evidence is kept below ignored output/."""
import csv
import json
import os
from collections import Counter
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = Path(os.environ.get('WOLF_CUT_SCRIPTS', Path.home()/'.codex/skills/wolf-video-cut/scripts')).resolve()
sys.path.insert(0, str(SCRIPTS))
from creative_package import presentation_plan, write_companions
from event_inventory import CAPTION_EVENTS, content_records, export_sidecars, event_identity
from game_numbers import groups, ARABIC
from tighten_timeline import revise

SAMPLES = ['b812a253-6ffd-4548-9e60-052ea903f14c', 'c2edc11e-4cd7-4459-a616-15f0474ac32c',
           'b302c42c-c0c9-4491-86f2-5148dbd70d6c']
HISTORY = Path('D:/狼人杀剪辑/20-星座十二人小红书-20261220')
def load(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))
def save(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False),encoding='utf8')
def samples():
    for n, key in enumerate(SAMPLES, 1):
        parent = ROOT/'output/recordings'
        video, = parent.glob(f'*-{key}.mp4')
        path = parent/key/'transcript.json'
        t, job = load(path), load(path.with_name('recording.json'))
        assert video.stat().st_size and t['recordingId'] == job['id'] == key
        yield 'G'+str(n), video, path, t, job
def completed():
    for path in sorted((ROOT/'logs/agent-games').glob('*.jsonl'),key=lambda p:p.stat().st_mtime,reverse=True):
        rows=[json.loads(line) for line in path.read_text(encoding='utf8').splitlines() if line.strip()]
        last=next((r for r in reversed(rows) if r['event']=='game_completed'), None)
        if last and last['snapshot'].get('winner'):
            yield last['gameId'], last['snapshot'], rows
def item_for(e):
    cap=e['kind']=='commentary' and e.get('eventKind') in CAPTION_EVENTS
    a,b=e['startedMs']/1000,e['endedMs']/1000
    item={**e, 'json_entry_id':e['id'],'character_id':e.get('characterId'),
          'audio_mode':'caption_only' if cap else 'voice','source_start':a,'source_end':b,
          'output_start':a,'output_end':b,'subtitles':[dict(start=a,end=b,text=e['text'])]}
    item['event_fingerprint']=event_identity(item)
    return item
def simple_plan(items, duration):
    return dict(fps=20,duration=duration,segments=[dict(id='base',kind='transition',duration=duration,
        source_start=0,source_end=duration,output_start=0,output_end=duration,knots=[[0,0],[duration,duration]])],
        cuts=[],utterances=[i for i in items if i['audio_mode']=='voice'],
        caption_events=[i for i in items if i['audio_mode']=='caption_only'])
def example_cut():
    e=dict(id='vote-5s',kind='commentary',eventKind='vote-reveal',voter=0,target=None,
           text='1 号玩家弃票。',startedMs=5000,endedMs=6000,round=1,stage='initial')
    item=item_for(e)
    plan=simple_plan([item],8)
    decisions=dict(plan_sha256='baseline',cuts=[dict(segment_id='base',start_frame=20,end_frame=60,
                    reason='已核实等待',review_status='sampled_frames',evidence='test-frames',category='api_wait')])
    return revise(plan,{},dict(items=[item]),None,decisions)[0]
def main(out):
    report={'scripts':str(SCRIPTS),'recordings':{},'history':{}}
    misses=[]
    for label,video,path,t,job in samples():
        folder=out/label
        folder.mkdir(parents=True, exist_ok=True)
        items=[item_for(e) for e in t['entries']]
        dialog=[e for e in items if e['kind']=='dialogue']
        plan=simple_plan(items, int(items[-1]['source_end'])+1)
        export_sidecars(plan,folder)
        spec=dict(opening_duration=3,shots=[],fingerprint='test',bindings={},effects=[],spec={})
        edited=presentation_plan(plan,spec)
        write_companions(folder,edited,spec)
        with (folder/'dialogue-map.csv').open(encoding='utf-8-sig') as f:
            mapped=list(csv.DictReader(f))
        mismatches=json.loads(subprocess.check_output(['node','-e',
          "const m=require('./recording-manifest.cjs'),t=require(process.argv[1]);console.log(JSON.stringify(t.entries.filter(e=>e.kind==='dialogue'&&e.eventFingerprint!==m.eventFingerprint(e)).length))",str(path)],cwd=ROOT))
        numbers=0
        for e in dialog:
            text=e['text']
            spans=[m.span() for m in groups(text)]
            for m in ARABIC.finditer(text):
                numbers+=1
                if not any(a<=m.start() and m.end()<=b for a,b in spans):
                    misses.append(dict(id=e['id'],sample=label,position=m.start(),value=m.group(),context=text[max(0,m.start()-6):m.end()+6]))
        report['recordings'][label]=dict(id=job['id'],record=job['status'],disk=t['recordingStatus'],complete=job['complete'],
            video=video.name,events=len(items),voices=len(plan['utterances']),captions=len(plan['caption_events']),
            ballots=sum(e.get('eventKind')=='vote-reveal' for e in items),dialogue=len(dialog),
            missing_pages=sum(not e.get('captionPages') for e in dialog),fingerprint_diff=mismatches,
            after_opening=len(mapped),unshifted=sum(x['source_start']==x['output_start'] for x in content_records(edited)),digits=numbers)
    report['unmatched_numbers']=len(misses)
    report['vote_after_cut']=example_cut()['caption_events'][0]['output_start']
    stats=Counter()
    for key,s,rows in completed():
        stats['games']+=1
        stats[s['winner']]+=1
        stats['peace']+=any(l['round']==1 and '平安夜' in l['text'] for l in s['logs'][:3])
        for action,targets in [('seer-action',(6,7,8)),('wolf-result',(6,10))]:
            stats[action]+=any(r['round']==1 and r['type']==action and r['data'].get('target') in targets
                              for p in s['privateHistory'] for r in p['entries'])
    report['history']=stats
    a=load(HISTORY/'audio/audio-manifest.json')
    report['audio']=dict(count=len(a),over_1_5=sum(i['speed']>1.5 for i in a))
    save(out/'unmatched.json',misses)
    save(out/'sample-check.json',report)
    print(json.dumps(report,ensure_ascii=False,indent=2))
    assert [r['events'] for r in report['recordings'].values()]==[84,104,134]
    assert all(r['events']==r['after_opening'] and not r['unshifted'] for r in report['recordings'].values())
    assert report['vote_after_cut']==3
if __name__=='__main__':
    main(Path(sys.argv[1]))
