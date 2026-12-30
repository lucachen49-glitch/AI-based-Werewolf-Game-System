'use strict';
const {offline}=require('./zodiac-browser.cjs');
const fs=require('node:fs'); const path=require('node:path');
const out=path.resolve(process.argv[2]); fs.mkdirSync(out,{recursive:true});
(async()=>{
 await offline('output/recordings', async p=>{
  p.setDefaultTimeout(15000);
  await p.waitForFunction(()=>typeof game!=='undefined'&&typeof Nightfall!=='undefined');
  const result=await p.evaluate(()=>{
    game=new Nightfall.Game(6); game.start();
    const roles=['狼人','狼人','平民','预言家','女巫','猎人'];
    game.players.forEach((x,i)=>{x.role=roles[i];x.alive=true});
    const cfg=game.configureWolfNegotiation({enabled:true,maxRounds:2,budget:3});
    const start=game.startWolfNegotiation(1);
    const first=game.recordWolfMessage(1,0,'优先看5号',[1]);
    const second=game.recordWolfMessage(1,1,'同意',[0]);
    const recipient=game.wolfNegotiation.sessions[1].messages.filter(x=>x.recipients.includes(1));
    const ctx=buildAgentContext(1,'night',{victim:null});
    const publicHistory=game.logs.filter(x=>x.private!==true);
    const publicMessages=game.wolfNegotiation.sessions[1].messages;
    const dead=game.players[1]; dead.alive=false;
    let deadError=''; try{game.recordWolfMessage(1,0,'after death',[1])}catch(e){deadError=e.message}
    return {cfg,start,first,second,recipient,contextNegotiation:ctx.wolfNegotiation,publicHistory,publicMessages,deadError};
  });
  fs.writeFileSync(path.join(out,'browser.json'),JSON.stringify(result,null,2));
  await p.screenshot({path:path.join(out,'browser.png')});
 });
})().catch(e=>{console.error(e.stack);process.exitCode=1});
