'use strict';
const {resolveSource}=require('./zodiac-source.cjs')
const {createReplay,scanReplayLeaks}=require('./perspective-replay.cjs')
const {assertSameOrigin}=require('./request-guard.cjs')
const {direct}=require('./director.cjs')
function createZodiacApi({sendJSON,readJSON,options={}}){
 return async(req,res,name)=>{
  res.setHeader('Cache-Control','no-store')
  try{
   if(!assertSameOrigin(req,{write:req.method!=='GET'}))return sendJSON(res,403,{error:'仅限同源使用'})
   const [, ,op,id,eventId]=name.split('/')
   if(req.method==='GET'&&['topics','event'].includes(op)){
    const {transcript:t}=resolveSource(id,options)
    if(op==='topics')return sendJSON(res,200,{recordingId:id,...direct(t)})
    const entry=t.entries.find(e=>e.id===eventId)
    if(!entry)throw Error('未知事件')
    const replay=createReplay(t,{through:entry.sequence})
    const event=replay.events.at(-1)
    if(event?.id!==eventId||scanReplayLeaks(replay).length)throw Error('无权查看')
    return sendJSON(res,200,{event,cast:replay.players,recordingId:id})
   }
   const data=await require('./zodiac-studio.cjs').studio(req,res,op,id,options,readJSON)
   return sendJSON(res,200,data)
  }catch(e){return sendJSON(res,409,{error:e.code?'未找到可用的本地记录':e.message.slice(0,200)})}
 }
}
module.exports={createZodiacApi}
