'use strict';
const PRIVATE_KINDS=new Set(['hunter','night-cue','guard','wolf','seer','save','poison','witch-idle'])
const PUBLIC_KINDS=new Set(['speech','dialogue','vote','vote-reveal','vote-summary','night','dawn','discussion','voting','pk','exile','no-exile','winner','no-winner','hunter-result','start','reveal'])
const fields=['id','sequence','round','stage','seat','name','voter','target','publicOrder','startedMs','endedMs','characterId','audioMode','replyTo']
function createReplay(snapshot={}, {perspective='public',through=Infinity}={}){
 if(!['god','public'].includes(perspective))throw Error('未知视角')
 const source=snapshot.entries||snapshot.events||snapshot.logs||snapshot.publicEvents||[]
 const events=[],excluded=[]
 const recording=!!snapshot.entries||source.some(e=>e.eventKind)
 const legacy=snapshot.eventSchemaVersion<=3
 let revealAt=null
 for(const [index,e] of source.entries()){
  const order=e.sequence??e.publicOrder??index
  if(order>through)continue
  const k=e.eventKind??(e.kind==='dialogue'?'dialogue':e.kind)
  const secret=PRIVATE_KINDS.has(k)
  const reject=reason=>excluded.push({id:e.id,reason})
  if(recording&&(!k||(!secret&&!PUBLIC_KINDS.has(k))||!legacy&&!['public','god'].includes(e.visibility)||
    !legacy&&(secret!==(e.visibility==='god'))||e.phase==='hunter'&&!['hunter','hunter-result','exile','dawn'].includes(k)||
    e.kind==='commentary'&&/猎人可选择开枪/.test(e.text)&&k!=='hunter'))throw Error('需要隔离的类型或可见范围 '+e.id)
  if(secret||e.private||e.visibility==='god'||e.visibility==='private'){
   if(!secret||perspective!=='god'){reject('非本视角授权');continue}
  }
  if(!recording&&!PUBLIC_KINDS.has(k)&&!secret&&!e.publicText&&!Number.isInteger(e.publicOrder)){reject('无公开依据');continue}
  const row={kind:k,eventKind:k,visibility:secret?'god':'public',text:String((secret?e.godText:e.publicText)??e.text??'')}
  for(const key of fields)if(key in e&&(e[key]===null||['string','number'].includes(typeof e[key])))row[key]=e[key]
  if(['winner','no-winner','reveal'].includes(k)){
   if(recording&&e.phase!=='ended')throw Error('未到终局 '+e.id)
   revealAt=order
   if(e.revealedRoles)row.revealedRoles=Array.isArray(e.revealedRoles)?e.revealedRoles.map(String):Object.fromEntries(Object.entries(e.revealedRoles).map(([s,r])=>[s,String(r)]))
  }
  events.push(row)
 }
 const roles=snapshot.entries?.find(e=>e.eventKind==='winner')?.revealedRoles
 const players=(snapshot.cast||snapshot.players||[]).map(p=>({seat:p.seat,id:p.id,name:p.name,sign:p.sign,...(perspective==='god'?{role:p.role??roles?.[p.seat]}:{})}))
 const end=events.find(e=>e.kind==='winner')
 return {players,events,excluded,perspective,replaySource:snapshot.gameId||snapshot.recordingId||null,outcome:end?{winner:snapshot.winner||end.text.split('阵营')[0]}:null,revealAt,aiRequests:0}
}
function scanReplayLeaks(replay={}){
 const issues=[]
 if(!replay.events?.length)issues.push({kind:'empty'})
 if(replay.perspective!=='public')return issues
 if(replay.players?.some(p=>'role'in p))issues.push({kind:'role_before_reveal'})
 for(const e of replay.events||[]){
 if(PRIVATE_KINDS.has(e.kind)||e.visibility!=='public'||(e.kind!=='dialogue'&&e.kind!=='speech'&&/猎人可选择开枪|狼队最终确定|请睁眼，请选择/.test(e.text)))issues.push({id:e.id,kind:'private'})
 for(const key of Object.keys(e))if(![...fields,'kind','eventKind','visibility','text',...(['winner','reveal','no-winner'].includes(e.kind)?['revealedRoles']:[])].includes(key))issues.push({id:e.id,key})
 }
 return issues
}
const perspectiveReplayApi={PRIVATE_KINDS,createReplay,scanReplayLeaks}
if(typeof module==='object'&&module.exports)module.exports=perspectiveReplayApi
else globalThis.NightfallReplay=perspectiveReplayApi
