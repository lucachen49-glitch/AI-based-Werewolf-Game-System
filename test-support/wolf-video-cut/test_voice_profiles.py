import copy
import os
import sys
import unittest

sys.path.insert(0, os.environ['WOLF_CUT_SCRIPTS'])
from apply_voice_profiles import apply_profiles


class VoiceProfileMigrationTest(unittest.TestCase):
    def test_character_id_camel_case_is_preserved_and_role_can_change(self):
        inventory = {
            'items': [
                {'id': 'line-1', 'characterId': 'aries', 'speaker': 'A', 'text': '第一句'},
            ]
        }
        bindings = {'bindings': [{'characterId': 'aries', 'role': 1, 'speakers': ['A']}]}
        first = apply_profiles(inventory, bindings)
        self.assertEqual(first['items'][0]['character_id'], 'aries')
        self.assertEqual(first['items'][0]['characterId'], 'aries')
        self.assertEqual(first['items'][0]['voice_binding'], 'character:aries')

        changed = copy.deepcopy(first)
        changed['items'][0]['role'] = '狼人'
        second = apply_profiles(changed, {'bindings': [{'characterId': 'aries', 'role': 2, 'speakers': ['A']}]})
        self.assertEqual(second['items'][0]['character_voice'], first['items'][0]['character_voice'])
        self.assertEqual(second['items'][0]['character_id'], 'aries')


if __name__ == '__main__':
    unittest.main()
