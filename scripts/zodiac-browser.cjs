const fs=require('node:fs'),path=require('node:path')
function playwright(){
 try{return require('playwright')}catch{
 const cache=path.join(process.env.LOCALAPPDATA,'npm-cache/_npx')
 for(const folder of fs.readdirSync(cache)){
 const dir=path.join(cache,folder,'node_modules/playwright')
 if(fs.existsSync(path.join(dir,'package.json')))return require(dir)
 }
 throw Error('请安装本地 Playwright')
 }
}
async function offline(root,fn,capture=false,studio={}){
 const server=require('../server.cjs').createServer({recoverVideoJobs:false,recordingOptions:{root:path.resolve(root),readOnly:!!studio.archiveIds,archiveIds:studio.archiveIds},studioOptions:studio})
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 const base='http://127.0.0.1:'+server.address().port
 let b
 try{
 const profile=path.resolve(root,'chrome-profile')
 if(capture){
 fs.mkdirSync(path.join(profile,'Default'),{recursive:true})
 fs.writeFileSync(path.join(profile,'Default/Preferences'),JSON.stringify({partition:{default_zoom_level:Math.log(Number(capture))/Math.log(1.2)}}))
 }
 const config={channel:'chrome',headless:!capture,args:capture?['--auto-accept-this-tab-capture','--enable-usermedia-screen-capturing','--disable-background-timer-throttling','--window-size=1100,1060','--force-device-scale-factor=1']:[],ignoreDefaultArgs:['--mute-audio']}
 b=capture?await playwright().chromium.launchPersistentContext(profile,{...config,viewport:null}):await playwright().chromium.launch(config)
 const page=capture?b.pages()[0]:await b.newPage({viewport:capture?null:{width:1000,height:800}})
 page.on('pageerror',e=>console.error('PAGE',e.stack))
 if(capture>1){
 const settings=await b.newPage()
 await settings.goto('chrome://settings/appearance')
 const zoom=settings.locator('select').filter({has:settings.locator('option',{hasText:'125%'})}).first()
 await zoom.waitFor({timeout:8000})
 await zoom.selectOption({label:'125%'})
 await settings.waitForTimeout(600)
 await settings.close()
 }
 await page.route('**/*',r=>{
 const u=new URL(r.request().url())
 return u.origin===base&&(!u.pathname.startsWith('/api/')||/^\/api\/(recordings|zodiac)(\/|$)/.test(u.pathname)||r.request().method()==='GET')?r.continue():r.abort()
 })
 await page.goto(base)
 await page.waitForFunction(()=>typeof game!=='undefined'&&!!globalThis.NightfallZodiac)
 await fn(page,base,b)
 }finally{await b?.close();server.closeAllConnections();server.close()}
}
module.exports={offline}
