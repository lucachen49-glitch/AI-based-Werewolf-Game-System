const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {ZODIAC_VOICE_PROFILES:profiles,bindVoice,blindListenMatrix}=require('../character-voice-profiles.cjs')
const out=process.argv[2],pairs={}
for(const profile of Object.values(profiles)){
 const {voice}=bindVoice({...profile,seat:13-profile.seat,voice:null})
 assert.equal(voice,profile.voice)
 ;(pairs[voice]??=[]).push(profile.characterId)
}
assert.equal(bindVoice({narrator:true}).voice,'Aiden')
const matrix=blindListenMatrix(Object.values(pairs).filter(pair=>pair.length===2))
assert.equal(matrix.length,15)
const lines=JSON.parse(fs.readFileSync(path.join(out,'voices.json')))
for(const [i,row] of matrix.entries()){
 const choices=row.pair.map(id=>lines.find(e=>id===e.characterId&&e.expected.length>=3))
 const common=choices.find(Boolean)
 const x=row.lineType==='adjacent'?choices:[common,common]
 row.code='AB'+(i+1);row.requests=x.map((e,j)=>({characterId:row.pair[j],ref:e?.id,text:e?.text,finalVoice:null}))
 row.confusion=null;row.listener=null
}
fs.writeFileSync(path.join(out,'listening.json'),JSON.stringify({matrix,missingFinalTakes:matrix.length*2,paidCalls:0},null,2))
