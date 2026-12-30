const {offline}=require('./zodiac-browser.cjs')
const {resume,season,inspectStorage}=require('../zodiac-studio.cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const out=path.resolve(process.argv[2],'studio'),rows=require('../output/zodiac-review/final/audit-1226-a/games-audit.json').summary
const opts={archiveIds:rows.map(r=>r.recording),base:path.join(out,'jobs')},id=rows.find(r=>r.n===4).recording
const t=require('../zodiac-source.cjs').resolveSource(id).transcript
const save=(name,value)=>fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(value,null,2))
const read=name=>JSON.parse(fs.readFileSync(name))
const job=path.join(opts.base,id)
async function quiz(p){
 const roles=t.entries.at(-1).revealedRoles,team=roles.flatMap((x,i)=>x==='狼人'?[i+1]:[]),villager=roles.indexOf('平民')+1
 const restore=async()=>p.evaluate(gameKey=>{
 gameId=gameKey;spectatorPrefs.perspective='public';game.phase='discussion';game.round=1
 audienceQuizState=restoreAudienceQuiz();$('quizBtn').click()
 },t.gameId)
 const reveal=async (round)=>{
 const ballots=Object.fromEntries(t.entries.filter(e=>e.eventKind==='vote-reveal'&&e.round===round&&e.stage==='initial').map(e=>[e.voter,e.target]))
 assert.ok(Object.keys(ballots).length)
 return p.evaluate(async({round,ballots})=>{
 game.round=round;game.phase='voting';game.pk=null
 const oldCollect=collectVotes,oldRender=renderPlayers
 let result
 try{
 collectVotes=async()=>ballots
 renderPlayers=()=>{result={locked:NightfallAudienceQuiz.isLocked(audienceQuizState),firstVote:{...votePresentation.votes}};throw Error('first-reveal')}
 await vote()
 }catch(e){if(e.message!=='first-reveal')throw e}
 finally{collectVotes=oldCollect;renderPlayers=oldRender;votePresentation=null}
 return result
 },{round,ballots})
 }
 await restore()
 await p.selectOption('#quizSeat','9');await p.selectOption('#quizRole','好人')
 await p.click('#quizSaveBtn')
 assert.deepEqual(await reveal(1),{locked:true,firstVote:{0:8}})
 await p.reload();await restore()
 assert.ok(await p.locator('#quizSaveBtn').isDisabled())
 await p.screenshot({path:path.join(out,'locked.png')})
 await p.evaluate(()=>{game.round=2;game.phase='discussion';renderAudienceQuiz()})
 await p.click('#quizSkipBtn');assert.ok((await reveal(2)).locked)
 await p.evaluate(()=>{game.round=3;game.phase='discussion';renderAudienceQuiz()})
 await p.selectOption('#quizSeat','9');await p.selectOption('#quizRole','狼人')
 await p.fill('#quizWolfSeats',team.join(','));await p.click('#quizSaveBtn')
 await p.selectOption('#quizSeat',String(villager));await p.selectOption('#quizRole','好人')
 await p.click('#quizSaveBtn');assert.ok((await reveal(3)).locked)
 const result=await p.evaluate(roles=>{
 game.phase='ended';game.players.forEach((p,i)=>p.role=roles[i]);renderAudienceQuiz()
 return {state:audienceQuizState,score:$('quizStatus').textContent}
 },roles)
 assert.equal(result.state.roundSelections['1:initial'].predictions[9].role,'好人')
 assert.ok(result.state.roundSelections['2:initial'].skipped)
 assert.match(result.score,/4 分/)
 await p.screenshot({path:path.join(out,'score.png')})
 const eligible=await p.evaluate(()=>{setPerspective('god');return NightfallAudienceQuiz.scoreQuiz(audienceQuizState,{}).eligible})
 assert.equal(eligible,false);save('quiz',{...result,eligibleAfterGod:eligible})
 await p.reload()
}
async function run(){
 fs.mkdirSync(out,{recursive:true})
 const local=path.join(out,'controlled'),tmp=path.join(local,'rebuildable')
 fs.mkdirSync(tmp,{recursive:true})
 const f=path.join(tmp,'old.tmp'),s=path.join(local,'source')
 fs.writeFileSync(f,'123');fs.utimesSync(f,1,1);fs.writeFileSync(s,'12345')
 fs.linkSync(s,path.join(tmp,'shared.tmp'))
 fs.symlinkSync(local,path.join(tmp,'junction'),'junction')
 const capacity=inspectStorage(local,Number.MAX_SAFE_INTEGER)
 assert.equal(capacity.bytes,13);assert.equal(capacity.estimatedReleaseBytes,3)
 assert.ok(capacity.issues.some(x=>x.kind==='low_space')&&!capacity.apply)
 assert.equal(inspectStorage(path.join(local,'missing')).issues[0].kind,'ENOENT')
 fs.writeFileSync(path.join(local,'run.lock'),'running');assert.equal(inspectStorage(local).estimatedReleaseBytes,0)
 save('storage-test',capacity)
 const duplicates=season([...opts.archiveIds,id,id],opts)
 assert.equal(duplicates.games.counted,6);assert.equal(duplicates.players.length,12)
 await assert.rejects(resume(id,{...opts,interruptAt:'render'}),/本地中断/)
 const state=read(path.join(job,'state.json'));assert.equal(state.steps.render.status,'failed');save('interrupted',state)
 fs.writeFileSync(path.join(job,'run.lock'),JSON.stringify({pid:process.pid}))
 await assert.rejects(resume(id,opts),/任务运行中/)
 fs.writeFileSync(path.join(job,'run.lock'),JSON.stringify({pid:98234878}))
 await offline('output/recordings',async(p,base)=>{
 p.setDefaultTimeout(14000)
 await quiz(p)
 await p.locator('[data-view=production]').click()
 await p.waitForFunction(()=>document.querySelector('#studioSource')?.options.length===6)
 await p.selectOption('#studioSource',id)
 const click=async(sel,route)=>{
 await p.screenshot({path:path.join(out,sel+'-before.png')})
 const response=p.waitForResponse(r=>r.url().includes('/api/zodiac/'+route),{timeout:150000})
 const [reply]=await Promise.all([response,p.click('#'+sel)]);const data=await reply.json()
 assert.ok(!data.error,data.error);return data
 }
 const stats=await click('seasonBtn','season')
 assert.equal(stats.games.counted,duplicates.games.counted)
 assert.equal(stats.players.length,duplicates.players.length)
 const canonical=(x)=>({characterId:x.characterId,games:x.games,wins:x.wins,alive:x.alive,score:x.score,winRate:x.winRate,survivalRate:x.survivalRate,evidence:[...(x.evidence||[])].map(e=>({gameId:e.gameId,seat:e.seat,role:e.role,alive:e.alive,winning:e.winning,keyVotes:e.keyVotes,skill:e.skill,score:e.score,source:[...(e.source||[])].sort()})).sort((a,b)=>a.gameId.localeCompare(b.gameId)||a.seat-b.seat)})
 assert.deepEqual(stats.players.map(canonical).sort((a,b)=>a.characterId.localeCompare(b.characterId)),duplicates.players.map(canonical).sort((a,b)=>a.characterId.localeCompare(b.characterId)))
 assert.deepEqual(stats.mvp.sort(),duplicates.mvp.sort())
 assert.equal(stats.players.reduce((n,x)=>n+x.games,0),72)
 for(const x of stats.players)assert.equal(x.score,x.evidence.reduce((n,e)=>n+3*Number(e.winning)+Number(e.alive)+e.keyVotes+(e.skill||0),0))
 save('season',stats);await p.screenshot({path:path.join(out,'season.png')})
 const storage=await click('previewStorage','storage')
 assert.ok(storage.reports.length>=2&&storage.reports.every(r=>r.count>0&&!r.apply));save('storage',storage)
 const a=await click('studioResume','resume/')
 assert.deepEqual(a.steps,['render']);assert.ok(fs.existsSync(a.render))
 await p.waitForFunction(()=>!productionStudio.running)
 const b=await click('studioResume','resume/')
 assert.deepEqual(b.steps,[]);assert.equal(a.render,b.render)
 await p.locator('#studioReview').evaluate(el=>{const details=el.closest('details');if(details)details.open=true})
 const review=await click('studioReview','review/')
 assert.equal(review.rows[0].metrics.views,'未知');save('review',review)
 const bad=await p.evaluate(async id=>(await fetch('/api/zodiac/review/'+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({changed:['title','cover']})})).status,id)
 assert.equal(bad,409)
 const speech=t.entries.find(e=>e.kind==='dialogue'&&e.seat===0)
 fs.writeFileSync(path.join(job,'readings.json'),JSON.stringify({[speech.id]:speech.text.replace('12号','十二号')}))
 const c=await click('studioResume','resume/')
 assert.deepEqual(c.steps,['lines','captions','render']);assert.equal(c.updates,1)
 assert.ok(c.render!==a.render&&fs.existsSync(a.render))
 await assert.rejects(resume(id,opts,{platform:'douyin'}),/独立模板/)
 const other=read(path.join(job,'state.json'));assert.equal(other.steps.render.status,'failed')
 assert.notEqual(other.steps.captions.inputFingerprint,c.version)
 assert.ok([a,b,c].every(x=>x.paidCalls===0&&!x.releaseReady))
 save('task',[a,b,c])
 await p.screenshot({path:path.join(out,'resume.png')})
 },false,opts)
}
run().catch(e=>{console.error(e.stack);process.exitCode=1})



