import unittest
import sys
from pathlib import Path
import os
sys.path.insert(0, os.environ['WOLF_CUT_SCRIPTS'])
from game_numbers import number_tokens,compare,spoken_text,speak_number,normalize_reading

class NumberSemantics(unittest.TestCase):
    def test_werewolf_phrases_keep_order_and_meaning(self):
        cases={
          '投10': [(10,'seat')],
          '昨投12': [(12,'seat')],
          '5真、10狼': [(5,'seat'),(10,'seat')],
          '7守6，9刀8': [(7,'seat'),(6,'seat'),(9,'seat'),(8,'seat')],
          'PK复投，3号投给8号': [(3,'seat'),(8,'seat')],
          '这轮有5票': [(5,'count')],
          '第2轮': [(2,'round')],
        }
        for text,expected in cases.items():
            self.assertEqual([(r['value'],r['meaning']) for r in number_tokens(text)],expected,text)

    def test_daily_and_idiom_numbers_are_not_seat_numbers(self):
        self.assertEqual(number_tokens('今天状态很好'),[])
        self.assertEqual([(r['value'],r['meaning']) for r in number_tokens('一心一意')],[])
        self.assertEqual(number_tokens('房间有12个人'),[{'value':12,'unit':'人','meaning':'count'}])

    def test_spoken_text_expands_arabic_without_changing_raw(self):
        item={'text':'投10号，昨投12号','voice':'Aiden','speaker':'旁白'}
        self.assertEqual(spoken_text(item),'投十号，昨投十二号')
        self.assertEqual(item['text'],'投10号，昨投12号')

    def test_swapping_order_is_a_mismatch(self):
        self.assertFalse(compare('7守6，9刀8','7守6，8刀9')['matched'])
        self.assertEqual(normalize_reading('10号'),normalize_reading('十号'))
        self.assertEqual(speak_number(12),'十二')

