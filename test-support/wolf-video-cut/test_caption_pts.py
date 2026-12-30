import unittest
from copy import deepcopy
from test_timeline import vote, summary
from local_samples import simple_plan
import event_clock
from event_inventory import validate_events,content_records

class VoteSourceProof(unittest.TestCase):
    def test_find_exact_caption_preserve_raw_and_bind_to_changed_frame(self):
        a,b=vote(),summary('首投结果，3号 1票。')
        items=[a,b]
        before=deepcopy(items)
        scans=[dict(time=4.6,text='投票'),dict(time=5.005,text='1号玩家投给4号。'),
               dict(time=5.097,text='1号玩家投给3号。'),dict(time=5.12,text='1号玩家投给3号。'),
               dict(time=6.08,text='首投结果，3号1票。')]
        proof=event_clock.match_captions(items,scans)
        self.assertFalse(proof['unresolved'])
        self.assertEqual(proof['events'][0]['visible_start'],5.097)
        self.assertEqual(proof['events'][0]['source_start'],5)
        plan=simple_plan(deepcopy(items),8)
        event_clock.bind_display_times(plan,proof)
        self.assertEqual(items,before)
        row=content_records(plan)[0]
        self.assertEqual(row['source_start'],5)
        self.assertAlmostEqual(row['output_start'],5.1)
        self.assertAlmostEqual(row['subtitles'][0]['start'],5.1)
        self.assertFalse(validate_events(plan,dict(items=items)))
        row['output_start']+=.051
        self.assertTrue(validate_events(plan,dict(items=items)))
    def test_missing_or_reused_frame_is_not_invented(self):
        items=[vote(),vote(id='copy',at=5.6)]
        result=event_clock.match_captions(items,[dict(time=5.2,text='1号玩家投给3号。')])
        self.assertEqual([r['id'] for r in result['unresolved']],['copy'])
        with self.assertRaisesRegex(ValueError,'unresolved'):
            event_clock.bind_display_times(simple_plan(items,8),result)

    def test_19ms_card_gets_playable_exposure_without_fabricating_a_page(self):
        a,b=vote('x',at=1),vote('y',at=1.6,voter=1)
        raw=[a,b]
        proof=event_clock.match_captions(raw,[dict(time=1.556,text=a['text']),dict(time=1.575,text=b['text'])])
        aligned=event_clock.measured_inventory(dict(items=raw,protected_events=[]),proof,4)
        self.assertEqual(raw[0]['source_start'],1)
        self.assertEqual(aligned['items'][0]['recorded_source_start'],1)
        self.assertEqual(aligned['items'][0]['source_start'],1.556)
        self.assertEqual(aligned['items'][0]['source_end'],1.575)
        self.assertEqual(aligned['items'][0]['display_seconds'],.5)
        self.assertFalse(aligned['items'][0].get('captionPages'))
        self.assertEqual(aligned['protected_events'][0]['start'],1.556)
        plan=event_clock.review_proxy(aligned,4,20)
        self.assertFalse(validate_events(plan,aligned))
        self.assertEqual([r['output_start'] for r in content_records(plan)],[1,1.6])
        self.assertGreaterEqual(content_records(plan)[0]['output_end']-1,.5)
        proof['events'][0]['text']='改过的画面'
        with self.assertRaises(ValueError):
            event_clock.measured_inventory(dict(items=raw),proof,4)
