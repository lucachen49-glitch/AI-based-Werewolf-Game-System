'use strict';
const crypto=require('node:crypto')
const {createReplay,scanReplayLeaks}=require('./perspective-replay.cjs')
const {scoreEvent}=require('./event-scoring.cjs')
const num=e=>e.seat+1
const mentions=(e,n)=>new RegExp('(?:^|\\D)'+n+'\\s*号').test(e.text)
function direct(t){
 const replay=createReplay(t)
 if(scanReplayLeaks(replay).length)throw Error('非公开事件')
 const events=replay.events
 const end=events.at(-1)
 if(!['winner','no-winner'].includes(end?.kind))throw Error('缺少终局')
 const speeches=events.filter(e=>e.kind==='dialogue')
 const groups=[],items=[],rejected=[]
 function add(type,title,question,refs,flags={},bonus=0){
  const sources=Array.from(new Set(refs.filter(Boolean))).map(e=>({id:e.id,round:e.round,seat:e.seat,label:'第 '+e.round+' 轮 · '+(e.kind==='dialogue'?num(e)+' 号':e.kind==='winner'?'终局揭晓':e.kind==='vote-summary'?(e.stage==='pk'?'复投汇总':'首投汇总'):e.kind==='vote-reveal'?'查原票':'公开结算'),startedMs:e.startedMs,endedMs:e.endedMs,kind:e.kind,revealedRoles:e.revealedRoles,text:e.kind==='winner'?'点击查看终局':e.text}))
  if(sources.length<2){rejected.push('缺少可回查证据');return}
  const ids=sources.map(s=>s.id)
  const rank=scoreEvent({...flags,evidenceRefs:ids})
  const item={id:'topic-'+crypto.createHash('sha256').update(JSON.stringify([type,ids])).digest('hex').slice(0,20),
  type,title,question,sourceEventIds:ids,sources,round:sources[0].round,score:rank.score+bonus,
  start:Math.min(...sources.map(e=>e.startedMs)),end:Math.max(...sources.map(e=>e.endedMs)),visiblePerspective:'public',
  earliestReveal:end.startedMs,necessaryContext:sources.slice(0,2).map(e=>e.id),uncertainty:'发言为玩家主张，票型不能证明动机或协商。'}
  if(flags.terminalSkill){item.earliestReveal=refs.at(-1).startedMs;item.necessaryContext=ids;item.revealsAtEventId=refs.at(-1).id;item.sourceFacts=flags.sourceFacts}
  items.push(item)
 }
 const terminal=events.filter(e=>e.kind==='winner')
 for(const win of terminal){
  const shot=events.filter(e=>e.kind==='hunter-result'&&e.sequence<win.sequence).at(-1)
  const casualty=shot&&events.filter(e=>e.kind==='dawn'&&e.sequence<shot.sequence&&e.round===shot.round).at(-1)
  if(!shot||!casualty||!Array.isArray(win.revealedRoles)||win.revealedRoles.length!==12)continue
  const target=Number(shot.text.match(/带走\s*(\d+)\s*号/)?.[1])
  const shooter=Number(shot.text.match(/^(\d+)\s*号猎人/)?.[1])
  if(!target||!shooter||win.revealedRoles[target-1]!=='狼人')continue
  const removed=new Set()
  for(const event of events.filter(e=>e.sequence<shot.sequence)){
   if(event.kind==='exile')for(const match of event.text.matchAll(/(\d+)\s*号/g))removed.add(Number(match[1]))
   if(event.kind==='dawn')for(const match of event.text.matchAll(/(\d+)\s*号/g))removed.add(Number(match[1]))
   if(event.kind==='hunter-result')for(const match of event.text.matchAll(/带走\s*(\d+)\s*号/g))removed.add(Number(match[1]))
  }
  const livingWolves=win.revealedRoles.map((role,index)=>({role,seat:index+1})).filter(p=>p.role==='狼人'&&!removed.has(p.seat))
  const priorExiles=events.filter(e=>e.kind==='exile'&&e.sequence<casualty.sequence)
  const priorShots=events.filter(e=>e.kind==='hunter-result'&&e.sequence<shot.sequence)
  const lastWolf=livingWolves.length===1&&livingWolves[0].seat===target
  const decisive=lastWolf&&priorExiles.length>=2&&priorShots.length===0
  const refs=[casualty,shot,win]
  add('decisive-shot',decisive?'猎人最后一枪带走最后一狼':'猎人开枪改变胜负走向',
   shooter+' 号出局后猎人会选择开枪吗？',refs,
   {argument:true,changesWinner:true,terminalSkill:true,sourceFacts:{shooter,target,lastWolf,priorExiles:priorExiles.length,winner:win.text}},decisive?55:28)
 }
 const ballotSummaries=events.filter(e=>e.kind==='vote-summary'&&e.stage==='initial')
 for(let i=0;i<ballotSummaries.length;i++)for(let j=i+1;j<ballotSummaries.length;j++){
  const first=ballotSummaries[i],second=ballotSummaries[j]
  if(second.round!==first.round+1)continue
  const result1=events.find(e=>e.round===first.round&&e.sequence>first.sequence&&['exile','no-exile'].includes(e.kind))
  const result2=events.find(e=>e.round===second.round&&e.sequence>second.sequence&&['exile','no-exile'].includes(e.kind))
  if(!result1||!result2||result1.kind!=='exile'||result2.kind!=='exile')continue
  const ballots1=events.filter(e=>e.kind==='vote-reveal'&&e.round===first.round&&e.stage==='initial'&&e.sequence<first.sequence)
  const ballots2=events.filter(e=>e.kind==='vote-reveal'&&e.round===second.round&&e.stage==='initial'&&e.sequence<second.sequence)
  const target1=Number(result1.text.match(/(\d+)\s*号/)?.[1]),target2=Number(result2.text.match(/(\d+)\s*号/)?.[1])
  if(!target1||!target2||target1===target2||!ballots1.length||!ballots2.length)continue
  const changes=ballots2.filter(b=>ballots1.some(a=>a.voter===b.voter&&a.target!==b.target)).length
  const roleFacts=end.revealedRoles||{}
  const role1=Array.isArray(roleFacts)?roleFacts[target1-1]:roleFacts[target1]
  const role2=Array.isArray(roleFacts)?roleFacts[target2-1]:roleFacts[target2]
  const identityReversal=role1&&role2&&role1!==role2
  if(!identityReversal&&changes<Math.ceil(Math.min(ballots1.length,ballots2.length)*0.5))continue
  const context1=events.filter(e=>e.kind==='dialogue'&&e.round===first.round&&e.sequence<first.sequence)
  const context2=events.filter(e=>e.kind==='dialogue'&&e.round===second.round&&e.sequence<second.sequence)
  const context=[...context1,...ballots1,first,result1,...context2,...ballots2,second,result2,...events.filter(e=>e.kind==='winner')]
  const ballotsChanged=changes>0
  add('cross-round-reversal','两轮放逐与票型变化：'+target1+' 号到 '+target2+' 号',
   '分别核对两轮原票和发言。两组票型之间出现了哪些可验证变化？',context,
   {argument:true,crossRound:true,sourceFacts:{rounds:[first.round,second.round],targets:[target1,target2],roleFacts:role1&&role2?{[target1]:role1,[target2]:role2}:null,votersChanged:changes,identityReversal,ballotsChanged}},
   25+changes+(identityReversal?15:0))
  const item=items.at(-1)
  item.round=second.round
  item.necessaryContext=[first.id,result1.id,second.id,result2.id]
  item.earliestReveal=events.filter(e=>e.kind==='winner').at(-1)?.startedMs
  item.revealsAtEventId=events.filter(e=>e.kind==='winner').at(-1)?.id
  item.sourceFacts={rounds:[first.round,second.round],targets:[target1,target2],roleFacts:role1&&role2?{[target1]:role1,[target2]:role2}:null,votersChanged:changes,ballots:[ballots1.length,ballots2.length]}
 }
 for(const summary of events.filter(e=>e.kind==='vote-summary')){
  const same=e=>e.round===summary.round&&e.stage===summary.stage
  const ballots=events.filter(e=>same(e)&&e.kind==='vote-reveal'&&e.sequence<summary.sequence)
  const live=ballots.filter(e=>e.target!=null)
  const counts={}
  for(const b of live)counts[b.target]=(counts[b.target]||0)+1
  const targets=Object.keys(counts).map(Number)
  const lines=speeches.filter(e=>same(e)&&e.sequence<summary.sequence)
  const result=events.find(e=>e.round===summary.round&&e.sequence>summary.sequence&&['exile','no-exile'].includes(e.kind))
  if(!ballots.length||new Set(ballots.map(e=>e.voter)).size!==ballots.length){rejected.push(summary.id);continue}
  groups.push({summary,ballots,live,targets,counts,lines,result})
  if(live.length===1&&ballots.length>1&&result?.kind==='exile'){
   const b=live[0],claim=lines.find(e=>e.seat===b.voter&&mentions(e,b.target+1))
   const context=claim&&lines.filter(e=>e.sequence<claim.sequence&&mentions(claim,num(e))&&mentions(e,b.target+1)).at(-1)
   if(context){
    const answer=speeches.find(e=>e.round===summary.round+1&&e.seat===b.voter&&/投/.test(e.text))
    add('single','全桌只投出一票，你会跟吗？',num(claim)+' 号追问了 '+num(context)+' 号，为什么把票投给 '+(b.target+1)+' 号？',[context,claim,b,summary,result,answer,end],{argument:true},25)
   }
  }
  const leader=targets.sort((a,b)=>counts[b]-counts[a])[0]
  const line=lines.find(e=>mentions(e,leader+1))
  if(line)add('ballot','第 '+summary.round+' 轮 · '+(summary.stage==='pk'?'复投':'首投')+'前后',num(line)+' 号的票和原话一致吗？',[line,ballots.find(b=>b.voter===line.seat),summary,result],{},Math.min(live.length,10))
 }
 const ties=groups.filter(g=>g.summary.stage==='pk'&&g.result?.kind==='no-exile'&&g.targets.length===2&&new Set(Object.values(g.counts)).size===1)
 for(const g of ties){
 const chain=[g]
 for(const next of ties)if(next.summary.round===chain.at(-1).summary.round+1&&next.targets.join()===g.targets.join())chain.push(next)
 if(chain.length<2)continue
 const final=groups.find(x=>x.summary.round===chain.at(-1).summary.round+1&&x.summary.stage==='initial'&&x.result?.kind==='exile'&&g.targets.every(i=>x.targets.includes(i)))
 const skill=final&&events.find(e=>e.kind==='hunter-result'&&e.sequence>final.result.sequence&&e.round===final.summary.round)
 if(final&&skill){
  add('repeat-pk',g.targets.map(i=>(i+1)+' 号').join(' 和 ')+' · 连续 '+chain.length+' 轮复投打平','第 '+chain.length+' 次平票后，你会改投谁？',[...g.lines,...chain.flatMap(x=>[x.summary,x.result]),final.summary,final.result,skill,end],{argument:true},15+chain.length*5)
  break
 }
 }
 for(const claim of speeches.filter(e=>/连续弃票/.test(e.text))){
  const target=Array.from(claim.text.split('连续弃票')[0].matchAll(/(\d+)号/g)).at(-1)?.[1]
  if(!target)continue
  const votes=events.filter(e=>e.kind==='vote-reveal'&&e.voter===Number(target)-1&&e.round<claim.round&&e.target===null)
  const reply=speeches.find(e=>e.round===claim.round&&e.sequence>claim.sequence&&mentions(e,num(claim))&&mentions(e,Number(target))&&/一次弃票|只弃过一次/.test(e.text))
  const now=groups.find(x=>x.summary.round===claim.round&&x.summary.stage==='initial')
  if(votes.length===1&&reply&&now)add('correction',target+' 号真的是连续弃票吗？','谁记错了票型？先回查上轮原票。',[claim,reply,votes[0],now.summary,now.result,end],{factCorrection:true},12)
 }
 const distinct=items.sort((a,b)=>b.score-a.score).filter((x,i,a)=>a.findIndex(t=>t.type===x.type&&t.title===x.title)===i).slice(0,5)
 return {items:distinct,diagnostics:{events:events.length,speeches:speeches.length,groups:groups.length,candidates:items.length,rejected}}
}
module.exports={direct}

