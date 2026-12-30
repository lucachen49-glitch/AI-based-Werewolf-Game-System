const {test}=require('node:test')
const assert=require('node:assert/strict')
const {Game}=require('./engine.js'),{createReplay,scanReplayLeaks}=require('./perspective-replay.cjs')
test('实装 context 按本人、存活收件人与当前轮过滤，复制后仍隔离',()=>{
 const g=new Game(12);g.round=1
 g.players.forEach((p,i)=>p.role=['狼人','狼人','狼人','狼人','预言家'][i]||'平民')
 g.configureWolfNegotiation({enabled:true})
 g.recordWolfMessage(1,0,'secret',[1,3])
 g.players[3].alive=false
 g.recordDecisionEvidence({actorSeat:5,targetSeat:1,action:'seer'},{summary:'mine'})
 for(const {id} of g.players){
 const view=JSON.stringify(g.context(id))
 assert.equal(view.includes('secret'),id===1)
 assert.equal(view.includes('mine'),id===4)
 }
 g.round++;assert.ok(!JSON.stringify(g.context(1)).includes('secret'))
 assert.throws(()=>g.recordDecisionEvidence({actorSeat:5},{publicOrder:10}))
})
test('重放按事件时间揭晓，拒绝无类型的受限旁白，保留角色自称',()=>{
 const first={eventKind:'dialogue',kind:'dialogue',visibility:'public',sequence:0,seat:0,text:'我是猎人',decisionEvidence:'secret'}
 const t={entries:[first,{eventKind:'winner',phase:'ended',visibility:'public',sequence:1,revealedRoles:['猎人'],text:'好人阵营获胜'}]}
 const partial=createReplay(t,{through:0})
 assert.equal(partial.events[0].text,first.text);assert.equal(partial.outcome,null)
 assert.ok(!JSON.stringify(partial).includes('secret'))
 assert.ok(scanReplayLeaks(createReplay({})).length)
 assert.throws(()=>createReplay({entries:[{phase:'hunter',kind:'commentary',text:'猎人可选择开枪。',visibility:'public'}]}))
})
test('原始画框超界、比例异常不能进入采集',()=>{
 const {validCapture}=require('./recording-surface.js')
 const rect={x:0,y:0,width:540,height:960},vp={width:1000,height:960}
 assert.ok(validCapture(1080,1920,rect,vp))
 assert.ok(!validCapture(1161,1646,rect,vp));assert.ok(!validCapture(1080,1920,{...rect,y:80},vp))
})
