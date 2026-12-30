'use strict';

const productionStudio = { projects: [], selected: null, topics: [], topicManuallyChosen: false };
const productionStorageKey = 'nightfall-production-projects-v1';

function loadProductionProjects() {
  try {
    const rows = JSON.parse(localStorage.getItem(productionStorageKey) || '[]');
    productionStudio.projects = Array.isArray(rows) ? rows : [];
  } catch {
    productionStudio.projects = [];
  }
  return productionStudio.projects;
}

function saveProductionProjects() {
  try { localStorage.setItem(productionStorageKey, JSON.stringify(productionStudio.projects.filter(x=>!x.recordingId))); } catch {}
}

function statusLabel(value) {
  return { passed: '机器通过', failed: '失败', pending: '待处理', blocked: '不可发布', ready: '可发布' }[value] || value || '未知';
}

function renderProductionStudio() {
  const list = $('productionProjectList');
  if (!list) return;
  list.replaceChildren();
  if (!productionStudio.projects.length) {
    list.append(Object.assign(document.createElement('p'), { textContent: '暂无制作项目。录制完成后可在此登记导入、配音、字幕和成片版本。' }));
    return;
  }
  for (const project of productionStudio.projects) {
    const card = document.createElement('article');
    card.className = 'production-card panel';
    const panels = globalThis.NightfallProduction?.statusPanels?.(project) || {};
    const title = document.createElement('h3');
    title.textContent = project.gameId || '未命名对局';
    const detail = document.createElement('p');
    detail.textContent = [project.target_platform || '平台未知', project.content_mode || '模式未知', '机器：' + statusLabel(panels.machine), '人工：' + statusLabel(panels.manual), '发布：' + statusLabel(panels.publish)].join(' · ');
    const evidence = document.createElement('p');
    evidence.textContent = '步骤 ' + Object.entries(project.steps || {}).map(([name, row]) => name + ' ' + statusLabel(row.status)).join('、');
    const rerun = document.createElement('button');
    rerun.className = 'secondary-btn';
    rerun.textContent = '恢复失败步骤';
    rerun.disabled=!project.recordingId;
    if(rerun.disabled)rerun.textContent='手工登记，需先选择录像';
    rerun.onclick = () => runLocalProduction(project.recordingId,project.content_mode);
    card.append(title, detail, evidence, rerun);
    list.append(card);
  }
}

async function productionCall(route,body){
 const r=await fetch('/api/zodiac/'+route,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'本地服务不可用');
 return data;
}
function studioError(e){$('productionMessage').textContent=e.message}
async function refreshTopicOptions(recordingId){
 const menu=$('studioTopic');if(!menu)return;
 const saved=(()=>{try{return JSON.parse(localStorage.getItem('nightfall-selected-topic-v1')||'null')}catch{return null}})();
 menu.replaceChildren();productionStudio.topics=[];productionStudio.topicManuallyChosen=false;
 if(!recordingId){menu.append(new Option('请先选择录像',''));return}
 const data=await productionCall('topics/'+recordingId);
 productionStudio.topics=data.items||[];
 const remembered=saved?.recordingId===recordingId&&productionStudio.topics.some(x=>x.id===saved.topicId)?saved:null;
 for(const item of productionStudio.topics)menu.append(new Option((item.title||item.type)+' · '+item.score+' 分',item.id));
 if(remembered){menu.value=remembered.topicId;productionStudio.topicManuallyChosen=remembered.selectedBy==='manual'}
 menu.onchange=()=>{productionStudio.topicManuallyChosen=true};
 if(!productionStudio.topics.length)menu.append(new Option('暂无可导出主题',''));
}
async function openProductionStudio() {
  const manual=loadProductionProjects();
  renderProductionStudio();
  const menu=$('studioSource');
  if(!menu)return;
  try{
   const selected=menu.value;
   const {list}=await productionCall('catalog');
   menu.replaceChildren();
   for(const x of list)menu.append(new Option(x.createdAt.slice(0,16).replace('T',' ')+' UTC · '+x.gameId.slice(0,8)+' / '+x.id.slice(0,8),x.id));
   if(list.some(x=>x.id===selected))menu.value=selected;
   await refreshTopicOptions(menu.value);
   menu.onchange=()=>{productionStudio.topicManuallyChosen=false;void refreshTopicOptions(menu.value)};
   productionStudio.projects=[...list.filter(x=>x.state).map(x=>x.state),...manual.filter(x=>!x.recordingId)];
   renderProductionStudio();
  }catch(e){studioError(e)}
}
async function runLocalProduction(id,mode){
 if(!id||productionStudio.running)return;
 productionStudio.running=true;
 $('studioResume').disabled=true;
 $('productionMessage').textContent='正在校验素材和生成本地预览…';
 try{
  const topic=productionStudio.topics.find(x=>x.id===$('studioTopic').value);
  const result=await productionCall('resume/'+id,{mode,platform:'xhs',topicId:topic?.id,
   topicVersion:'zodiac-director-v3',sourceEventIds:topic?.sourceEventIds,perspective:'public',
   selectedBy:productionStudio.topicManuallyChosen?'manual':'automatic'});
  $('productionMessage').textContent='预览已保存 · '+result.render+' · 人工复核待办';
  $('studioDetails').textContent='主题 '+result.topicSelection.topicId+' · '+result.topicSelection.selectedBy+
   ' · 证据 '+result.topicSelection.sourceEventIds.length+' 条 · 执行步骤 '+(result.steps.join(' / ')||'复用已有结果')+
   ' · 更新台词 '+result.updates+' 条 · 人工视听未完成 · 不可发布';
 }catch(e){studioError(e)}
 finally{productionStudio.running=false;$('studioResume').disabled=false;await openProductionStudio()}
}

function initProductionStudio() {
  loadProductionProjects();
  $('refreshProduction')?.addEventListener('click', openProductionStudio);
  $('studioSource')?.addEventListener('change',()=>{productionStudio.topicManuallyChosen=false;void refreshTopicOptions($('studioSource').value)});
  $('studioResume')?.addEventListener('click',()=>runLocalProduction($('studioSource').value,$('studioMode').value));
  $('previewStorage')?.addEventListener('click',async()=>{
    try{
     const {reports}=await productionCall('storage');
     $('studioDetails').textContent=reports.map(x=>x.root+' · '+(x.bytes==null?'无法读取':x.count+' 个文件 · '+x.bytes+' 字节 · 保护 '+x.protected+' 项 · 预计可释放 '+x.estimatedReleaseBytes+' 字节 · 剩余 '+x.free+' 字节')+' '+x.issues.map(i=>i.kind).join(' ')).join('\n');
     $('productionMessage').textContent='只读预览，未执行清理或迁移。';
    }catch(e){studioError(e)}
  });
  $('seasonBtn')?.addEventListener('click',async()=>{
   try{
    const data=await productionCall('season');
    $('productionMessage').textContent=data.games.counted+' 局 · '+data.players.length+' 人 · MVP '+data.mvp.join('、')+' · 未纳入 '+data.unavailable.length+' 条';
    $('studioDetails').textContent=data.players.map(x=>x.characterId+' · '+x.score+' 分 · '+x.games+' 局 '+x.wins+' 胜').join('\n')+'\n明细中 null 表示证据不足\n'+JSON.stringify(data,null,2);
   }catch(e){studioError(e)}
  });
  $('studioReview')?.addEventListener('click',async()=>{
    try{
     const id=$('studioSource').value;
     const body=JSON.parse($('studioMetrics').value);
     const data=await productionCall('review/'+id,{content_mode:$('studioMode').value,...body});
     $('studioDetails').textContent=JSON.stringify(data,null,2);
     $('productionMessage').textContent='已保存复盘，未发布。';
    }catch(e){studioError(e)}
  });
  $('productionNewProject')?.addEventListener('click', () => {
    const gameId = prompt('输入对局 ID');
    if (!gameId || !globalThis.NightfallProduction) return;
    productionStudio.projects.push(globalThis.NightfallProduction.createProject({ gameId, target_platform: 'xhs' }));
    saveProductionProjects();
    renderProductionStudio();
  });
}
