import csv
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

from local_samples import item_for, simple_plan, example_cut, load, save
from creative_package import presentation_plan, write_companions, inspect
from event_inventory import content_records, validate_events, validate_ballots, export_sidecars
from tighten_timeline import revise, report

def opening(shots=None, seconds=3):
    return dict(opening_duration=seconds,shots=shots or [],effects=[],spec={},bindings=[],fingerprint='test')

def line(ident='speaker',at=0):
    return item_for(dict(id=ident,kind='dialogue',eventKind='dialogue',text='10号投给谁？',
            name='嘉宾甲',speaker='嘉宾甲',voice='Vivian',characterId='alpha',seat=1,
            startedMs=at*1000,endedMs=(at+1)*1000,round=1))

def vote(id='vote',at=5,voter=0,target=2,stage='initial',**extra):
    text=f'{voter+1} 号玩家'+('弃票。' if target is None else f'投给 {target+1} 号。')
    return item_for(dict(id=id,kind='commentary',eventKind='vote-reveal',text=text,
            startedMs=at*1000,endedMs=(at+0.5)*1000,round=1,stage=stage,voter=voter,target=target,**extra))

def summary(text,stage='initial',at=6):
    return item_for(dict(id='summary-'+stage,kind='commentary',eventKind='vote-summary',text=text,
            startedMs=at*1000,endedMs=(at+1)*1000,round=1,stage=stage))

def decision(*ranges):
    return dict(plan_sha256='first',cuts=[dict(segment_id='base',start_frame=round(a*20),end_frame=round(b*20),
                 reason='空等',evidence='test:hold',category='api_wait',review_status='sampled_frames')
                 for a,b in ranges])

class TimelineTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.items=[line(),vote(),summary('首投结果，3号 1票。'),line('last',10)]
        self.body=simple_plan(self.items,12)
        self.body.update(chapters=[dict(start=5,title='投票')], effects=[dict(start=5,duration=.4)],
                         markers=[dict(start=6,end=7)],sfx=[dict(start=5)])
        self.inv=dict(items=self.items)

    def test_b1_b2_complete_body_and_quote(self):
        a=export_sidecars(self.body,self.root)
        self.assertEqual(a,4)
        source=self.root/'audio.wav'
        source.write_bytes(b'local-test-content')
        shot=dict(id='intro',duration=3,audio_duration=1,start=0,narration=dict(speaker='嘉宾甲',
                  voice='Vivian',text='10号投给谁？',quote_id='speaker'),audio=str(source),
                  evidence=['speaker'],caption_region=[0,0,30,10],word_times='fixture',visual={})
        resolved=opening([shot])
        original=deepcopy(self.body)
        for _ in range(2):
            version=presentation_plan(self.body,resolved)
            self.assertEqual([x['output_start'] for x in content_records(version)],[0,3,8,9,13])
            self.assertEqual(version['utterances'][0]['parent_event_id'],'speaker')
            self.assertEqual(version['utterances'][0]['section'],'opening')
            self.assertFalse(validate_events(version,self.inv))
            self.assertEqual(self.body,original)
            self.assertEqual(version['chapters'][0]['start'],8)
            self.assertEqual(version['effects'][0]['start'],8)
            write_companions(self.root,version,resolved)
            self.assertEqual(load(self.root/'chapters.json')[-1]['start'],8)
            with (self.root/'dialogue-map.csv').open(encoding='utf-8-sig') as f:
                rows=list(csv.DictReader(f))
            self.assertEqual([r['id'] for r in rows],['intro','speaker','vote','summary-initial','last'])
            self.assertEqual(rows[2]['target'],'2')
            self.assertIn('00:00:08,000 --> 00:00:08,500',(self.root/'subtitles.srt').read_text('utf8'))
            version['utterances'][0]['text']='伪造引语'
            self.assertIn('intro',[r.get('id') for r in validate_events(version,self.inv)])
        with self.assertRaises(ValueError):
            presentation_plan(self.body,opening([{**shot,'id':'vote'}]))

    def test_b3_cut_then_package(self):
        plan=example_cut()
        self.assertEqual(plan['caption_events'][0]['output_start'],3)
        event=presentation_plan(plan,opening())['caption_events'][0]
        self.assertEqual((event['source_start'],event['output_start'],event['subtitles'][0]['start']),(5,6,6))

    def test_b4_eligibility_tie_pk_all_player_revote(self):
        first=[vote('v1',voter=0,target=1),vote('v2',voter=1,target=0),
               vote('v3',voter=2,target=None),summary('首投结果，1号 1票，2号 1票，弃票 1票。')]
        pk=dict(stage='pk',pkCandidates=[0,1],eligibleVoters=[2])
        revote=[vote('p3',voter=2,target=0,**pk),summary('PK 复投结果，1号 1票。','pk')]
        self.assertEqual(validate_ballots(first+revote),[])
        all_pk=dict(stage='pk',pkCandidates=[0,1],eligibleVoters=[0,1])
        self.assertEqual(validate_ballots([vote('a',voter=0,target=1,**all_pk),vote('b',voter=1,target=0,**all_pk),
                         summary('PK 复投结果，1号 1票，2号 1票。','pk')]),[])
        for invalid in [[vote('not-eligible',voter=1,target=0,**pk),revote[1]],
                        [vote('wrong-target',voter=2,target=3,**pk),summary('PK 复投结果，4号 1票。','pk')],
                        [vote('missing-voter',eligibleVoters=[0,1]),self.items[2]],
                        [vote('wrong-text',target=2)|{'text':'1号投给4号。'},self.items[2]],
                        [vote(),vote(),self.items[2]],[vote(),summary('首投结果，3号 2票。')],
                        [vote('own',target=0),summary('首投结果，1号 1票。')]]:
            with self.subTest(case=invalid[0]['id']):
                self.assertTrue(validate_ballots(invalid))

    def test_b5_multiple_cuts_independent_versions_all_clocks(self):
        mix=dict(sfx=[{'start':5}],music=[{'start':0,'end':12}])
        d=decision((1,3),(8,9))
        result,new_mix,removed=revise(self.body,mix,self.inv,None,d)
        self.assertEqual([x['output_start'] for x in content_records(result)],[0,3,4,7])
        self.assertEqual(result['chapters'][0]['start'],3)
        self.assertEqual(result['effects'][0]['start'],3)
        self.assertEqual(result['markers'][0],{'start':4,'end':5})
        self.assertEqual(result['sfx'][0]['start'],3)
        self.assertEqual(new_mix['sfx'][0]['start'],3)
        self.assertEqual(new_mix['music'][0]['end'],9)
        self.assertEqual(result['cuts'][0]['output_start'],1)
        self.assertEqual(result['cuts'][1]['output_start'],6)
        self.assertEqual(result['cuts'][0]['removed_seconds'],2)
        self.assertEqual(removed,[(1,3),(8,9)])
        self.assertFalse(validate_events(result,self.inv))
        for length in (1,3,1):
            p=presentation_plan(result,opening(seconds=length))
            self.assertEqual(p['caption_events'][0]['output_start'],3+length)
            self.assertEqual(p['cuts'][0]['output_start'],1+length)
            self.assertFalse(validate_events(p,self.inv))
        self.assertEqual(self.body['caption_events'][0]['output_start'],5)
        with self.assertRaises(ValueError):
            revise(result,mix,self.inv,None,d)

    def test_b6_loss_stale_mutation_occlusion_and_unreviewed_wait(self):
        for mutate in [lambda p:p['caption_events'].pop(0),
                       lambda p:p['caption_events'][0].update(target=None),
                       lambda p:p['caption_events'][0]['subtitles'][0].update(start=5.1),
                       lambda p:p['caption_events'][0].update(output_start=4.9),
                       lambda p:p['caption_events'][0].update(event_fingerprint='stale')]:
            p=deepcopy(self.body)
            mutate(p)
            errors=validate_events(p,self.inv)
            self.assertTrue(any(e.get('id')=='vote' and 'source_start' in e and 'output_start' in e for e in errors),errors)
        d=decision((1,3))
        d['cuts'][0].pop('category')
        with self.assertRaisesRegex(ValueError,'wait|classif'):
            revise(self.body,{},self.inv,None,d)
        with self.assertRaisesRegex(ValueError,'protected'):
            revise(self.body,{},self.inv,None,decision((4,6)))
        self.body.update(resolution=[360,640])
        spec=dict(schema_version=1,protected_regions=[[0,40,64,50]],
                  effects=[dict(type='keyword',region=[10,50,120,60],text='投票',evidence='test',
                                anchor=dict(event_id='vote'))])
        path=self.root/'creative.json'
        save(path,spec)
        with self.assertRaisesRegex(ValueError,'vote.*protected'):
            inspect(path,self.body,dict(self.inv,protected_events=[dict(id='vote',start=5,end=5.5)]))
        self.assertTrue(report(simple_plan([line(),line('last',10)],12),{})['long_gaps_without_reason'])
