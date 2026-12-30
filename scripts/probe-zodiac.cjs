const fs=require('node:fs'),q=require('../audience-quiz.cjs'), {Game}=require('../engine.js')
const snapshots=require('../output/zodiac-review/final/audit-1226-a/games-audit.json').summary.map(({game})=>{
 const {snapshot}=fs.readFileSync('logs/agent-games/'+game+'.jsonl','utf8').trim().split('\n').map(JSON.parse).find(e=>e.event==='game_completed')
 return {...snapshot,gameId:game}
})
const g=new Game(12)
g.players.forEach((p,i)=>p.role=['狼人','狼人','狼人','狼人','预言家'][i]||'平民')
g.round=1
g.configureWolfNegotiation({enabled:true})
g.recordWolfMessage(1,0,'test-private',[1])
g.players[3].alive=false
g.recordDecisionEvidence({actorSeat:5,action:'seer',targetSeat:8},{summary:'test-summary'})
const r={director:snapshots.map(x=>require('../director.cjs').analyzeGame(x).length),season:require('../season-mvp.cjs').aggregateSeason(snapshots).players.length,decisionLeak:[],chatLeak:[]}
for(const {id} of g.players){
 const data=JSON.stringify(g.context(id))
 if(id!==4&&data.includes('test-summary'))r.decisionLeak.push(id+1)
 if(id>1&&data.includes('test-private'))r.chatLeak.push(id+1)
}
let first=q.lockRound(q.createQuiz({gameId:'probe'}),1,{beforeVote:true})
try{q.chooseIdentity(q.beginRound?q.beginRound(first,2):first,3,'好人');r.change=true}catch(e){r.change=e.message}
r.civilian=q.scoreQuiz(q.chooseIdentity(q.createQuiz(),1,'好人'),{1:'平民',2:'狼人'}).score
console.log(JSON.stringify(r))
if(r.director.includes(0)||!r.season||r.decisionLeak.length||r.chatLeak.length||r.change!==true||!r.civilian)process.exitCode=1
