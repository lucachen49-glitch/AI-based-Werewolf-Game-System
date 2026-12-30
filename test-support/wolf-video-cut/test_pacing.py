import os
import sys
from pathlib import Path
sys.path.insert(0, os.environ['WOLF_CUT_SCRIPTS'])
import unittest
from prepare_redub_audio import pacing_report

class PacingReport(unittest.TestCase):
    def test_reports_speed_and_categories_without_hiding_exceptions(self):
        rows = pacing_report([
          {'id':'voice','kind':'dialogue','text':'一二三四五六七八九十','source_duration':2.0,
           'actual_duration':1.0,'characters':10},
          {'id':'vote','kind':'vote-reveal','text':'1号投给2号','source_duration':1.0,
           'actual_duration':1.0,'characters':6},
          {'id':'waiting','kind':'wait','text':'','source_duration':3.0,'actual_duration':3.0,'characters':0},
        ], target_cps=5.2)
        self.assertEqual(rows[0]['category'],'voice')
        self.assertGreater(rows[0]['speed'],1.5)
        self.assertEqual(rows[1]['category'],'vote')
        self.assertEqual(rows[2]['category'],'waiting')
        self.assertTrue(rows[0]['needs_review'])

