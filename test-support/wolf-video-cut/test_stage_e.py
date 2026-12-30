import os
import sys
import unittest

sys.path.insert(0, os.environ['WOLF_CUT_SCRIPTS'])
from presentation_contract import sanitize_public_replay, build_cover_variant


class PresentationContractTest(unittest.TestCase):
    def test_public_replay_removes_private_events_and_roles_before_reveal(self):
        snapshot = {
            'gameId': 'g2',
            'perspective': 'public',
            'events': [
                {'id': 'night', 'private': True, 'visibility': 'god', 'kind': 'wolf'},
                {'id': 'speech', 'visibility': 'public', 'text': '公开发言'},
                {'id': 'reveal', 'visibility': 'public', 'kind': 'winner', 'revealedRoles': {'8': '狼人'}},
            ],
            'players': [{'seat': 8, 'role': '狼人'}],
        }
        result = sanitize_public_replay(snapshot)
        self.assertEqual([row['id'] for row in result['events']], ['speech', 'reveal'])
        self.assertNotIn('role', result['players'][0])

    def test_cover_variant_keeps_evidence_lineage_and_separates_series(self):
        row = build_cover_variant({'target_platform': 'bili', 'series': False, 'game_id': 'g2'}, [3, 8], [{'event_id': 'e1', 'text': '争议'}])
        self.assertEqual(row['layout'], 'episode_conflict')
        self.assertEqual(row['evidence_ids'], ['e1'])


if __name__ == '__main__':
    unittest.main()
