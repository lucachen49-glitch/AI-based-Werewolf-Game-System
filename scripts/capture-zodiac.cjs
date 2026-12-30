// Isolated tab replay. Never deal, call an agent or overwrite a source recording.
const {offline}=require('./zodiac-browser.cjs'),fs=require('node:fs'),path=require('node:path')
const [out,route,pov,zoom]=process.argv.slice(2)
const dir=path.resolve(out,'captures',route+'-'+pov)
fs.mkdirSync(dir,{recursive:true})
const source=require('../output/zodiac-review/final/audit-1226-a/games-audit.json').summary.find(r=>r.n===4)
const t=require('../output/recordings/'+source.recording+'/transcript.json')
const speech=t.entries.find(e=>e.seat>=9&&e.captionPages.length>1)
const events=[speech,...t.entries.filter(e=>e.round===speech.round&&['vote-reveal','vote-summary'].includes(e.eventKind)),t.entries.at(-1)]
offline(dir,async(p,base)=>{
 p.setDefaultTimeout(60000)
 p.on('console',m=>{if(m.type()==='error'||m.text().includes('zoom'))console.log(m.text())})
 await p.waitForTimeout(800)
 await p.locator('#perspectiveInput').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change'))},pov)
 await p.exposeFunction('reference',async i=>{const bb=await p.locator('#portraitFrame').boundingBox()
 const dpr=await p.evaluate(()=>devicePixelRatio)
 await p.screenshot({clip:{x:0,y:0,width:Math.round(bb.width*dpr),height:Math.round(bb.height*dpr)},path:path.join(dir,'ref-'+i+'.png')})})
 await p.evaluate(({events,roles,zoom})=>{
 if(Math.abs(devicePixelRatio-Number(zoom))>.02)throw Error('浏览器缩放未生效 '+devicePixelRatio)
 console.log('zoom',window.devicePixelRatio,document.documentElement.style.zoom)
 const wait=ms=>new Promise(ok=>setTimeout(ok,ms))
 window.evidence=[];window.refs=[]
 recordingReplay=async()=>{
 await wait(6500)
 game.round=1
 if(spectatorPrefs.perspective==='god')game.players.forEach((p,i)=>p.role=roles[i])
 const vote={states:{},votes:{},counts:{}}
 for(const e of events){
 if(!activeRecording)throw Error('录制中断')
 game.round=e.round
 if(!window.evidence.length)activeRecording.track.addEventListener('captureinvalid',e=>console.error(e.detail))
 game.phase=e.eventKind==='winner'?'ended':e.kind==='dialogue'?'discussion':'voting'
 if(e.revealedRoles){game.players.forEach((p,i)=>p.role=e.revealedRoles[i]);game.winner=e.text.split('阵营')[0]}
 if(e.eventKind==='vote-reveal'){
 vote.states[e.voter]='revealed';vote.votes[e.voter]=e.target
 if(e.target!=null)vote.counts[e.target]=(vote.counts[e.target]||0)+1
 }
 votePresentation=game.phase==='voting'?vote:null
 activeSeat=e.seat
 renderPortrait()
 const id=recordingTranscriptBegin(e)
 for(const pg of e.captionPages){
 $('portraitCaptionLabel').textContent=e.name? (e.seat+1)+' 号 · '+e.name:'回放节选 · '+game.round+' 轮'
 $('portraitCaption').textContent=pg.text
 recordingTranscriptCaption(id,pg)
 await wait(360)
 if($('portraitCaption').textContent!==pg.text) throw Error('字幕被覆盖')
 window.refs.push($('portraitFrame').cloneNode(true))
 await wait(e.kind==='dialogue'?950:e.voter!=null?800:1350)
 const rect=$('portraitFrame').getBoundingClientRect()
 const boxes=[...document.querySelectorAll('[data-portrait-seat],#portraitCaption')].map(el=>{
 const r=el.getBoundingClientRect()
 return [(r.x-rect.x)/rect.width,(r.y-rect.y)/rect.height,r.width/rect.width,r.height/rect.height]
 })
 window.evidence.push({source:e.id,text:pg.text,id,at:recordingTimelineNow()-200,boxes})
 }
 recordingTranscriptEnd(id,'fallback-reading')
 if(e.kind==='dialogue'){
 recordingSetPauseReason('review',true)
 await wait(400);recordingSetPauseReason('review',false)
 }
 }
 }
 },{events,roles:pov==='god'?events.at(-1).revealedRoles:null,zoom})
 if(route==='manual')await p.locator('#recordStart').click()
 else await p.locator('#recordStart').evaluate(e=>e.click())
 await p.locator('#confirmStart').click()
 try{
 await p.waitForFunction(()=>activeRecording||(!recordingPreparing&&$('recordingStatus').textContent.length))
 console.log(await p.evaluate(()=>[activeRecording?.id,$('recordingStatus').textContent,$('portraitFrame').getBoundingClientRect().toJSON()]))
 const id=await p.evaluate(()=>activeRecording?.id)
 if(!id)throw Error('未获有效画框')
 await p.waitForTimeout(300)
 const cdp=await p.context().newCDPSession(p)
 const {windowId,bounds}=await cdp.send('Browser.getWindowForTarget')
 if(Number(zoom)===1&&bounds.windowState==='normal')await cdp.send('Browser.setWindowBounds',{windowId,bounds:{width:bounds.width+12}})
 await p.waitForFunction(()=>!activeRecording)
 if(await p.evaluate(()=>window.evidence.length)<events.length)throw Error('采集未通过')
 await p.waitForFunction(async(id)=>(await(await fetch('/api/recordings')).json()).recordings.find(j=>j.id===id)?.status==='ready',id,{timeout:60000})
 let job
 for(let i=0;i<60;i++){
 job=(await(await fetch(base+'/api/recordings')).json()).recordings.find(j=>j.id===id)
 if(job?.status==='ready')break
 await p.waitForTimeout(500)
 }
 if(job?.status!=='ready')throw Error('未合成')
 const total=await p.evaluate(()=>window.refs.length)
 for(let i=0;i<total;i++)await p.evaluate(async i=>{
 Object.assign(window.refs[i].style,{position:'fixed',left:'0px',top:'0px',margin:'0',zIndex:'100000'})
 $('portraitFrame').replaceWith(window.refs[i]);await Promise.all([...$('portraitFrame').querySelectorAll('img')].map(img=>img.decode().catch(()=>{})))
 await window.reference(i)
 },i)
 const scale=await p.evaluate(()=>({dpr:devicePixelRatio,css:document.documentElement.style.zoom}))
 console.log(job.status,job.complete,job.capture,job.perspective)
 fs.writeFileSync(path.join(dir,'proof.json'),JSON.stringify({route,zoom,scale,job,frames:await p.evaluate(()=>window.evidence)}))
 if(!job.complete||job.perspective!==pov)throw Error('录制不完整')
 }finally{await p.screenshot({path:path.join(dir,'end.png')});console.log(await p.locator('#recordingStatus').textContent())}
},Number(zoom)).catch(e=>{console.error(e.stack);process.exitCode=1})
