'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFile}=require('node:child_process')
const util=require('node:util')
const {resolveSource}=require('./zodiac-source.cjs')
const {createReplay,scanReplayLeaks}=require('./perspective-replay.cjs')
const {direct}=require('./zodiac-director.cjs')
const {aggregateSeason}=require('./season-mvp.cjs')
const {planCleanup,inventorySummary}=require('./storage-manager.cjs')
const {digest}=require('./recording-manifest.cjs')
const {createContentRecord,reviewContent,validateExperiment}=require('./content-review.cjs')
const {recordStep,createProject}=require('./production-management.cjs')
const defaultBase=path.join(__dirname,'output','zodiac-studio')
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
function write(p,x){
 fs.mkdirSync(path.dirname(p),{recursive:true})
 const temp=p+'.'+crypto.randomUUID()+'.tmp'
 fs.writeFileSync(temp,JSON.stringify(x,null,2));fs.renameSync(temp,p)
}
function inspectStorage(root,minimum=2*1024**3){
 const rows=[],issues=[]
 function scan(dir,running=false){
 const stat=fs.lstatSync(dir)
 if(stat.isSymbolicLink()){rows.push({path:dir,kind:'symlink',bytes:0});return}
 if(stat.isDirectory()){
 running=running||fs.existsSync(path.join(dir,'run.lock'))
 for(const f of fs.readdirSync(dir))try{scan(path.join(dir,f),running)}catch(e){issues.push({kind:e.code})}
 }else if(stat.isFile()){
 const shared=stat.nlink>1
 const kind=shared?'shared_cache':/[/\\]rebuildable[/\\]/.test(dir)&&/\.(tmp|cache)$/i.test(dir)?'cache':/transcript/i.test(dir)?'transcript':'original'
 rows.push({path:dir,kind,running,shared,references:shared?[stat.nlink+' 个硬链接']:[],bytes:stat.size,ageDays:(Date.now()-stat.mtimeMs)/86400000})
 }
 }
 try{
 scan(root)
 const stat=fs.statfsSync(root),free=stat.bavail*stat.bsize
 if(free<minimum)issues.push({kind:'low_space'})
 const report=planCleanup({root,entries:rows})
 return {root,free,...inventorySummary(rows),count:rows.length,protected:report.protected.length,issues,estimatedReleaseBytes:report.estimatedReleaseBytes,apply:false}
 }catch(e){return {root,issues:[{kind:e.code||'invalid_path'}],apply:false}}
}
function settings(options={}){
 const base=options.base||defaultBase,config=path.join(base,'config.json')
 return {base,root:options.root||path.join(__dirname,'output/recordings'),roots:[path.join(__dirname,'output/recordings'),'D:/狼人杀剪辑'],...(fs.existsSync(config)?read(config):{}),...options}
}
function catalog(opts){
 const data=[]
 for(const id of opts.archiveIds||fs.readdirSync(opts.root)){
 if(!/^[a-f0-9-]{36}$/i.test(id))continue
 try{
 const job=read(path.join(opts.root,id,'recording.json'))
 if(job.id!==id||job.status!=='ready'||!job.complete||job.edition!=='zodiac'||!job.gameId)continue
 const status=path.join(opts.base,id,'state.json')
 data.push({id,gameId:job.gameId,createdAt:job.createdAt,state:fs.existsSync(status)?read(status):null})
 }catch{continue}
 }
 return data.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
}
function season(ids,opts){
 const games=[],excluded=[]
 for(const id of ids)try{const {season}=resolveSource(id,opts);if(season)games.push(season)}catch{excluded.push(id)}
 return {...aggregateSeason(games),unavailable:excluded}
}
async function resume(id,options={},spec={}){
 const opts=settings(options), {transcript:t}=resolveSource(id,opts)
 const root=path.join(opts.base,id)
 fs.mkdirSync(root,{recursive:true})
 const lock=path.join(root,'run.lock'),stateFile=path.join(root,'state.json')
 if(fs.existsSync(lock)){
 const owner=read(lock)
 try{process.kill(owner.pid,0);throw Error('任务运行中')}catch(e){if(e.code!=='ESRCH')throw e}
 fs.renameSync(lock,lock+'.stale-'+crypto.randomUUID())
 }
 fs.writeFileSync(lock,JSON.stringify({pid:process.pid}),{flag:'wx'})
 try{
 const old=fs.existsSync(stateFile)?read(stateFile):null
 const mode=spec.mode||old?.content_mode||'short_clip',platform=spec.platform||old?.target_platform||'xhs'
 if(!['short_clip','highlights','full_game'].includes(mode)||!['xhs','douyin','bili'].includes(platform))throw Error('不支持的版本')
 const publicData=createReplay(t)
 if(scanReplayLeaks(publicData).length)throw Error('公开回放未通过')
 let job=old||createProject({gameId:t.gameId,recordingId:id,target_platform:platform,content_mode:mode,steps:['import','lines','topic','captions','render','review']})
 job.target_platform=platform;job.content_mode=mode
 const steps=[],stamp=()=>write(stateFile,job)
 async function step(name,key,callback){
 const record=job.steps[name]
 if(record.status==='passed'&&record.inputFingerprint===key&&record.evidence.length&&record.evidence.every(p=>fs.existsSync(p)))return record.evidence[0]
 if(record.charged)throw Error('计费状态需核实，已阻断重试')
 job=recordStep(job,name,{status:'running',inputFingerprint:key,error:'',evidence:[]});stamp()
 try{
 if(options.interruptAt===name)throw Error('本地中断测试')
 const file=await callback();steps.push(name)
 job=recordStep(job,name,{status:'passed',inputFingerprint:key,evidence:[file]});stamp();return file
 }catch(e){job=recordStep(job,name,{status:'failed',error:e.message});stamp();throw e}
 }
 const fingerprint=digest(t.manifest),data=path.join(root,'sources',fingerprint)
 await step('import',fingerprint,async()=>{
 const source=path.join(data,'source/transcript.json')
 write(source,t);write(path.join(data,'source/public.json'),publicData)
 return source
 })
 const edits=path.join(root,'readings.json')
 const corrections=fs.existsSync(edits)?read(edits):{}
 let updates=0
 const rows=publicData.events.map(e=>({id:e.id,text:e.text,spoken_text:corrections[e.id]||e.text,characterId:e.characterId}))
 const lines=digest(rows)
 await step('lines',lines,async()=>{
 for(const row of rows){
 const file=path.join(root,'lines',digest(row)+'.json')
 if(!fs.existsSync(file)){write(file,row);updates++}
 }
 const file=path.join(data,lines+'.json');write(file,rows);return file
 })
 const topics=direct(t)
 const selectedTopic=topics.items.find(item=>item.id===spec.topicId)||topics.items[0]
 if(!selectedTopic)throw Error('该录像没有可导出的主题')
 if(spec.topicId&&selectedTopic.id!==spec.topicId)throw Error('所选主题已失效，请重新选择')
 if(spec.sourceEventIds&&JSON.stringify(spec.sourceEventIds)!==JSON.stringify(selectedTopic.sourceEventIds))throw Error('选题证据版本已变化，请重新选择')
 const topicSelection={topicId:selectedTopic.id,topicVersion:'zodiac-director-v3',sourceEventIds:selectedTopic.sourceEventIds,
  perspective:'public',selectedBy:spec.selectedBy==='manual'?'manual':'automatic',score:selectedTopic.score,
  earliestReveal:selectedTopic.earliestReveal,revealsAtEventId:selectedTopic.revealsAtEventId||null}
 job.topicSelection=topicSelection
 const topic={...topics,selectedTopic:topicSelection}
 await step('topic',digest(topic),async()=>{const file=path.join(data,'source.json');write(file,topic);return file})
 const version=digest({mode,platform,lines,fingerprint,topic:topicSelection,perspective:'public',renderer:fs.readFileSync(path.join(__dirname,'scripts/zodiac-film.py'),'utf8')})
 const captions=await step('captions',version,async()=>{
 const file=path.join(data,version+'.json');write(file,{mode,platform,rows,review:'pending'});return file
 })
 const render=await step('render',version,async()=>{
 if(platform!=='xhs')throw Error('仅配置小红书预览，其他平台需独立模板')
 const target=path.join(root,'renders',version.slice(0,12)+'-'+crypto.randomUUID().slice(0,8))
 const python=path.join(__dirname,'output/edit-tools/Scripts/python.exe')
 await util.promisify(execFile)(python,['-X','utf8','-B','scripts/zodiac-film.py',data,path.join(root,'stems'),data,target,'source',mode,'public',selectedTopic.id],{
 cwd:__dirname,windowsHide:true,env:{...process.env,WOLF_CUT_SCRIPTS:process.env.WOLF_CUT_SCRIPTS||path.join(require('node:os').homedir(),'.codex/skills/wolf-video-cut/scripts')},timeout:1800000})
 return path.join(target,'preview.mp4')
 })
 const log={time:new Date().toISOString(),version,steps,updates,render,captions,paidCalls:0,releaseReady:false}
 fs.appendFileSync(path.join(root,'runs.jsonl'),JSON.stringify(log)+'\n')
 return {...log,topicSelection,job}
 }finally{fs.unlinkSync(lock)}
}
async function studio(req,res,op,id,options,readJSON){
 const opts=settings(options),list=catalog(opts)
 if(req.method==='GET'){
 if(op==='catalog')return {list}
 if(op==='storage')return {reports:opts.roots.map(p=>inspectStorage(p))}
 if(op==='season')return season(list.map(x=>x.id),opts)
 }
 if(req.method==='POST'&&list.some(x=>x.id===id)){
 const payload=await readJSON(req,65536)
 if(op==='resume')return resume(id,opts,payload)
 if(op==='review'){
 if(validateExperiment(payload).length)throw Error('仅可变化一个主要变量')
 const task=list.find(x=>x.id===id).state
 const row=createContentRecord({version:task?.content_mode===payload.content_mode&&task?.target_platform===payload.target_platform?task.steps.render.inputFingerprint:null,...payload,gameId:list.find(x=>x.id===id).gameId})
 const p=path.join(opts.base,id,'reviews.json')
 const records=fs.existsSync(p)?read(p):[]
 records.push(row);write(p,records)
 return reviewContent(records,{target_platform:row.target_platform,content_mode:row.content_mode})
 }
 }
 throw Error('无效项目')
}
module.exports={studio,resume,season,inspectStorage}
