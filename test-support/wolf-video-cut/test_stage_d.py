import json
import os
import sys
import unittest

sys.path.insert(0, os.environ['WOLF_CUT_SCRIPTS'])
from production_modes import (
    normalize_content_spec,
    can_reuse_artifact,
    build_variant_record,
    content_spec_from_recording,
)


class ProductionModeTest(unittest.TestCase):
    def test_platform_and_mode_are_independent_and_variant_keeps_lineage(self):
        spec = normalize_content_spec({'target_platform': 'xhs', 'content_mode': 'short_clip', 'source_version': 'g2-v1'})
        row = build_variant_record(spec, [{'id': 'e1', 'reason': '保留争议前提'}])
        self.assertEqual(row['target_platform'], 'xhs')
        self.assertEqual(row['content_mode'], 'short_clip')
        self.assertEqual(row['source_event_ids'], ['e1'])
        self.assertEqual(row['cuts'][0]['reason'], '保留争议前提')

    def test_stale_frame_or_review_cannot_be_reused(self):
        spec = normalize_content_spec({'target_platform': 'douyin', 'content_mode': 'highlights', 'source_version': 'g1-v2'})
        self.assertFalse(can_reuse_artifact({'target_platform': 'douyin', 'content_mode': 'highlights', 'source_version': 'g1-v2', 'frame_version': 'old', 'caption_version': spec['caption_version'], 'title_version': spec['title_version'], 'review_status': 'approved'}, spec))
        self.assertTrue(can_reuse_artifact({'target_platform': 'douyin', 'content_mode': 'highlights', 'source_version': 'g1-v2', 'frame_version': spec['frame_version'], 'caption_version': spec['caption_version'], 'title_version': spec['title_version'], 'review_status': 'approved'}, spec))

    def test_recording_manifest_spec_is_the_single_lineage_source(self):
        manifest = {
            'contentSpec': {
                'target_platform': 'bili',
                'content_mode': 'full_game',
                'source_version': 'g3-v4',
            }
        }
        spec = content_spec_from_recording({'manifest': manifest})
        self.assertEqual(spec['target_platform'], 'bili')
        self.assertEqual(spec['content_mode'], 'full_game')
        self.assertEqual(spec['source_version'], 'g3-v4')


if __name__ == '__main__':
    unittest.main()
