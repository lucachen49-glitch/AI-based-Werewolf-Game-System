import os
import sys
import unittest

sys.path.insert(0, os.environ['WOLF_CUT_SCRIPTS'])
from production_manager import resume_pipeline, preview_storage_cleanup
from season_stats import aggregate_season
from content_review import review_content


class ProductionManagerTest(unittest.TestCase):
    def test_resume_only_failed_or_changed_and_never_deletes_source(self):
        pipeline = {
            'steps': {
                'import': {'status': 'passed', 'fingerprint': 'a'},
                'voice': {'status': 'failed', 'fingerprint': 'b', 'charged': True},
            },
            'source_paths': ['D:/wolf-video/output/recordings/g2.mp4'],
        }
        result = resume_pipeline(pipeline, {'import': 'a', 'voice': 'c'})
        self.assertEqual(result['rerun'], ['voice'])
        self.assertTrue(result['pipeline']['steps']['voice']['charged'])
        self.assertEqual(result['protected_paths'], pipeline['source_paths'])

    def test_storage_cleanup_is_preview(self):
        result = preview_storage_cleanup(
            'D:/wolf-video',
            [
                {'path': 'D:/wolf-video/tmp/a', 'kind': 'cache', 'age_days': 40, 'bytes': 3},
                {'path': 'D:/wolf-video/output/recordings/g2.mp4', 'kind': 'original', 'age_days': 40, 'bytes': 4},
            ],
            older_than_days=14,
        )
        self.assertFalse(result['apply'])
        self.assertEqual([row['path'] for row in result['reclaimable']], ['D:/wolf-video/tmp/a'])


class SeasonContentTest(unittest.TestCase):
    def test_season_deduplicates_and_content_keeps_unknown(self):
        season = aggregate_season([
            {'game_id': 'g1', 'status': 'complete', 'winner': '好人', 'players': [{'character_id': 'aries', 'role': '平民', 'alive': True}]},
            {'game_id': 'g1', 'status': 'complete', 'winner': '好人', 'source': 'xhs', 'players': [{'character_id': 'aries', 'role': '平民', 'alive': True}]},
        ])
        self.assertEqual(season['counted_games'], 1)
        reviewed = review_content([{'game_id': 'g1', 'target_platform': 'xhs', 'metrics': {'views': None}}], target_platform='xhs')
        self.assertEqual(reviewed['rows'][0]['metrics']['views'], '未知')


if __name__ == '__main__':
    unittest.main()
