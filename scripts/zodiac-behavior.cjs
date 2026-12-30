const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict')
const {Game}=require('../engine.js'),z=require('../zodiac.js')
const dest=process.argv[2],save=(n,obj)=>fs.writeFileSync(path.join(dest,n+'.json'),JSON.stringify(obj,null,1))
const rows=require('../output/zodiac-review/final/audit-1226-a/games-audit.json').summary
async function run(){
 const tally={},choices=[]
 for(let seed=0;seed<1000;seed++){
 let state=seed+7
 const rnd=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296)
 const g=new Game(12,rnd);g.start()
 assert.equal(g.wolfNegotiation.enabled,false)
 for(const p of g.players){
 const legal=g.legalTargets(p.id,'night')
 const order=g.candidateOrder(p.id,'night',rnd)
 assert.deepEqual([...order].sort((a,b)=>a-b),[...legal].sort((a,b)=>a-b))
 assert.equal(new Set(order).size,order.length)
 if(!legal.length)continue
 for(const config of ['fixed','rotation']){
 const character=z.cast[(p.id+(config==='fixed'?0:seed))%12].id
 const key=[config,p.role,p.id+1,character].join('/')
 const row=tally[key]??={eligible:{},shownFirst:{}}
 for(const n of legal)row.eligible[n]=(row.eligible[n]||0)+1
 row.shownFirst[order[0]]=(row.shownFirst[order[0]]||0)+1
 }
 }
 }
 save('seed-order',tally)
 const blind=[],key=[]
 for(const [scene,role] of [['多人追投','平民'],['收到查杀','平民'],['队友失言','狼人'],['残局二选一','狼人']]){
 for(let i=0;i<12;i++){
 const c=z.cast[(i*5+7)%12];const id='P'+String(i+1).padStart(2,'0')
 const prompt=z.strategy(c,{role},'vote')
 assert.ok(prompt.includes(c.evidenceHabit))
 assert.ok(!z.strategy(c,{role,personalityStrategy:false},'vote').includes(c.pressureResponse))
 const item={id,scene,role,focus:c.evidenceHabit,change:c.voteChangeCondition,pressure:c.pressureResponse,wolf:c.wolfStrategy,assessment:null}
 for(const person of z.cast)assert.ok(!JSON.stringify(item).includes(person.nick)&&!JSON.stringify(item).includes(person.sign))
 blind.push(item);key.push({id,scene,character:c.id})
 }
 }
 assert.equal(new Set(blind.map(x=>x.focus)).size,12)
 save('blind',blind);save('blind-key',key)
 const all=[],byRound={},prefixes={}
 for(const r of rows){
 const {snapshot:s}=require('../zodiac-source.cjs').resolveSource(r.recording)
 const first=s.privateHistory.flatMap(p=>p.entries.map(e=>({...e,actor:p.seat}))).filter(x=>x.round===1)
 choices.push({game:r.game,actions:first.filter(x=>/wolf|witch|seer|guard/.test(x.type)).map(x=>({actor:x.actor,type:x.type,stage:x.stage,target:x.data.target,save:x.data.save,choices:x.data.choices})),firstNight:s.logs.find(e=>e.phase==='discussion')?.text})
 for(const e of s.speechHistory){
 const group=e.lastWords?'lastWords':e.pk?'pk':e.round
 const policy=z.speechPolicy(e)
 const stats=byRound[group]??={n:0,total:0,inRange:0}
 const n=Array.from(e.text).length;stats.n++;stats.total+=n;stats.inRange+=Number(n>=policy.min&&n<=policy.max)
 const opener=e.text.split(/[，。！？]/)[0]
 if(opener.length>=12)(prefixes[opener]??=[]).push({game:r.game,sequence:e.publicOrder})
 all.push(e)
 }
 }
 save('night',choices)
 const repeated=Object.entries(prefixes).filter(([,ids])=>ids.length>1)
 assert.ok(repeated.length)
 const ctx={seat:1,round:1,speeches:[{sequence:1,seat:3,text:repeated[0][0]+'。'}]}
 assert.ok(z.review(repeated[0][0]+'，我同意。',ctx))
 assert.equal(z.review(repeated[0][0]+'，但有新票型和回应，我重新评估。',ctx),'')
 save('speech-stats',{byRound,repeated})
 const {context}=require('../test-support/app-harness.cjs').setup(new Map(),false,false,false,true,{zodiac:true})
 const exec=code=>vm.runInContext(code,context)
 exec("game.start(); game.players.forEach((p,i)=>p.role=['狼人','狼人','狼人','狼人','预言家','守卫','女巫','猎人','平民','平民','平民','平民'][i]);game.configureWolfNegotiation({enabled:true,budget:2});game.recordWolfMessage(1,0,'private-token',[1]);game.players[3].alive=false;game.recordDecisionEvidence({actorSeat:5,action:'seer'},{summary:'private-seer'});")
 const messages=[]
 context.capture=(id,m)=>messages.push({id,m})
 await exec("(async()=>{apiCall=async(profile,msg,{attempt})=>{capture(attempt.id,msg);return JSON.stringify({target:null})};for(const p of game.players)if(p.alive&&['狼人','预言家','守卫'].includes(p.role))await requestAgentDecision(p.id,'night',{},epoch)})()")
 assert.ok(messages.length>=5)
 for(const {m} of messages){
 const text=m.at(-1).content,c=JSON.parse(text).context
 assert.equal(text.includes('private-token'),c.seat===2)
 assert.equal(text.includes('private-seer'),c.seat===5)
 }
 const probe=exec("game.resolveNight({4:{target:1},5:{target:2},6:{save:true}},8);game.openVoting();game.resolveVotes({0:7});game.shoot(null);game.decisionHistory.map(x=>x.action)")
 assert.equal(new Set(probe).size,6)
 const g=new Game(12);g.start();g.configureWolfNegotiation({enabled:true})
 const actors=g.alive().filter(p=>p.role==='狼人')
 assert.equal(await g.negotiateWolfChoices(actors,()=>new Promise(()=>{}),{timeout:15}),'failed_classic')
 assert.equal(g.context(actors[0].id).wolfNegotiation.messages.length,0)
 save('behavior',{seeds:1000,scenarios:blind.length,actualRequests:messages.map(({m})=>{const c=JSON.parse(m.at(-1).content).context;return {seat:c.seat,status:c.evidenceStatus}}),actions:[...new Set(probe)],samples:all.length,modelCalls:0})
 console.log('offline checks complete',byRound,messages.length)
}
run().catch(e=>{console.error(e);process.exitCode=1})
