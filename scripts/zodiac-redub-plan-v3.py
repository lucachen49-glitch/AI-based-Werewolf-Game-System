"""Build a traceable local redub plan for the N4-H1 number-reading repair."""
import json
import sys
from pathlib import Path

root = Path(sys.argv[1]).resolve()
ed = json.loads((root / 'edition.json').read_text(encoding='utf8'))
tl = json.loads((root / 'timeline.json').read_text(encoding='utf8'))
asr = json.loads((root / 'asr.json').read_text(encoding='utf8'))
targets = []
for row in asr:
    text = row.get('text', '')
    if row.get('matched') is False and '号' in text:
        item = next(x for x in tl['items'] if x['id'] == row['id'])
        targets.append({
            'id': row['id'], 'text': text, 'sourceStart': item['sourceStart'], 'sourceEnd': item['sourceEnd'],
            'recognized': row.get('recognized'), 'expectedNumbers': row.get('expected_numbers', []),
            'status': '待局部重录', 'reason': 'ASR 报号序列与原文不一致',
        })
manual = {
    'N4-H1': {
        'window': [47.917, 73.250], 'focus': [56.0, 63.0],
        'spokenEdits': [
            {'source': '9号，6、7号', 'spoken': '九号，六号、七号'},
            {'source': '1、2号', 'spoken': '一号和二号'},
        ], 'preserveOriginalSubtitles': True,
    }
}
payload = {
    'sourceEdition': root.name, 'manualRepair': manual, 'asrNumberMismatches': targets,
    'audioAuthorization': 'unconfirmed', 'finalMix': 'not_generated',
    'continuousListen': False, 'releaseReady': False,
}
(root / 'redub-plan.json').write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf8')
print(json.dumps({'targetCount': len(targets), 'manualWindow': manual['N4-H1']['window'], 'releaseReady': False}, ensure_ascii=False))
