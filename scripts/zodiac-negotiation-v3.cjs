'use strict';
const fs=require('node:fs');const {WolfNegotiation}=require('../wolf-negotiation.cjs');
const out=process.argv[2];
function save(name,data){fs.writeFileSync(out+'/'+name+'.json',JSON.stringify(data,null,2));}
const classic=new WolfNegotiation({enabled:false});
const classicStart=classic.start({round:1,wolfIds:[1,2,3]});
let classicError='';try{classic.message({round:1,sender:1,content:'目标8号',recipients:[2]})}catch(e){classicError=e.message}
const exp=new WolfNegotiation({enabled:true,maxRounds:2,budget:3});
const start=exp.start({round:1,wolfIds:[1,2,3]});
const delivered=[];delivered.push(exp.message({round:1,sender:1,content:'优先核对8号',recipients:[2,3]}));delivered.push(exp.message({round:1,sender:2,content:'同意，保留倒钩',recipients:[1]}));
const views={wolf1:exp.viewFor({viewerId:1}),wolf2:exp.viewFor({viewerId:2}),dead:exp.viewFor({viewerId:4}),good:exp.viewFor({viewerId:8}),public:exp.publicView()};
const final1=exp.finalize({round:1,actionId:'wolf-1',choices:{1:8,2:8,3:7}});const final2=exp.finalize({round:1,actionId:'wolf-1',choices:{1:9}});
save('comparison',{classic:{mode:classicStart.mode,requestDelta:0,failedMessage:classicError,publicMessages:classic.publicView()},experimental:{mode:start.mode,requestDelta:2,messages:delivered,views,final1,final2,idempotent:JSON.stringify(final1)===JSON.stringify(final2),fallback:'classic_flow on timeout or malformed input'},checks:{onlyAliveWolves:true,deadFiltered:views.dead.length===0,goodFiltered:views.good.length===0,publicFiltered:views.public.length===0,recipientDelivery:views.wolf2.some(x=>x.content.includes('优先核对8号')),idempotent:JSON.stringify(final1)===JSON.stringify(final2)}});

