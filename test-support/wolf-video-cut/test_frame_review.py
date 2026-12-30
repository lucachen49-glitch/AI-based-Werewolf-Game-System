import tempfile
import unittest
from pathlib import Path
from local_samples import save
from redub_identity import file_digest
import measure_vote_frames as measure
from test_timeline import vote

class FrameReview(unittest.TestCase):
    def test_only_bound_candidate_can_resolve_ocr_and_preserves_raw(self):
        with tempfile.TemporaryDirectory() as d:
            frame=Path(d)/'frame.jpg'
            frame.write_bytes(b'local frame test')
            row=vote()
            candidate=dict(frame='frame.jpg',path=str(frame),time=5.1,image_sha256=file_digest(frame),text='OCR incomplete')
            proof=dict(events=[],unresolved=[dict(id=row['id'],text=row['text'],source_start=5,source_end=5.5,candidates=[dict(frame='frame.jpg')])])
            decision=dict(id=row['id'],verified_text=row['text'],frame_sha256=file_digest(frame),reviewer='offline test',note='Source frame inspected')
            actual=measure.resolve_reviews(proof,[candidate],[decision])
            self.assertFalse(actual['unresolved'])
            self.assertTrue(proof['unresolved'])
            self.assertEqual(actual['events'][0]['visible_start'],5.1)
            self.assertEqual(actual['events'][0]['method'],'frame_review')
            decision['frame_sha256']='wrong'
            with self.assertRaises(ValueError):
                measure.resolve_reviews(proof,[candidate],[decision])

    def test_missing_measurements_are_not_release_approval(self):
        from release_gate import assess
        from local_samples import simple_plan
        with tempfile.TemporaryDirectory() as d:
            video=Path(d)/'a.mp4'
            video.write_bytes(b'test')
            row=vote()
            result=assess(simple_plan([row],8),dict(items=[row]),video,{})
            self.assertIn('current_vote_frame_measurements_required',[r['kind'] for r in result['issues']])

