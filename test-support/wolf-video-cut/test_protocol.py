import copy
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

import av
import numpy as np
from local_samples import ROOT, SCRIPTS, load
from import_transcript_json import normalize
from release_gate import assess

FIXTURE = ROOT/'test-support/recording-v3.json'

def sample_movie(path):
    with av.open(str(path), 'w') as out:
        stream=out.add_stream('libx264',rate=10)
        stream.width,stream.height=64,96
        stream.pix_fmt='yuv420p'
        for i in range(30):
            frame=av.VideoFrame.from_ndarray(np.full((96,64,3),i,dtype='uint8'),format='rgb24')
            for pkt in stream.encode(frame):
                out.mux(pkt)
        for pkt in stream.encode():
            out.mux(pkt)

class ProtocolTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        print('Skill scripts:', SCRIPTS)
        cls.tmp=tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.tmp.cleanup)
        cls.root=Path(cls.tmp.name)
        cls.video=cls.root/'fixture.mp4'
        sample_movie(cls.video)
        paths=json.loads(subprocess.check_output(['node','test-support/recording-bridge.cjs',str(cls.root),str(cls.video)],cwd=ROOT))
        cls.path=Path(paths['disk'])
        cls.movie=Path(paths['video'])
        cls.data=load(cls.path)

    def test_game_disk_download_import(self):
        raw=self.data
        self.assertEqual(raw,load(self.root/'download.json'))
        t=normalize(raw,self.movie,self.path,0)
        self.assertEqual(t['eventSchemaVersion'],4)
        self.assertTrue(t['materialReady'])
        self.assertFalse(t['releaseReady'])
        self.assertTrue(t['complete'])
        self.assertEqual(t['manifest'],raw['manifest'])
        self.assertEqual(t['perspective'],'public')
        self.assertEqual(t['recordingStatus'],'ready')
        self.assertEqual([i['audio_mode'] for i in t['entries']],['voice','caption_only','caption_only'])
        self.assertEqual([i['id'] for i in t['entries']],['line','vote','summary'])
        self.assertEqual(t['entries'][0]['character_id'],'aries')
        self.assertEqual(t['entries'][0]['spoken_text'],'🙂我投十号。')
        self.assertEqual(t['entries'][0]['captionPages'],raw['entries'][0]['captionPages'])
        self.assertIsNone(t['entries'][1]['target'])

    def test_legacy_migration_never_edits_source(self):
        raw=load(FIXTURE)
        raw['entries'][1]['audioMode']='voice'
        raw['entries'][0]['eventFingerprint']='original'
        before=copy.deepcopy(raw)
        result=normalize(raw,self.video,FIXTURE,0)
        self.assertEqual(before,raw)
        self.assertTrue(result['archiveReadable'])
        self.assertFalse(result['materialReady'])
        self.assertTrue(result['migration'])
        self.assertEqual(result['entries'][1]['audio_mode'],'caption_only')
        self.assertEqual(result['entries'][0]['raw']['eventFingerprint'],'original')
        self.assertNotEqual(result['entries'][0]['eventFingerprint'],'original')
        self.assertTrue(any(w['type']=='missing_manifest' for w in result['warnings']))

    def test_new_conflicts_include_id(self):
        for i,key,value in [(0,'characterId','cancer'),(0,'text','改稿'),(1,'target',3),(1,'audioMode','voice'),(1,'voter',False),(0,'spokenText','过期')]:
            raw=copy.deepcopy(self.data)
            raw['entries'][i][key]=value
            with self.subTest(key=key), self.assertRaisesRegex(ValueError,raw['entries'][i]['id']):
                normalize(raw,self.movie,self.path,0)
        for field,value in [('status','failed'),('recordingId','bad'),('complete',False),('mediaSha256','old')]:
            raw=copy.deepcopy(self.data)
            raw['manifest'][field]=value
            with self.subTest(field=field), self.assertRaisesRegex(ValueError,'manifest|recording'):
                normalize(raw,self.movie,self.path,0)
        with self.assertRaisesRegex(ValueError,'recording'):
            normalize(self.data,self.video,self.path,0)

    def test_release_blocks_missing_manifest(self):
        result=assess(dict(utterances=[],duration=2),dict(items=[]),self.video,{})
        self.assertIn('recording_manifest_required',[r['kind'] for r in result['issues']])
        self.assertFalse(result['release_ready'])
