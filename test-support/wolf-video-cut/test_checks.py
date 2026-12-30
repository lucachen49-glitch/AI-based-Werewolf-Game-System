from pathlib import Path
import tempfile
import unittest

from local_samples import simple_plan
from test_timeline import vote,summary
from event_inventory import export_sidecars, content_records
from check_caption_sync import prepare_items, DEFAULTS, inspect_ocr
import check_delivery
from release_gate import assess

class MediaChecks(unittest.TestCase):
    def setUp(self):
        self.items=[vote(),summary('首投结果，3号 1票。')]
        self.plan=simple_plan(self.items,8)
        self.plan['resolution']=[360,640]
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.settings={**DEFAULTS,'regions':{'caption_only':[0,270,350,100]}}

    def test_ballots_are_scanned_with_source_and_output_clock(self):
        items,findings=prepare_items(self.plan,dict(items=[]),[],self.settings,[360,640],self.root)
        self.assertFalse(findings)
        self.assertEqual([i['utterance']['id'] for i in items],['vote','summary-initial'])
        samples=[dict(id='vote',frame='x',time=5.2,path='',score=30)]
        for bad in ('1号玩家投给4号。',''):
            findings,_=inspect_ocr(items,samples,[dict(frame='x',text=bad)],self.settings)
            self.assertEqual(findings[0]['id'],'vote')
            self.assertEqual(findings[0]['source_time'],5.2)
        self.assertFalse(inspect_ocr(items,samples,[dict(frame='x',text='1号玩家投给3号。')],self.settings)[0])

    def test_csv_and_srt_edit_block_release(self):
        export_sidecars(self.plan,self.root)
        self.assertEqual(check_delivery.check_sidecars(self.plan,self.root),[])
        for filename,a,b in [('dialogue-map.csv','1 号玩家','2 号玩家'),('subtitles.srt','05,000','05,002')]:
            export_sidecars(self.plan,self.root)
            path=self.root/filename
            path.write_text(path.read_text('utf-8-sig').replace(a,b),encoding='utf8')
            issues=check_delivery.check_sidecars(self.plan,self.root)
            self.assertTrue(any(x.get('id')=='vote' and x.get('source_start')==5 for x in issues),issues)

    def test_long_wait_at_edge_not_invisible(self):
        self.plan['duration']=16
        video=self.root/'demo.mp4'
        video.write_bytes(b'fixture')
        result=assess(self.plan,dict(items=self.items),video,{})
        self.assertIn('long_gap_review',[r['kind'] for r in result['issues']])
        self.assertFalse(result['release_ready'])
