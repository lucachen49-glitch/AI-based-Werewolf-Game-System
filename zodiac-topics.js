(function (root, create) {
  const api = create();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZodiacTopics = api;
})(globalThis, () => {
  'use strict';
  const seatNumber = '(1[0-2]|[1-9]|十一|十二|十|[一二三四五六七八九])\\s*号';
  const numerals = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
  const index = (s) => (Number(s) ? Number(s) - 1 : numerals.indexOf(s));
  const mentions = (text) =>
    Array.from(text.matchAll(new RegExp('(?<!\\d)' + seatNumber, 'gu')), (m) => index(m[1]));
  const commitment = new RegExp(
    '(?:^|[。！？；\\n])\\s*我(?:这轮|这一票|今天|这票)?(?:就|决定|明确|会|一定|坚持)?投(?:给)?\\s*' +
      seatNumber +
      '[。！；\\s]*$',
    'u',
  );
  const suspicion = new RegExp(
    '(?:^|[。！？；\\n])\\s*我(?:认为|认定|觉得|判断)\\s*' +
      seatNumber +
      '(?:一定|就)?是狼(?:人)?[。！；\\s]*$',
    'u',
  );
  function pick({ cast, entries }) {
    if (!Array.isArray(cast) || cast.length !== 12 || !Array.isArray(entries)) return [];
    const who = (i) => i + 1 + '号' + cast[i].sign;
    const dialogue = [],
      votes = [],
      candidates = [];
    const add = (rank, title, question, ...sources) => {
      const first = sources[0],
        last = sources.at(-1);
      candidates.push({
        rank,
        round: last.round,
        title,
        question,
        startedMs: first.startedMs,
        endedMs: last.endedMs,
        sources: sources.map(({ id, seat, text, startedMs, kind }) => ({
          id,
          startedMs,
          text,
          label: kind === 'dialogue' ? who(seat) : '旁白',
        })),
      });
    };
    for (const e of entries) {
      if (e.speechStatus === 'interrupted' || e.endedMs <= e.startedMs || !e.text) continue;
      if (e.kind === 'dialogue' && cast[e.seat]) {
        const replies = mentions(e.text);
        const previous = dialogue.findLast(
          (p) =>
            p.round === e.round &&
            p.seat !== e.seat &&
            replies.includes(p.seat) &&
            mentions(p.text).includes(e.seat),
        );
        if (
          previous &&
          [previous, e].some((p) =>
            /质疑|怀疑|反驳|矛盾|不信|不认同|不同意|为什么|凭什么|解释|漏洞|说不通/u.test(p.text),
          )
        ) {
          add(
            4,
            who(previous.seat) + '与' + who(e.seat) + '相互点名',
            '两人的说法里，你觉得哪一条更有说服力？',
            previous,
            e,
          );
        }
        const quoted = [...e.text.matchAll(/[“「"]([^”」"]{5,32})[”」"]/gu)];
        const callback = dialogue.findLast(
          (p) => p.seat !== e.seat && quoted.some((m) => p.text.includes(m[1])),
        );
        if (callback)
          add(
            2,
            who(e.seat) + '接住了' + who(callback.seat) + '的原话',
            '再听一遍这句话，你会改变判断吗？',
            callback,
            e,
          );
        dialogue.push(e);
      } else if (e.eventKind === 'vote-reveal' && cast[e.voter]) {
        const prior = dialogue.findLast(
          (p) => p.round === e.round && p.seat === e.voter && p.stage === e.stage,
        );
        const said = prior?.text
          .split(/[。！；\n]/u)
          .map((s) => s.match(commitment))
          .filter(Boolean);
        const promise =
          said?.length === 1 &&
          !/(如果|除非|假如|要是|改投|改票|撤回|开玩笑|并非|不投|[“”「」"])/u.test(prior.text)
            ? said[0]
            : null;
        if (promise && index(promise[1]) !== e.target) {
          add(
            5,
            who(e.voter) +
              '说投' +
              who(index(promise[1])) +
              '，实际' +
              (e.target === null ? '弃票' : '投给' + who(e.target)),
            '从发言到投票，哪条新信息能解释这个变化？',
            prior,
            e,
          );
        }
        if (e.stage === 'pk') {
          const before = votes.findLast(
            (v) => v.round === e.round && v.stage === 'initial' && v.voter === e.voter,
          );
          if (before && before.target !== e.target) {
            const pk = dialogue.filter(
              (p) =>
                p.round === e.round &&
                p.stage === 'pk' &&
                [before.target, e.target].includes(p.seat),
            );
            add(
              3,
              '第' + e.round + '轮 · ' + who(e.voter) + '首投和 PK 复投选择不同',
              '复投只能选择 PK 候选人。听过补充发言后，你会怎么投？',
              before,
              ...pk,
              e,
            );
          }
        }
        votes.push(e);
      } else if (e.eventKind === 'pk')
        add(3, '第' + e.round + '轮最高票并列', '如果这票交给你，你会支持哪一位？', e);
      else if (['winner', 'no-winner'].includes(e.eventKind) && e.revealedRoles?.length === 12) {
        const claim = dialogue.find((p) => suspicion.test(p.text));
        if (claim) {
          const target = index(claim.text.match(suspicion)[1]);
          add(
            1,
            who(claim.seat) + '对' + who(target) + '的早期判断',
            '对照终局身份揭晓，你觉得当时有哪些证据值得相信？',
            claim,
            e,
          );
        }
      }
    }
    const used = new Set(),
      pkRounds = new Set();
    return candidates
      .sort(
        (a, b) =>
          b.rank - a.rank ||
          (a.rank === 3 ? b.sources.length - a.sources.length : 0) ||
          a.startedMs - b.startedMs,
      )
      .filter((c) => {
        const key = c.sources.at(-1).id;
        if (c.rank === 3) {
          const round = c.round;
          if (pkRounds.has(round)) return false;
          pkRounds.add(round);
        }
        if (used.has(key)) return false;
        used.add(key);
        return true;
      })
      .slice(0, 5);
  }
  function time(ms) {
    const s = Math.floor(ms / 1000);
    return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
  }
  function format(item) {
    return [
      item.title,
      ...item.sources.map((s) => time(s.startedMs) + ' ' + s.label + '  ' + s.text),
      item.question,
    ].join('\n');
  }
  async function show(job) {
    const dialog = document.getElementById('topicsDialog'),
      content = document.getElementById('topicsContent');
    content.textContent = '正在核对台词和票型…';
    dialog.dataset.recording = job.id;
    dialog.showModal();
    try {
      const response = await fetch('/api/zodiac/topics/'+encodeURIComponent(job.id), { cache: 'no-store' });
      const data = await response.json();
      if (dialog.dataset.recording !== job.id) return;
      if (!response.ok || data.recordingId !== job.id) throw Error();
      const items = data.items;
      const evidence=document.createElement('section')
      evidence.className='z-evidence'
      const showEvidence=async(source,item)=>{
        const key=source.id
        evidence.dataset.active=key
        const res=await fetch('/api/zodiac/event/'+job.id+'/'+key,{cache:'no-store'})
        if(evidence.dataset.active!==key||dialog.dataset.recording!==job.id)return
        if(!res.ok){evidence.textContent='证据不可用';return}
        const {event,cast}=await res.json()
        evidence.replaceChildren()
        const put=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;evidence.append(el);return el}
        put('small','原始事件重绘 · '+time(event.startedMs)+' · '+source.label)
        if(item.type==='correction'&&item.sources.slice(0,2).includes(source)){
          for(const who of item.sources.slice(0,2)){
            const person=cast.find(p=>p.seat===who.seat)
            const chip=put('span',(who.seat+1)+' 号 '+person.name)
            chip.className=who.id===key?'speaking':''
            const image=document.createElement('img')
            image.src='assets/zodiac/'+person.id+'-thumb.webp';chip.prepend(image)
          }
        }
        put('p',event.text)
        if(event.revealedRoles)put('p',event.revealedRoles.map((r,i)=>(i+1)+' 号 '+r).join(' · '))
        evidence.dataset.shown=key
        evidence.scrollIntoView({block:'start'})
      }
      content.textContent = items.length ? '' : '本局暂无可核实的争议片段。';
      if(!items.length)content.textContent+=' 核对 '+JSON.stringify(data.diagnostics)
      content.append(evidence)
      for (const item of items) {
        const box = document.createElement('article');
        const line = (tag, text) => {
          const node = document.createElement(tag);
          node.textContent = text;
          box.append(node);
          return node;
        };
        line('h3', item.title);
        box.dataset.type=item.type
        line('small',item.visiblePerspective+' · '+item.score+' 分 · '+item.uncertainty)
        for (const source of item.sources) {
          const link = line('a', '▶ ' + time(source.startedMs) + ' · ' + source.label);
          link.href='#'+source.id
          link.dataset.event=source.id
          link.onclick=ev=>{ev.preventDefault();void showEvidence(source,item)}
          line('p', source.text);
        }
        line('strong', item.question);
        const copy = line('button', '复制选题与原话');
        copy.onclick = async () => {
          try {
            await navigator.clipboard.writeText(format(item));
            copy.textContent = '已复制';
          } catch {
            copy.textContent = '请手动选中文字复制';
          }
        };
        const select=line('button','选为制作台主题');
        select.dataset.topicId=item.id;
        select.onclick=()=>{
          try{
            localStorage.setItem('nightfall-selected-topic-v1',JSON.stringify({recordingId:job.id,topicId:item.id,
              topicVersion:'zodiac-director-v3',sourceEventIds:item.sourceEventIds,perspective:item.visiblePerspective,selectedBy:'manual'}));
            select.textContent='已选中，前往制作台';
            select.dataset.selected='true';
          }catch{select.textContent='浏览器无法保存选题'}
        };
        content.append(box);
        box.append(select);
      }
    } catch {
      if (dialog.dataset.recording === job.id)
        content.textContent = '台词稿暂时无法读取，请稍后重试。';
    }
  }
  return { pick, format, show };
});
