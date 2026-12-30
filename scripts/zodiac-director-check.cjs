const {offline}=require('./zodiac-browser.cjs'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const out=path.resolve(process.argv[2],'director')
fs.mkdirSync(out,{recursive:true})
const rows=require('../output/zodiac-review/final/audit-1226-a/games-audit.json').summary.map(r=>({name:'N'+r.n,id:r.recording}))
rows.push({name:'G2',id:'c2edc11e-4cd7-4459-a616-15f0474ac32c'})
const {direct}=require('../zodiac-director.cjs')
const t=require('../zodiac-source.cjs').resolveSource(rows[3].id).transcript
const original=direct(t).items.find(x=>x.type==='single')
const sample=structuredClone(t)
for(const e of sample.entries){
 e.startedMs+=2300;e.endedMs+=2300
 if(e.seat===0)e.seat=4
 else if(e.seat===4)e.seat=0
 if(e.voter===0)e.voter=4
 else if(e.voter===4)e.voter=0
}
const moved=direct(sample).items.find(x=>x.type==='single')
assert.equal(moved.start,original.start+2300);assert.match(moved.question,/5 号/)
sample.entries=sample.entries.filter(e=>e.id!==moved.sources[1].id)
assert.ok(!direct(sample).items.some(x=>x.type==='single'))
offline('output/recordings',async(p,base)=>{
 p.setDefaultTimeout(14000)
 await p.setViewportSize({width:1440,height:900})
 await p.locator('[data-view=library]').click()
 for(const {id,name} of rows){
 await p.locator('#librarySearch').fill(id)
 const btn=p.locator('.recording-item button').filter({hasText:'精彩片段与选题'})
 const response=p.waitForResponse(r=>r.url().endsWith('topics/'+id))
 await btn.click()
 const data=await(await response).json()
 fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(data,null,2))
 assert.ok(data.items?.length&&data.items.length<=5,JSON.stringify(data.error))
 const type=({N4:'single',N2:'repeat-pk',G2:'correction'})[name]||data.items[0].type
 const i=data.items.findIndex(x=>x.type===type);assert.ok(i>=0&&i<3)
 const item=data.items[i]
 assert.ok(!JSON.stringify(data).includes('猎人可选择开枪'))
 await p.locator('#topicsContent article').first().waitFor()
 await p.screenshot({path:path.join(out,name+'-rank.png')})
 const keys=name==='G2'?[0,1,2]:['N2','N4'].includes(name)?item.sources.map((_,i)=>i):[0]
 for(const j of keys){
 const key=item.sources[j].id
 await p.locator('[data-event="'+key+'"]').first().click()
 const box=p.locator('[data-shown="'+key+'"]')
 await box.waitFor()
 if(name==='G2'&&j===2)assert.match(await box.innerText(),/8\s*号.*弃票/)
 await box.screenshot({path:path.join(out,name+'-'+j+'.png')})
 if(name==='G2'&&j===1){
 for(const [width,height] of [[405,720],[960,540]]){
 await p.setViewportSize({width,height})
 await box.scrollIntoViewIfNeeded()
 await p.screenshot({path:path.join(out,name+'-'+width+'.png')})
 assert.ok(await box.evaluate(n=>n.scrollWidth<=n.clientWidth))
 }
 await p.setViewportSize({width:1440,height:900})
 }
 }
 console.log(name,i+1,item.title,keys.length)
 await p.locator('[aria-label="关闭选题"]').click()
 }
 const privateEntry=require('../output/recordings/'+rows[1].id+'/transcript.json').entries.find(e=>!e.eventKind)
 const res=await fetch(base+'/api/zodiac/event/'+rows[1].id+'/'+privateEntry.id)
 assert.equal(res.status,409)
},false,{archiveIds:rows.map(r=>r.id)}).catch(e=>{console.error(e.stack);process.exitCode=1})
