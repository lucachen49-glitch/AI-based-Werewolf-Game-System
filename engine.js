(function (root, factory) {
  const api = factory(root.NightfallLimits);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Nightfall = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Limits) {
  'use strict';
  const speechLimit = Limits?.SPEECH_CHAR_LIMIT || 1400;
  function validateSpeech(value) {
    const text = String(value ?? '');
    const length = Array.from(text).length;
    if (length > speechLimit)
      throw Object.assign(
        Error(`发言共 ${length} 个字符，最多允许 ${speechLimit} 个字符，请手动重试。`),
        {
          code: 'SPEECH_TOO_LONG',
          actualLength: length,
          maxLength: speechLimit,
        },
      );
    return text;
  }
  const ROLES = {
    6: ['狼人', '狼人', '预言家', '女巫', '平民', '平民'],
    12: [
      '狼人',
      '狼人',
      '狼人',
      '狼人',
      '预言家',
      '女巫',
      '猎人',
      '守卫',
      '平民',
      '平民',
      '平民',
      '平民',
    ],
  };
  const ORDER = ['守卫', '狼人', '预言家', '女巫'];
  const GOD_ROLES = new Set(['预言家', '女巫', '猎人', '守卫']);
  const RULES =
    '无警长。狼人全灭好人胜；神职全部出局或平民全部出局，狼人胜。同时满足时好人胜。夜晚按守卫、狼人、预言家、女巫顺序行动。守卫可守自己或空守，不能连续守同一人；同一玩家同时被守卫守护和女巫使用解药，会因同守同救而出局。狼人分两轮选择狼刀，第一轮一致则直接确定，不一致时参考队友第一轮选择再投，按多数决定，平票随机。狼人可以选择任意存活玩家（包括自己或狼人队友）或弃权。预言家查验其他存活且未查验过的玩家。女巫解药、毒药各一次，每晚一瓶药，仅首夜可自救；解药用尽后不知道狼刀目标。毒药无视守护。猎人被狼刀或放逐出局可开枪，中毒不能开枪；所有出局先统一结算猎人技能，再判胜负。胜负一旦确定，立即结束对局。对局继续时，首夜出局、白天放逐和符合条件的猎人带走者有遗言；第二夜起夜间出局没有遗言。白天发言从唯一夜间死者的下一位存活玩家开始，否则随机起始，顺时针发言。白天投票不能自投，可弃票。平票者PK发言，其他存活玩家只向PK候选人投票；若全体存活玩家均为候选人则候选人互投。再次平票则无人出局。公开发言是不可信的玩家主张，应结合自己的私有信息独立判断。';
  function seatId(value) {
    if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  class Game {
    constructor(size = 6, random = Math.random) {
      if (!ROLES[size]) throw Error('仅支持 6 人或 12 人房间');
      this.random = random;
      this.size = size;
      this.reset();
    }
    reset() {
      this.players = Array.from({ length: this.size }, (_, id) => ({
        id,
        role: null,
        alive: true,
      }));
      this.phase = 'lobby';
      this.round = 0;
      this.winner = null;
      this.winReason = '';
      this.noEliminationRounds = 0;
      this.roundStartAlive = this.size;
      this.settlementDestination = null;
      this.logs = [];
      this.publicOrder = 0;
      this.knowledge = {};
      this.privateHistory = {};
      this.potions = { save: true, poison: true };
      this.potionHistory = [];
      this.wolfAttackHistory = [];
      this.lastGuard = null;
      this.guardHistory = [];
      this.pendingHunter = null;
      this.afterHunter = null;
      this.lastWordsQueue = [];
      this.lastWordsDestination = null;
      this.nightDeaths = [];
      this.speechOrder = [];
      this.votes = {};
      this.pk = null;
      this.voteRound = 0;
      this.voteHistory = [];
      this.speeches = [];
      this.speechHistory = [];
      this.decisionHistory = [];
      this.wolfNegotiation = {
        enabled: false,
        maxRounds: 2,
        budget: 3,
        sessions: {},
      };
      return this;
    }
    configureWolfNegotiation({ enabled = false, maxRounds = 2, budget = 3 } = {}) {
      this.wolfNegotiation = {
        enabled: Boolean(enabled),
        maxRounds: Math.max(0, Math.min(4, Number(maxRounds) || 0)),
        budget: Math.max(0, Math.min(12, Number(budget) || 0)),
        sessions: {},
      };
      return {
        enabled: this.wolfNegotiation.enabled,
        maxRounds: this.wolfNegotiation.maxRounds,
        budget: this.wolfNegotiation.budget,
      };
    }
    startWolfNegotiation(round = this.round) {
      const wolves = this.alive().filter((p) => p.role === '狼人').map((p) => p.id);
      const current = this.wolfNegotiation.sessions[round];
      if (current) return JSON.parse(JSON.stringify(current));
      const session = {
        round,
        mode: this.wolfNegotiation.enabled ? 'experimental' : 'classic',
        wolfIds: wolves,
        messages: [],
        used: 0,
        finalized: null,
      };
      this.wolfNegotiation.sessions[round] = session;
      return JSON.parse(JSON.stringify(session));
    }
    recordWolfMessage(round, sender, content, recipients = []) {
      const session = this.startWolfNegotiation(round);
      if (!this.wolfNegotiation.enabled) throw Error('经典模式关闭狼队私密协商');
      if (session.used >= this.wolfNegotiation.budget) throw Error('狼队协商预算已用尽');
      if (session.finalized || round !== this.round || !this.players[sender]?.alive ||
          session.messages.filter(m => m.sender === sender).length >= this.wolfNegotiation.maxRounds)
        throw Error('当前协商已结束或达到轮数上限');
      if (!session.wolfIds.includes(sender)) throw Error('只有狼人可以协商');
      const text = String(content || '').trim();
      const targetIds = [...new Set(recipients.filter((id) => session.wolfIds.includes(id) && this.players[id]?.alive))];
      if (!text || text.length > 240 || !targetIds.length) throw Error('狼队协商消息无效');
      const row = { id: `${round}-${session.messages.length + 1}`, round, sender, recipients: targetIds, content: text };
      const target = this.wolfNegotiation.sessions[round];
      target.messages.push(row);
      target.used += 1;
      return JSON.parse(JSON.stringify(row));
    }
    finalizeWolfNegotiation(round, actionId, choices = {}) {
      const session = this.startWolfNegotiation(round);
      if (session.finalized) return JSON.parse(JSON.stringify(session.finalized));
      const safeChoices = Object.fromEntries(session.wolfIds.map((id) => [id, choices[id] ?? null]));
      const result = { round, actionId: String(actionId || `${round}-final`), choices: safeChoices };
      this.wolfNegotiation.sessions[round].finalized = result;
      return JSON.parse(JSON.stringify(result));
    }
    rememberPrivate(id, type, data, stage = 'action') {
      this.privateHistory ||= {};
      const history = (this.privateHistory[id] ||= []);
      if (
        history.some(
          (entry) => entry.round === this.round && entry.type === type && entry.stage === stage,
        )
      )
        return;
      const kind={'seer-action':'seer','wolf-choice':'wolf','guard-action':'guard','witch-action':'witch','hunter-action':'hunter'}[type];
      if(kind) this.recordAction(id,kind,data.target??data.poison??null,stage,data);
      history.push({
        round: this.round,
        phase: this.phase,
        type,
        stage,
        data: JSON.parse(JSON.stringify(data)),
      });
    }
    recordAction(id,action,targetSeat,stage,details={}){
      const actorSeat=id+1;
      if(this.decisionHistory.some(x=>x.actorSeat===actorSeat&&x.round===this.round&&x.action===action&&x.stage===stage))return;
      const prior=this.privateHistory?.[id]?.find(x=>x.round===this.round&&x.type==='vote-decision'&&x.stage===stage);
      const label={wolf:'狼刀选择',guard:'守护',seer:'查验',hunter:'开枪',witch:details.save?'使用解药':details.poison?'使用毒药':'未用药',vote:'投票'}[action];
      const latest=[...this.logs,...this.speechHistory].filter(e=>!e.private&&e.publicOrder<=this.publicOrder)
        .sort((a,b)=>b.publicOrder-a.publicOrder)[0];
      const refs=latest?[typeof latest.id==='string'?latest.id:'public-'+latest.publicOrder]:[];
      this.recordDecisionEvidence({action,round:this.round,stage,actorSeat,targetSeat},
        {summary:prior?.data?.text||label+(targetSeat!=null?' · '+targetSeat+' 号':''),refs,publicOrder:this.publicOrder});
    }
    async negotiateWolfChoices(actors,propose,{timeout=1200}={}){
      const cfg=this.wolfNegotiation;
      if(!cfg.enabled)return 'disabled';
      const session=this.startWolfNegotiation();
      if(session.finished)return session.finished;
      const live=cfg.sessions[this.round],round=this.round;
      let timer;
      try{
        const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('协商超时')),Math.min(5000,timeout))});
        for(let i=0;i<cfg.maxRounds;i++)for(const actor of actors){
          if(live.used>=cfg.budget||live.attempts>=cfg.budget)break;
          live.attempts=(live.attempts||0)+1;
          const result=await Promise.race([deadline,propose(actor.id,i,this.context(actor.id))]);
          if(this.round!==round||!result)throw Error('协商回退');
          this.recordWolfMessage(round,actor.id,result.content,result.recipients);
        }
        live.finished='injected';
      }catch{
        live.messages=[];live.finished='failed_classic';
      }finally{clearTimeout(timer)}
      return live.finished;
    }
    recordDecisionEvidence(action = {}, evidence = {}) {
      const refs = [...new Set(Array.isArray(evidence.refs) ? evidence.refs : [])];
      const visible = new Map([...this.logs,...this.speechHistory].filter((e)=>!e.private && (!e.visibility || e.visibility==='public') && Number.isInteger(e.publicOrder) && e.publicOrder<=this.publicOrder).map(e=>[typeof e.id==='string'?e.id:'public-'+e.publicOrder,e]));
      if(evidence.publicOrder>this.publicOrder)throw Error('不能使用未来公开事件');
      for (const ref of refs) {
        const event = visible.get(ref);
        if (!event || (Number.isInteger(evidence.publicOrder) && (event.publicOrder || 0) > evidence.publicOrder))
          throw Error(`决策证据必须来自当时公开事件: ${ref}`);
      }
      if(!Number.isInteger(action.actorSeat)||!this.players[action.actorSeat-1])throw Error('缺少行动者');
      const row = {
        ...action,
        decisionEvidence: {
          refs,
          summary: String(evidence.summary || '').trim().slice(0, 240),
          capturedPublicOrder: Number.isInteger(evidence.publicOrder) ? evidence.publicOrder : this.publicOrder,
        },
      };
      this.decisionHistory.push(JSON.parse(JSON.stringify(row)));
      return JSON.parse(JSON.stringify(row));
    }
    observeNight(id, victim = null) {
      if (this.players[id]?.role !== '女巫' || !this.players[id].alive) return;
      const victimVisible = this.potions.save;
      const options = this.witchOptions(victim);
      this.rememberPrivate(
        id,
        'witch-observation',
        {
          victimVisible,
          ...(victimVisible ? { target: victim === null ? null : victim + 1 } : {}),
          potions: { ...this.potions },
          canSave: options.canSave,
          poisonAvailable: options.poisonAvailable,
        },
        'observation',
      );
    }
    pick(items) {
      return items.length ? items[Math.floor(this.random() * items.length)] : null;
    }
    alive() {
      return this.players.filter((p) => p.alive);
    }
    start() {
      if (this.phase !== 'lobby') throw Error('本局已经开始');
      const roles = [...ROLES[this.size]];
      for (let i = roles.length - 1; i > 0; i--) {
        let j = Math.floor(this.random() * (i + 1));
        [roles[i], roles[j]] = [roles[j], roles[i]];
      }
      this.players.forEach((p, i) => (p.role = roles[i]));
      this.phase = 'night';
      this.round = 1;
      this.event('第 1 夜开始。天黑请闭眼。');
      return this;
    }
    event(text, privateEvent = false, kind, details = {}) {
      this.logs.push({
        ...details,
        ...(!privateEvent ? { publicOrder: ++this.publicOrder } : {}),
        text,
        round: this.round,
        phase: this.phase,
        ...(privateEvent ? { private: true } : {}),
        ...(kind ? { kind } : {}),
      });
      return text;
    }
    checkWinner() {
      if (this.winner || this.phase === 'lobby' || this.pendingHunter !== null) return this.winner;
      const wolves = this.alive().filter((p) => p.role === '狼人').length;
      const gods = this.alive().filter((p) => GOD_ROLES.has(p.role)).length;
      const villagers = this.alive().filter((p) => p.role === '平民').length;
      if (wolves === 0) {
        this.winner = '好人';
        this.winReason = !gods || !villagers ? '双方同时达成条件，好人优先' : '狼人全部出局';
      } else if (gods === 0 || villagers === 0) {
        this.winner = '狼人';
        this.winReason =
          !gods && !villagers ? '神职、平民全部出局' : !gods ? '屠神成功' : '屠民成功';
      }
      if (this.winner) {
        this.phase = 'ended';
        this.event(`${this.winner}阵营获胜。`);
      }
      return this.winner;
    }
    wolfChoices(choices = {}) {
      return this.alive()
        .filter((p) => p.role === '狼人')
        .map((p) => {
          const raw = choices[p.id]?.target,
            id = seatId(raw),
            target = id === null ? null : this.players[id];
          const valid = !!target?.alive;
          return {
            id: p.id,
            target: valid ? id : null,
            status: valid ? 'selected' : raw === null ? 'abstained' : 'invalid',
          };
        });
    }
    wolfConsensus(choices) {
      const picks = this.wolfChoices(choices);
      return (
        picks.length > 0 &&
        picks.every((p) => p.status !== 'invalid' && p.target === picks[0].target)
      );
    }
    wolfTarget(choices) {
      const counts = {};
      for (const c of this.wolfChoices(choices)) {
        if (c.status === 'selected') counts[c.target] = (counts[c.target] || 0) + 1;
      }
      const max = Math.max(0, ...Object.values(counts));
      return max
        ? this.pick(
            Object.keys(counts)
              .filter((id) => counts[id] === max)
              .map(Number),
          )
        : null;
    }
    witchOptions(victim) {
      const witch = this.alive().find((p) => p.role === '女巫');
      return {
        witchId: witch?.id ?? null,
        victim,
        saveAvailable: this.potions.save,
        poisonAvailable: this.potions.poison,
        selfSaveAllowed: this.round === 1,
        canSave:
          !!witch &&
          this.potions.save &&
          victim !== null &&
          (victim !== witch.id || this.round === 1),
      };
    }
    nightPlan(choices = {}, fixedVictim) {
      if (this.phase !== 'night') throw Error('当前不在夜间');
      let victim = fixedVictim === undefined ? this.wolfTarget(choices) : seatId(fixedVictim);
      if (!this.players[victim]?.alive) victim = null;
      const guard = this.alive().find((p) => p.role === '守卫');
      let guardTarget = guard ? choices[guard.id]?.target : null;
      guardTarget = seatId(guardTarget);
      if (!this.players[guardTarget]?.alive || guardTarget === this.lastGuard) guardTarget = null;
      let seerCheck = null;
      const seer = this.alive().find((p) => p.role === '预言家');
      if (seer) {
        const raw = choices[seer.id]?.target;
        const target = seatId(raw);
        if (
          this.players[target]?.alive &&
          target !== seer.id &&
          this.knowledge[seer.id]?.[target] === undefined
        )
          seerCheck = {
            id: seer.id,
            target,
            result: this.players[target].role === '狼人' ? '狼人' : '好人',
          };
      }
      const witch = this.alive().find((p) => p.role === '女巫');
      const w = witch ? choices[witch.id] || {} : {};
      let saved = false,
        poisoned = null;
      if (
        witch &&
        w.save === true &&
        this.potions.save &&
        victim !== null &&
        (victim !== witch.id || this.round === 1)
      )
        saved = true;
      const poisonRequested = w.poison !== null && w.poison !== undefined && w.poison !== '';
      const poisonTarget = poisonRequested ? seatId(w.poison) : NaN;
      const validPoisonTarget =
        !!witch && this.players[poisonTarget]?.alive && poisonTarget !== witch.id;
      const potionConflict = saved && this.potions.poison && validPoisonTarget;
      if (witch && !saved && this.potions.poison && validPoisonTarget) poisoned = poisonTarget;
      const witchState = this.witchOptions(victim),
        rejected = [];
      if (witch && !saved && w.save)
        rejected.push(
          !this.potions.save
            ? 'save-spent'
            : victim === null
              ? 'no-victim'
              : victim === witch.id && this.round !== 1
                ? 'self-save-forbidden'
                : 'invalid-save',
        );
      if (
        witch &&
        !saved &&
        poisoned === null &&
        w.poison !== null &&
        w.poison !== undefined &&
        w.poison !== ''
      )
        rejected.push(!this.potions.poison ? 'poison-spent' : 'invalid-poison');
      const witchOutcome = {
        type: saved ? 'save' : poisoned !== null ? 'poison' : 'none',
        reasons: saved
          ? potionConflict
            ? ['potion-conflict']
            : []
          : poisoned !== null
            ? []
            : rejected.length
              ? rejected
              : !this.potions.save && !this.potions.poison
                ? ['potions-spent']
                : victim === null
                  ? ['no-victim', 'unused']
                  : ['unused'],
      };
      return {
        victim,
        saved,
        guardTarget,
        poisoned,
        guardId: guard?.id ?? null,
        witchId: witch?.id ?? null,
        seerCheck,
        witchState,
        witchOutcome,
      };
    }
    resolveNight(choices = {}, fixedVictim, { deferSettlement = false } = {}) {
      const plan = this.nightPlan(choices, fixedVictim),
        { victim, saved, guardTarget, poisoned, seerCheck } = plan;
      for (const player of this.alive()) {
        if (player.role === '狼人') {
          const target =
            this.wolfChoices(choices).find((choice) => choice.id === player.id)?.target ?? null;
          this.rememberPrivate(
            player.id,
            'wolf-choice',
            { target: target === null ? null : target + 1 },
            'initial',
          );
          this.rememberPrivate(
            player.id,
            'wolf-result',
            { target: victim === null ? null : victim + 1 },
            'settled',
          );
        } else if (player.role === '女巫') {
          this.observeNight(player.id, victim);
          this.rememberPrivate(player.id, 'witch-action', {
            save: saved,
            poison: poisoned === null ? null : poisoned + 1,
          });
        } else if (player.role === '预言家') {
          this.rememberPrivate(
            player.id,
            'seer-action',
            {
              target: seerCheck ? seerCheck.target + 1 : null,
              result: seerCheck?.result ?? null,
            },
            'settled',
          );
        } else if (player.role === '守卫') {
          this.rememberPrivate(player.id, 'guard-action', {
            target: guardTarget === null ? null : guardTarget + 1,
          });
        }
      }
      this.wolfAttackHistory.push({ round: this.round, target: victim });
      this.lastGuard = guardTarget;
      if (plan.guardId !== null) {
        this.guardHistory.push({
          round: this.round,
          target: guardTarget === null ? null : guardTarget + 1,
        });
      }
      if (saved) {
        this.potions.save = false;
        this.potionHistory.push({ round: this.round, type: 'save', target: victim + 1 });
      }
      if (poisoned !== null) {
        this.potions.poison = false;
        this.potionHistory.push({ round: this.round, type: 'poison', target: poisoned + 1 });
      }
      if (seerCheck) {
        this.knowledge[seerCheck.id] ||= {};
        this.knowledge[seerCheck.id][seerCheck.target] = seerCheck.result;
      }
      const deaths = new Map();
      if (victim !== null && saved === (guardTarget === victim)) deaths.set(victim, 'wolf');
      if (poisoned !== null) deaths.set(poisoned, 'poison');
      this.nightDeaths = [...deaths.keys()].sort((a, b) => a - b);
      this.lastWordsQueue = this.round === 1 ? [...this.nightDeaths] : [];
      for (const [id, cause] of deaths) {
        this.players[id].alive = false;
        this.players[id].cause = cause;
      }
      this.phase = 'discussion';
      this.speeches = [];
      this.event(
        deaths.size
          ? `天亮了。${this.nightDeaths.map((i) => `${i + 1} 号`).join('、')}玩家昨夜出局。`
          : '天亮了。昨夜是平安夜。',
      );
      const hunter = [...deaths].find(
        ([id, cause]) => this.players[id].role === '猎人' && cause !== 'poison',
      );
      if (hunter) {
        this.pendingHunter = hunter[0];
        this.afterHunter = 'discussion';
        this.phase = 'hunter';
        this.rememberPrivate(
          this.pendingHunter,
          'hunter-opportunity',
          { canShoot: true },
          'observation',
        );
        this.event('猎人出局，可选择是否发动技能。', true);
      } else this.#settle('discussion', deferSettlement && deaths.size > 0);
      return { ...plan, deaths: [...this.nightDeaths] };
    }
    #settle(destination, defer) {
      if (defer) {
        this.phase = 'settlement';
        this.settlementDestination = destination;
      } else this.#finishDeaths(destination);
    }
    finishSettlement() {
      if (this.phase !== 'settlement') throw Error('当前没有待处理的出局结算');
      const destination = this.settlementDestination;
      this.settlementDestination = null;
      this.#finishDeaths(destination);
    }
    endWithoutWinner() {
      if (this.phase !== 'night') throw Error('当前无法结束未决对局');
      this.phase = 'ended';
      this.winReason = '僵持结束，无胜方';
      this.event('主持人结束了僵持对局，本局没有胜方。', false, 'no-winner');
    }
    #finishDeaths(destination) {
      if (this.checkWinner()) {
        this.lastWordsQueue = [];
        return;
      }
      if (this.lastWordsQueue.length) {
        this.lastWordsQueue.sort((a, b) => a - b);
        this.lastWordsDestination = destination;
        this.phase = 'lastWords';
      } else if (destination === 'night') this.#nextNight();
      else {
        this.phase = 'discussion';
        const ids = this.alive().map((p) => p.id);
        const first =
          this.nightDeaths.length === 1
            ? (ids.find((id) => id > this.nightDeaths[0]) ?? ids[0])
            : this.pick(ids);
        const start = ids.indexOf(first);
        this.speechOrder = ids.slice(start).concat(ids.slice(0, start));
      }
    }
    addLastWord(id, text) {
      if (
        this.phase !== 'lastWords' ||
        !this.lastWordsQueue.length ||
        this.lastWordsQueue[0] !== id
      )
        throw Error('当前不是该玩家的遗言顺序');
      const speech = validateSpeech(text);
      this.lastWordsQueue.shift();
      this.speechHistory.push({
        id,
        text: speech,
        publicOrder: ++this.publicOrder,
        round: this.round,
        pk: false,
        lastWords: true,
      });
    }
    finishLastWords() {
      if (this.phase !== 'lastWords' || this.lastWordsQueue.length) throw Error('遗言尚未完成');
      const destination = this.lastWordsDestination;
      this.lastWordsDestination = null;
      this.#finishDeaths(destination);
    }
    addSpeech(id, text) {
      if (this.phase !== 'discussion') throw Error('当前不是发言阶段');
      if (!this.players[id]?.alive) throw Error('出局玩家不能发言');
      this.recordSpeech(id, text);
    }
    recordSpeech(id, text) {
      if (
        !this.players[id]?.alive ||
        !(this.phase === 'discussion' || (this.phase === 'voting' && this.pk?.includes(id)))
      )
        throw Error('当前不能发言');
      if (this.speeches.some((s) => s.id === id && s.pk === !!this.pk)) throw Error('本轮已经发言');
      const entry = {
        id,
        text: validateSpeech(text),
        round: this.round,
        pk: !!this.pk,
        publicOrder: ++this.publicOrder,
      };
      this.speeches.push(entry);
      this.speechHistory.push(entry);
    }
    canVote(id) {
      return (
        !!this.players[id]?.alive &&
        (!this.pk?.includes(id) || this.alive().every((p) => this.pk.includes(p.id)))
      );
    }
    candidateOrder(id, task, random = this.random) {
      const legal = this.legalTargets(id, task);
      const order = [...legal];
      for (let i = order.length - 1; i > 0; i -= 1) {
        const value = Number(random());
        const j = Math.max(0, Math.min(i, Math.floor((Number.isFinite(value) ? value : 0) * (i + 1))));
        [order[i], order[j]] = [order[j], order[i]];
      }
      return order;
    }

    legalTargets(id, task) {
      const p = this.players[id];
      if (this.winner || !p || (!p.alive && !(task === 'hunter' && this.pendingHunter === id)))
        return [];
      if (task === 'vote' && !this.canVote(id)) return [];
      if (task === 'night' && !ORDER.includes(p.role)) return [];
      return this.alive()
        .filter((t) => {
          if (task === 'night' && p.role === '狼人') return true;
          if (task === 'night' && p.role === '守卫') return t.id !== this.lastGuard;
          if (task === 'night' && p.role === '预言家' && this.knowledge[id]?.[t.id] !== undefined)
            return false;
          if (t.id === id) return false;
          if (task === 'vote' && this.pk) return this.pk.includes(t.id);
          return true;
        })
        .map((t) => t.id + 1);
    }
    openVoting() {
      if (this.phase !== 'discussion') throw Error('当前不是发言阶段');
      this.phase = 'voting';
      this.votes = {};
      this.pk = null;
      this.voteRound = 0;
      this.event('开始公开投票。可弃票。');
    }
    votingPreview() {
      // The opening transition only mutates phase, vote fields and the event log.
      const preview = Object.assign(new Game(this.size, this.random), this, {
        logs: this.logs.slice(),
      });
      Game.prototype.openVoting.call(preview);
      return preview;
    }
    normalizedVote(id, value) {
      const target = seatId(value);
      return target !== null && this.legalTargets(id, 'vote').includes(target + 1) ? target : null;
    }
    resolveVotes(votes = {}, { deferSettlement = false } = {}) {
      if (this.phase !== 'voting') throw Error('当前不是投票阶段');
      const counts = {};
      this.votes = {};
      const ballots = this.alive().map(({ id }) => {
        const eligible = this.canVote(id);
        const target = this.normalizedVote(id, votes[id]);
        this.votes[id] = target;
        if(eligible)this.recordAction(id,'vote',target===null?null:target+1,this.voteRound?'pk':'initial');
        if (target !== null) counts[target] = (counts[target] || 0) + 1;
        return { seat: id + 1, eligible, target: target === null ? null : target + 1 };
      });
      const max = Math.max(0, ...Object.values(counts));
      const top = Object.keys(counts)
        .filter((i) => counts[i] === max)
        .map(Number);
      const needsPk = top.length > 1 && this.voteRound === 0;
      const eliminated = top.length === 1 ? top[0] + 1 : null;
      this.voteHistory.push({
        round: this.round,
        stage: this.voteRound === 0 ? 'initial' : 'pk',
        decisionPublicOrder: this.publicOrder,
        publicOrder: this.publicOrder + 1,
        ballots,
        result: needsPk ? 'pk' : eliminated === null ? 'no-exile' : 'exile',
        eliminated,
        pkCandidates: needsPk ? top.map((id) => id + 1) : [],
      });
      this.event(
        '票型：' +
          ballots
            .map(
              ({ seat, eligible, target }) =>
                `${seat}→${eligible ? (target ?? '弃票') : '无投票资格'}`,
            )
            .join('，'),
      );
      if (needsPk) {
        this.pk = top;
        this.voteRound = 1;
        this.event(`${top.map((i) => i + 1).join('、')} 号平票，进入 PK 发言与第二轮投票。`);
        return { tie: true, pk: top };
      }
      this.pk = null;
      if (top.length === 1) {
        const p = this.players[top[0]];
        p.alive = false;
        p.cause = 'vote';
        this.lastWordsQueue = [p.id];
        this.event(`${p.id + 1} 号玩家被投票放逐。`, false, 'exile');
        if (p.role === '猎人') {
          this.pendingHunter = p.id;
          this.afterHunter = 'night';
          this.phase = 'hunter';
          this.rememberPrivate(
            this.pendingHunter,
            'hunter-opportunity',
            { canShoot: true },
            'observation',
          );
          this.event('猎人可选择开枪。', true);
          return { eliminated: p.id, hunter: true };
        }
      } else this.event('本轮无人被放逐。', false, 'no-exile');
      this.#settle('night', deferSettlement && top.length === 1);
      return { eliminated: top.length === 1 ? top[0] : null };
    }
    shoot(target) {
      if (this.phase !== 'hunter') throw Error('当前没有猎人技能');
      if (this.pendingHunter === null || !this.players[this.pendingHunter])
        throw Error('没有可发动技能的猎人');
      let victim = null;
      if (target !== null && target !== undefined) {
        victim = seatId(target);
        if (victim === null || !this.players[victim]?.alive || victim === this.pendingHunter)
          throw Error('猎人目标无效');
      }
      this.rememberPrivate(this.pendingHunter, 'hunter-action', {
        target: victim === null ? null : victim + 1,
      });
      if (victim !== null) {
        const p = this.players[victim];
        p.alive = false;
        p.cause = 'hunter';
        if (this.lastWordsQueue.includes(this.pendingHunter)) this.lastWordsQueue.push(victim);
        this.event(
          `${this.pendingHunter + 1} 号猎人发动技能，带走 ${p.id + 1} 号玩家。`,
          false,
          'hunter-result',
          { shooter: this.pendingHunter, target: victim },
        );
      } else this.event('猎人放弃开枪。', true);
      this.pendingHunter = null;
      const destination = this.afterHunter;
      this.afterHunter = null;
      this.#finishDeaths(destination);
    }
    #nextNight() {
      if (
        this.winner ||
        this.pendingHunter !== null ||
        this.lastWordsQueue.length ||
        !['voting', 'lastWords', 'hunter', 'settlement'].includes(this.phase)
      )
        throw Error('当前不能进入下一夜');
      const living = this.alive().length;
      this.noEliminationRounds = living === this.roundStartAlive ? this.noEliminationRounds + 1 : 0;
      this.roundStartAlive = living;
      this.round++;
      this.phase = 'night';
      this.speeches = [];
      this.event(`第 ${this.round} 夜开始。`);
    }
    context(id, names = []) {
      const player = this.players[id];
      const speeches = this.speechHistory;
      const events = this.logs.filter((event) => !event.private);
      return {
        privateHistory: JSON.parse(JSON.stringify(this.privateHistory?.[id] || [])),
        visiblePublicOrder: this.publicOrder,
        seat: id + 1,
        name: names[id] || String(id + 1) + '号',
        role: player.role,
        phase: this.phase,
        round: this.round,
        alive: player.alive,
        players: this.players.map((item) => ({
          seat: item.id + 1,
          name: names[item.id] || String(item.id + 1) + '号',
          alive: item.alive,
        })),
        wolfTeammates:
          player.role === '狼人'
            ? this.players
                .filter((item) => item.role === '狼人' && item.id !== id)
                .map((item) => item.id + 1)
            : undefined,
        ...(player.role === '狼人'
          ? {
              wolfAttackHistory: this.wolfAttackHistory.map(({ round, target }) => ({
                round,
                target: target === null ? null : target + 1,
              })),
              wolfNegotiation: this.wolfNegotiation.enabled && player.alive
                ? { mode:'experimental', round:this.round, messages: (this.wolfNegotiation.sessions[this.round]?.messages || [])
                    .filter(m => m.round === this.round && m.recipients.includes(id))
                    .map(({sender,content,round})=>({senderSeat:sender+1,content,round})) }
                : { mode: 'classic', messages: [] },
            }
          : {}),
        checks: Object.fromEntries(
          Object.entries(player.role === '预言家' ? this.knowledge[id] || {} : {}).map(
            ([seat, result]) => [Number(seat) + 1, result],
          ),
        ),
        potions: player.role === '女巫' ? { ...this.potions } : undefined,
        ...(player.role === '女巫'
          ? { potionHistory: this.potionHistory.map((entry) => ({ ...entry })) }
          : {}),
        lastGuard:
          player.role === '守卫'
            ? this.lastGuard === null
              ? null
              : this.lastGuard + 1
            : undefined,
        ...(player.role === '守卫'
          ? { guardHistory: this.guardHistory.map((entry) => ({ ...entry })) }
          : {}),
        voteHistory: this.voteHistory.map((record) => ({
          ...record,
          ballots: record.ballots.map((ballot) => ({ ...ballot })),
          pkCandidates: [...record.pkCandidates],
        })),
        decisionHistory: this.decisionHistory.filter(r=>r.actorSeat===id+1 && r.decisionEvidence.capturedPublicOrder<=this.publicOrder).map((record) => ({
          action: record.action, round:record.round, stage:record.stage,
          actorSeat: record.actorSeat,
          targetSeat: record.targetSeat,
          decisionEvidence: JSON.parse(JSON.stringify(record.decisionEvidence)),
        })),
        pk: this.pk?.map((item) => item + 1),
        speeches: speeches.map((item, index) => ({
          sequence: index + 1,
          ...(Number.isInteger(item.publicOrder) ? { publicOrder: item.publicOrder } : {}),
          seat: item.id + 1,
          text: item.text,
          round: item.round,
          pk: item.pk,
          ...(item.lastWords ? { lastWords: true } : {}),
        })),
        publicEvents: events.map((event) => ({
          ...(Number.isInteger(event.publicOrder) ? { publicOrder: event.publicOrder } : {}),
          round: event.round,
          phase: event.phase,
          text: event.text,
          ...(event.kind === 'hunter-result' &&
          Number.isInteger(event.shooter) &&
          Number.isInteger(event.target)
            ? { kind: event.kind, shooter: event.shooter + 1, target: event.target + 1 }
            : {}),
        })),
      };
    }
  }
  return { Game, ROLES, ORDER, RULES };
});
