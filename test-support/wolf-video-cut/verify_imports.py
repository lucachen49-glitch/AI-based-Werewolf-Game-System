"""Exercise the installed importer and the migration path on original recordings, read-only."""
from collections import Counter
import sys
from pathlib import Path

from local_samples import SCRIPTS, samples, save
from import_transcript_json import normalize, digest
from event_inventory import validate_ballots
from recording_protocol import handoff

def verify(out):
    result=[]
    for label, video, path, t, job in samples():
        before=digest(path)
        imported=normalize(t,video,path,0)
        rows=imported['entries']
        assert before==digest(path)
        assert [e['id'] for e in rows]==[e['id'] for e in t['entries']]
        for a,b in zip(rows,t['entries']):
            assert a['text']==b['text'] and a['raw']==b
            for k in ['voter','target','stage','round','phase','sequence']:
                assert a.get(k)==b.get(k)
        items=[handoff(dict(id=e['id'],json_entry_id=e['id'],text=e['text'],source_start=e['start'],
                   source_end=e['end'],json_seat=e['seat']),e) for e in rows]
        assert not validate_ballots(items)
        assert imported['archiveReadable'] and not imported['materialReady'] and not imported['releaseReady']
        data=dict(label=label,id=job['id'],path=str(path),original_sha256=before,media_sha256=imported['source_sha256'],
              disk=t['recordingStatus'],job=job['status'],complete=job['complete'],input_events=len(rows),
              voice=sum(e['audio_mode']=='voice' for e in rows),caption=sum(e['audio_mode']=='caption_only' for e in rows),
              ballots=sum(e['eventKind']=='vote-reveal' for e in rows),
              missing_dialogue_pages=sum(not e['caption_evidence_complete'] and e['kind']=='dialogue' for e in rows),
              warnings=Counter(w['type'] for w in imported['warnings']))
        save(out/label/'normalized.json',imported)
        save(out/label/'items.json',items)
        result.append(data)
        print(label,data['voice'],data['caption'],data['ballots'],data['warnings'])
    assert [r['input_events'] for r in result]==[84,104,134]
    assert [sum(r[k] for r in result) for k in ('voice','caption','ballots','missing_dialogue_pages')]==[205,117,95,104]
    save(out/'migration-report.json',{'scripts':str(SCRIPTS),'samples':result})
if __name__=='__main__':
    verify(Path(sys.argv[1]))
