'use strict';
const fs=require('node:fs'),path=require('node:path')
const {digest,eventFingerprint,recordingManifest,recordingState}=require('./recording-manifest.cjs')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
function resolveSource(id,{root=path.join(__dirname,'output/recordings'),logs=path.join(__dirname,'logs/agent-games')}={}){
 if(!uuid.test(id))throw Error('无效录像编号')
 const dir=path.join(root,id),job=read(path.join(dir,'recording.json')),raw=read(path.join(dir,'transcript.json'))
 if(raw.recordingId!==id||job.id!==id||job.status!=='ready'||!job.complete||!raw.entries?.length)throw Error('非完整归档或录像错配')
 let snapshot
 if(raw.eventSchemaVersion>=4){
  if(!uuid.test(raw.gameId)||job.gameId!==raw.gameId||raw.perspective!==job.perspective||raw.complete!==true||raw.manifest?.gameId!==job.gameId||raw.manifest?.mediaSha256!==job.mediaSha256)throw Error('游戏/归档不一致')
  const records=fs.readFileSync(path.join(logs,job.gameId+'.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse)
  const finals=records.filter(e=>e.event==='game_completed'&&e.gameId===raw.gameId&&e.snapshot?.phase==='ended')
  if(finals.length!==1)throw Error('缺少唯一终局')
  snapshot=finals[0].snapshot
 }
 return mapSource(raw,job,snapshot)
}
const seat=n=>Number.isInteger(n)&&n>=0&&n<12?n+1:null
function mapSource(raw,job,snapshot){
 const t=structuredClone(raw),changes=[],links=[],errors=[]
 const current=t.eventSchemaVersion===4
 if(t.recordingId!==job.id||current&&(!snapshot||t.gameId!==job.gameId||t.manifest?.recordingId!==job.id||t.manifest.entries.length!==t.entries.length))throw Error('录制、游戏或清单不匹配')
 const cast=new Map(t.cast.map(x=>[seat(x.seat),x]))
 if(cast.size!==12||cast.has(null)||new Set(t.cast.map(x=>x.id)).size!==12)throw Error('人物座号不唯一')
 const ids=new Set()
 for(const [i,e] of t.entries.entries()){
  if(!e.id||ids.has(e.id)||e.sequence!==i||i&&e.startedMs<t.entries[i-1].startedMs)throw Error('事件序号冲突 '+e.id)
  ids.add(e.id)
  if(!current)continue
  const m=t.manifest.entries[i]
  if(eventFingerprint(e)!==e.eventFingerprint||['id','startedMs','endedMs','audioMode','eventFingerprint'].some(k=>m[k]!==e[k]))throw Error('清单过期 '+e.id)
  if(!e.eventKind){
   const matches=snapshot.logs.map((l,index)=>({...l,index})).filter(l=>l.private===true&&l.round===e.round&&l.phase==='hunter'&&l.phase===e.phase&&l.text===e.text)
   if(matches.length!==1||e.kind!=='commentary'||t.perspective!=='god')throw Error('未知受限事件，隔离 '+e.id)
   const before={eventKind:null,visibility:e.visibility,eventFingerprint:e.eventFingerprint}
   e.eventKind='hunter';e.visibility='god';e.eventFingerprint=eventFingerprint(e)
   changes.push({id:e.id,version:'4.1',anchor:'logs/'+matches[0].index,reason:'唯一同轮同阶段同文的私有猎人提示',before,after:{eventKind:e.eventKind,visibility:e.visibility,eventFingerprint:e.eventFingerprint}})
  }
 }
 if(current){
  const history=snapshot.speechHistory,ballots=snapshot.voteHistory.flatMap(v=>v.ballots.filter(b=>b.eligible).map(b=>({...b,round:v.round,stage:v.stage,publicOrder:v.publicOrder})))
  let speech=0,vote=0,summary=0,last=0
  for(const e of t.entries){
   let anchor,order
   if(e.kind==='dialogue'){
    const h=history[speech];anchor='speechHistory/'+speech++;order=h?.publicOrder
    if(!h||h.id!==e.seat||cast.get(seat(h.id))?.id!==e.characterId||h.text!==e.text||h.round!==e.round||e.stage!==(h.lastWords?'lastWords':h.pk?'pk':'initial'))errors.push({id:e.id,anchor})
   }else if(e.eventKind==='vote-reveal'){
    const b=ballots[vote];anchor='eligibleBallots/'+vote++;order=b?.publicOrder
    if(!b||b.round!==e.round||b.stage!==e.stage||b.seat!==seat(e.voter)||!('target' in e)||(e.target!==null&&!seat(e.target))||b.target!==seat(e.target))errors.push({id:e.id,anchor})
   }else if(e.eventKind==='vote-summary'){
    const h=snapshot.voteHistory[summary];anchor='voteHistory/'+summary++;order=h?.publicOrder
    if(!h||h.round!==e.round||h.stage!==e.stage)errors.push({id:e.id,anchor})
   }else if(e.eventKind==='winner'){
    if(!e.text.includes(snapshot.winner)||snapshot.players.some(p=>e.revealedRoles?.[p.seat-1]!==p.role))errors.push({id:e.id,reason:'终局冲突'})
   }
   if(order!=null&&order<last)errors.push({id:e.id,reason:'公开顺序倒退'})
   if(order!=null)last=order
   links.push({id:e.id,round:e.round,stage:e.stage,phase:e.phase,publicOrder:order,anchor:anchor||'entries/'+e.sequence})
  }
  if(history.length!==speech||ballots.length!==vote||summary!==snapshot.voteHistory.length)errors.push({reason:'数量冲突',speech,vote,summary})
  if(errors.length)throw Error(JSON.stringify(errors))
  if(changes.length)t.migration={version:'4.1',source:digest(raw),changes}
  Object.assign(t,recordingState(job,t.entries),{manifest:recordingManifest(job,t.entries)})
  if(!t.sourceImportable)throw Error('事件不完整，不能导入')
 }
 const players=(snapshot?.players||[]).map(p=>{
  const votes=snapshot.voteHistory.filter(h=>h.eliminated!=null&&h.ballots.some(b=>b.eligible&&b.seat===p.seat&&b.target===h.eliminated))
  const scoreEvidence=votes.map(v=>t.entries.find(e=>e.eventKind==='vote-reveal'&&e.round===v.round&&e.stage===v.stage&&seat(e.voter)===p.seat)?.id)
  const skills=t.entries.filter(e=>e.eventKind==='hunter-result'&&new RegExp('^'+p.seat+'\\s*号猎人.*带走').test(e.text))
  return {...p,characterId:cast.get(p.seat).id,keyVotes:votes.length,skill:skills.length||null,scoreEvidence:[...scoreEvidence,...skills.map(e=>e.id)]}
 })
 return {transcript:t,changes,links,season:snapshot&&{gameId:t.gameId,players,winner:snapshot.winner},snapshot}
}
module.exports={resolveSource,mapSource,seat}
