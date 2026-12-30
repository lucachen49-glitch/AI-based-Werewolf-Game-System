from copy import deepcopy
import tempfile
from pathlib import Path
import unittest
from fractions import Fraction

import av
import numpy as np

from local_samples import simple_plan
from test_timeline import decision,vote,summary
import timeline_tools
from tighten_timeline import revise
from redub_identity import file_digest
from event_inventory import content_records, validate_events
from build_reviewed_plan import build
from caption_timing import inventory_signature

class VariableFrameTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.path=self.root/'test.mp4'
        with av.open(str(self.path),'w') as out:
            st=out.add_stream('libx264',rate=25)
            st.width,st.height=64,96
            st.pix_fmt='yuv420p'
            st.codec_context.time_base=Fraction(1,1000)
            for t in [0,42,500,730,2050,3630,4750,4990,5000,5270,5500,6010,7190,7990]:
                frame=av.VideoFrame.from_ndarray(np.full((96,64,3),240 if 5000<=t<5500 else 20,dtype=np.uint8),format='rgb24')
                frame.pts=t
                frame.time_base=Fraction(1,1000)
                for pkt in st.encode(frame): out.mux(pkt)
            for pkt in st.encode(): out.mux(pkt)
        self.items=[vote(),summary('首投结果，3号 1票。')]
        self.inv=dict(items=self.items,transcript_sha256='fixture',input_mode='json')
        self.plan=simple_plan(self.items,8)
        self.plan.update(resolution=[64,96],source=str(self.path),source_sha256=file_digest(self.path),source_duration=8)

    def test_vfr_25_to_20_no_old_picture_at_same_frame_count(self):
        plan,_,_=revise(self.plan,{},self.inv,None,decision((1,3)))
        out=self.root/'body.mp4'
        timeline_tools.render(plan,'unused',out)
        with av.open(str(out)) as inp:
            times=[float(f.time) for f in inp.decode(video=0) if f.to_ndarray(format='gray').mean()>140]
        self.assertAlmostEqual(times[0],3)
        self.assertEqual(len(times),10)
        self.assertFalse(validate_events(plan,self.inv))
        timeline_tools.assert_render_current(plan,out)
        changed=deepcopy(plan)
        changed['segments'][0]['source_start']=.25
        with self.assertRaisesRegex(ValueError,'stale'):
            timeline_tools.assert_render_current(changed,out)
        out.write_bytes(b'stale')
        with self.assertRaisesRegex(ValueError,'stale'):
            timeline_tools.assert_render_current(plan,out)

    def test_evidenced_gap_build_and_no_implicit_delete(self):
        base={k:self.plan[k] for k in ('resolution','source','source_duration','fps')}
        gaps=[dict(index=i,keep=keep,reviewed=True,evidence='test',reason='checked',category='api_wait',
                   review_status='sampled_frames') for i,keep in enumerate([[[0,1],[3,5]],[[5.5,6]],[[7,8]]])]
        evidence=dict(captions=dict(items=[],transcript_sha256='fixture',inventory_signature=inventory_signature(self.items),
                                   source_sha256=file_digest(self.path)),redub=[])
        plan=build(self.inv,self.root,evidence,dict(base,gaps=gaps))
        self.assertFalse(timeline_tools.validate(plan,self.inv)['issues'])
        self.assertEqual(content_records(plan)[0]['output_start'],3)
        self.assertEqual(plan['cuts'][0]['output_start'],1)
        self.inv['protected_events']=[dict(id='hunter-shot',start=1.2,end=1.5)]
        with self.assertRaisesRegex(ValueError,'hunter-shot'):
            build(self.inv,self.root,evidence,dict(base,gaps=gaps))
        gaps[0].pop('category')
        with self.assertRaisesRegex(ValueError,'wait'):
            build(self.inv,self.root,evidence,dict(base,gaps=gaps))
