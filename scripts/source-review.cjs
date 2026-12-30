const {resolveSource,mapSource}=require('../zodiac-source.cjs')
const {createReplay,scanReplayLeaks}=require('../perspective-replay.cjs')
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
const dest=process.argv[2],rows=require('../output/zodiac-review/final/audit-1226-a/games-audit.json').summary
for(const {recording:id,n,game} of rows){
 const dir=path.join(dest,'inputs','N'+n)
 fs.mkdirSync(dir,{recursive:true})
 const raw=require('../output/recordings/'+id+'/transcript.json')
 const job=require('../output/recordings/'+id+'/recording.json')
 const {transcript:t,changes,links,snapshot}=resolveSource(id)
 assert.equal(game,t.gameId)
 assert.deepEqual(mapSource(t,job,snapshot).transcript,t)
 const pub=createReplay(t),god=createReplay(t,{perspective:'god'})
 assert.deepEqual(scanReplayLeaks(pub),[])
 assert.deepEqual(pub.events,god.events.filter(e=>e.visibility==='public'))
 assert.deepEqual(pub.outcome,god.outcome)
 assert.equal(pub.outcome.winner,snapshot.winner)
 assert.equal(pub.events.length+pub.excluded.length,raw.entries.length)
 if(changes.length){assert.throws(()=>createReplay(raw));assert.throws(()=>mapSource(raw,job,{...snapshot,logs:[]}))}
 for(const [name,data] of Object.entries({transcript:t,changes,links,public:pub,god}))fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(data,null,2))
 console.log(n,links.length,changes.length,pub.events.length,govDetails(t,govCount(god)))
}
function govCount(god){return god.events.filter(e=>e.visibility==='god').length}
function govDetails(t,privateCount){return {privateCount,needsRebuild:t.needsRebuild}}
