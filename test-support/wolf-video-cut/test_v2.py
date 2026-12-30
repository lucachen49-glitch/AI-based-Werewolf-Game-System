"""Production number parser checks with independently specified expectations."""
import os,sys,unittest
from pathlib import Path
scripts=Path(os.environ.get('WOLF_CUT_SCRIPTS',Path.home()/'.codex/skills/wolf-video-cut/scripts'))
sys.path.insert(0,str(scripts))
import game_numbers as numbers
class Reading(unittest.TestCase):
    def test_same_unit(self):
        self.assertEqual([n['value'] for n in numbers.number_tokens('1、2、7号')],[1,2,7])
        for invalid in ('2、1、7号','1、7号','3、2、7号'):
            self.assertFalse(numbers.compare('1、2、7号',invalid)['matched'])
        self.assertTrue(numbers.compare('1、2、7号','一、二、七 号')['matched'])

    def test_short_and_ordinary(self):
        for text,seq in [('投10',[10]),('5真、10狼',[5,10]),('7守6，9刀8',[7,6,9,8]),('一心一意，在2026年',[])]:
            self.assertEqual([n['value'] for n in numbers.number_tokens(text)],seq)
        self.assertEqual([n['meaning'] for n in numbers.number_tokens('第3轮，2人，2票')],['round','count','count'])
