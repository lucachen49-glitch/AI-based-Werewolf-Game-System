'use strict';

let recordingIntent = false;
let bulkBusy = false;
function localSeats() {
  return profiles.flatMap((p, i) => (p.control === 'api' ? [] : [i + 1]));
}
async function requestGameStart(record) {
  if (busy || recordingPreparing || activeRecording || bulkBusy) return;
  if (agentProfileRestorePromise) await agentProfileRestorePromise;
  if (busy || connectionTests || connectionBatch || $('startDialog').open) return;
  recordingIntent = record;
  const local = localSeats();
  if (!record && !local.length) return launchGame();
  if (record) setPortraitMode(true);
  $('startHeading').textContent = record ? '录制前确认' : '本局 AI 配置';
  $('startRoster').textContent =
    '大模型 Agent ' +
    (size - local.length) +
    ' 席 · 离线模拟 ' +
    local.length +
    ' 席' +
    (local.length ? '。' + local.join('、') + ' 号将使用离线模拟。' : '。') +
    (local.length < size ? '大模型请求可能产生费用。' : '');
  $('captureNote').textContent = '';
  if (record) {
    const box = $('portraitFrame').getBoundingClientRect();
    const width = Math.round(box.width * devicePixelRatio),
      height = Math.round(box.height * devicePixelRatio);
    $('captureNote').textContent =
      $('perspectiveInput').selectedOptions[0].text +
      ' · 音效' +
      ($('effectsBtn').getAttribute('aria-pressed') === 'true' ? '开' : '关') +
      ' · 音乐' +
      ($('musicBtn').getAttribute('aria-pressed') === 'true' ? '开' : '关') +
      '。画框约 ' +
      width +
      ' × ' +
      height +
      '，输出 1080 × 1920。' +
      (width < 1080 ? '放大可能降低清晰度，建议最大化窗口。' : '') +
      '请选择当前标签页并共享标签页音频。录制期间锁定视角。';
  }
  const mode = local.length === size ? '离线' : '混合';
  $('confirmStart').textContent = local.length
    ? '确认' + mode + '开局' + (record ? '并录制' : '')
    : '授权并录制';
  $('startDialog').showModal();
}
function launchGame() {
  $('startDialog').close();
  recordingClearNotice();
  autoRecording = recordingIntent;
  // Keep screen sharing within the original confirmation click.
  void start().finally(() => {
    autoRecording = false;
  });
}
function loadBulkSource() {
  const value = $('bulkSource').value,
    source = value ? profiles[Number(value)] : null;
  $('bulkEndpoint').value = source?.endpoint || '';
  $('bulkModel').value = source?.model || '';
  $('bulkEffort').value = source?.reasoningEffort || 'medium';
  $('bulkKey').value = '';
  $('bulkCopyKey').checked = false;
  $('bulkCopyKey').disabled = !(source?.key || source?.hasKey);
  $('bulkRemember').checked = source?.rememberKey !== false;
  $('bulkMessage').textContent = '';
}
async function openBulk() {
  if (agentProfileRestorePromise) await agentProfileRestorePromise;
  if (busy || connectionTests || connectionBatch || bulkBusy) return;
  $('bulkSource').replaceChildren(new Option('手动填写', ''));
  $('bulkSeats').replaceChildren();
  profiles.forEach((p, i) => {
    const name = i + 1 + ' 号 ' + p.name;
    if (p.control === 'api') $('bulkSource').add(new Option(name, String(i)));
    const label = document.createElement('label'),
      check = document.createElement('input');
    check.type = 'checkbox';
    check.value = String(i);
    check.onchange = () => {
      $('bulkAll').checked = document.querySelectorAll('#bulkSeats input:checked').length === size;
    };
    label.append(check, name);
    $('bulkSeats').append(label);
  });
  $('bulkAll').checked = false;
  loadBulkSource();
  $('bulkDialog').showModal();
}
function makeBulkDraft(ids, { endpoint, model, effort, key, remember, sourceIndex, copy }) {
  if (!ids.length) throw Error('请选择目标席位。');
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw Error('请填写有效的接口地址。');
  }
  if (
    !model ||
    url.username ||
    url.password ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  )
    throw Error('请填写模型名称和合法的接口地址。');
  const source = profiles[sourceIndex];
  if (copy) {
    if (
      !source ||
      !sameCredentialEndpoint(endpoint, source.endpoint, 'agent') ||
      (!source.key && !source.hasKey)
    )
      throw Error('只能复制同一接口地址的有效密钥。');
    if (key) throw Error('复制密钥和填写新密钥只能选择一种。');
    if (!source.key && !remember) throw Error('已加密的来源密钥只能在本机加密保存。');
    key = source.key;
  }
  const draft = profiles.map((p, i) => {
    if (!ids.includes(i)) return p;
    const same = sameCredentialEndpoint(endpoint, p.endpoint, 'agent');
    if (!same && !copy && !key && (p.key || p.hasKey))
      throw Error(i + 1 + ' 号接口已更换，请填写新密钥。');
    return {
      ...p,
      control: 'api',
      model,
      endpoint,
      reasoningEffort: effort,
      connection: 'untested',
      connectionError: '',
      key: key || (!copy && same ? p.key : ''),
      rememberKey: key || copy ? remember : p.rememberKey,
      hasKey: !copy && same && p.hasKey,
    };
  });
  const data = serializedProfilesFor(draft);
  if (copy && !key) for (const i of ids) data[i].copyKeyFrom = sourceIndex + 1;
  return { draft, data };
}
async function applyBulk() {
  if (bulkBusy || busy || connectionBatch || connectionTests) return;
  bulkBusy = true;
  $('applyBulk').disabled = true;
  try {
    await agentConfigSyncChain;
    const ids = Array.from(document.querySelectorAll('#bulkSeats input:checked'), (el) =>
      Number(el.value),
    );
    const { draft, data } = makeBulkDraft(ids, {
      endpoint: $('bulkEndpoint').value.trim(),
      model: $('bulkModel').value.trim(),
      effort: $('bulkEffort').value,
      key: $('bulkKey').value.trim(),
      remember: $('bulkRemember').checked,
      sourceIndex: $('bulkSource').value === '' ? -1 : Number($('bulkSource').value),
      copy: $('bulkCopyKey').checked,
    });
    const clientSavedAt = new Date().toISOString();
    const response = await fetch('/api/agent-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profiles: data, clientSavedAt, baseSavedAt: agentConfigBaseSavedAt }),
    });
    const body = await response.json();
    if (!response.ok || body.profiles?.length !== size)
      throw Error(body.error?.message || '批量保存失败，请检查本机服务。');
    for (const i of ids) {
      const { hasKey, keyRevision } = body.profiles[i];
      Object.assign(draft[i], { hasKey, keyRevision });
    }
    profiles = draft;
    agentPersistenceRevision++;
    agentConfigBaseSavedAt = body.savedAt;
    $('bulkDialog').close();
    renderAll();
    try {
      writeLocalProfiles(serializedProfiles(), body.savedAt, true);
    } catch {
      toast('已保存到本机服务，浏览器缓存更新失败。');
      return;
    }
    toast('已更新 ' + ids.length + ' 位嘉宾的模型配置。');
  } catch (e) {
    $('bulkMessage').textContent = e.message;
  } finally {
    bulkBusy = false;
    $('applyBulk').disabled = false;
  }
}

function nodeWithText(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function ballotLabel(b) {
  return !b ? '已出局' : !b.eligible ? '无投票资格' : b.target == null ? '弃票' : b.target + '号';
}
function voteMatrix() {
  const table = document.createElement('table');
  table.className = 'vote-matrix';
  const header = table.createTHead().insertRow();
  header.append(nodeWithText('th', '嘉宾'));
  const records = game.voteHistory;
  for (const r of records)
    header.append(nodeWithText('th', '第' + r.round + '轮' + (r.stage === 'pk' ? ' PK' : '首投')));
  const body = table.createTBody();
  for (const c of Zodiac.cast) {
    const row = body.insertRow();
    row.append(nodeWithText('th', c.seat + 1 + ' ' + c.nick));
    for (const r of records) {
      const b = r.ballots.find((b) => b.seat === c.seat + 1);
      const cell = row.insertCell();
      cell.textContent = ballotLabel(b);
      if (b?.target && b.target === r.eliminated) cell.className = 'decisive';
    }
  }
  const result = table.createTFoot().insertRow();
  result.append(nodeWithText('th', '结果'));
  for (const r of records)
    result.insertCell().textContent = r.eliminated
      ? r.eliminated + '号出局'
      : r.result === 'pk'
        ? '平票 PK'
        : '无人出局';
  return table;
}
function seatVotes(id) {
  const seat = Number(id) + 1;
  const details = document.createElement('details');
  details.append(nodeWithText('summary', '查看 ' + seat + ' 号投票与被投'));
  for (const r of game.voteHistory) {
    const voters = r.ballots.filter((b) => b.eligible && b.target === seat).map((b) => b.seat);
    const vote = r.ballots.find((b) => b.seat === seat);
    if (!vote) continue;
    details.append(
      nodeWithText(
        'p',
        '第' +
          r.round +
          '轮' +
          (r.stage === 'pk' ? ' PK' : '首投') +
          ' · ' +
          ballotLabel(vote) +
          ' · ' +
          (voters.length ? '被 ' + voters.join('、') + ' 号投票' : '无人投给该席'),
      ),
    );
  }
  return details;
}
function renderRecordsPanel() {
  const votes = recordTab === 'votes',
    events = recordTab === 'events';
  $('votePanel').hidden = !votes;
  $('eventPanel').hidden = !events;
  $('speechFilters').hidden = $('recordsViewport').hidden = votes || events;
  for (const b of document.querySelectorAll('[data-record-panel]'))
    b.setAttribute('aria-pressed', String(b.dataset.recordPanel === recordTab));
  const key = [gameId, game.voteHistory.length, recordSeat, recordTab].join('-');
  if ($('votePanel').dataset.key !== key) {
    $('votePanel').dataset.key = key;
    $('votePanel').replaceChildren(
      game.voteHistory.length ? voteMatrix() : nodeWithText('p', '首轮投票结束后显示完整票型。'),
    );
    $('seatVotes')?.remove();
    if (recordSeat !== 'all' && game.voteHistory.length) {
      const details = seatVotes(recordSeat);
      details.id = 'seatVotes';
      $('speechFilters').after(details);
    }
    if (votes) $('votePanel').scrollLeft = $('votePanel').scrollWidth;
  }
  if ($('seatVotes')) $('seatVotes').hidden = votes || events;
  $('newRecordsBtn').hidden = votes || events;
}
function showReview() {
  if (game.phase !== 'ended') return;
  const root = $('reviewContent');
  root.replaceChildren(
    nodeWithText('h2', (game.winner ? game.winner + '阵营获胜 · ' : '') + game.winReason),
  );
  const alive = game.alive(),
    wolves = alive.filter((p) => p.role === '狼人').length,
    villagers = alive.filter((p) => p.role === '平民').length;
  root.append(
    nodeWithText(
      'p',
      '第 ' +
        game.round +
        ' 轮 · 存活狼人 ' +
        wolves +
        ' 人 · 神职 ' +
        (alive.length - wolves - villagers) +
        ' 人 · 平民 ' +
        villagers +
        ' 人',
    ),
  );
  const cast = document.createElement('div');
  cast.className = 'review-cast';
  for (const p of game.players)
    cast.append(
      nodeWithText(
        'span',
        p.id +
          1 +
          '号 ' +
          name(p.id) +
          ' · ' +
          p.role +
          ' · ' +
          (p.alive ? '存活' : eliminationInfo(p).label),
      ),
    );
  root.append(cast);
  const votes = document.createElement('div');
  votes.className = 'review-votes';
  votes.append(voteMatrix());
  root.append(nodeWithText('h3', '关键票型'), votes, nodeWithText('h3', '出局与转折'));
  for (const l of game.logs.filter(
    (l) =>
      !l.private &&
      (/天亮了|进入 PK/.test(l.text) ||
        ['hunter-result', 'exile', 'no-exile', 'no-winner'].includes(l.kind)),
  ))
    root.append(nodeWithText('p', '第 ' + l.round + ' 轮 · ' + l.text));
  const stats = usageSummary();
  root.append(
    nodeWithText('h3', 'Agent 请求统计'),
    nodeWithText(
      'p',
      stats.requests +
        ' 次席位请求 · 含重试 ' +
        stats.retries +
        ' 次 · 累计耗时 ' +
        (stats.elapsedMs / 1000).toFixed(1) +
        ' 秒（并行分别计时）',
    ),
    nodeWithText(
      'p',
      '供应商实报 ' +
        stats.reportedTokens +
        ' tokens（' +
        stats.reportedRequests +
        ' 次） · 其余请求估算输入 ' +
        stats.estimatedInput +
        ' tokens',
    ),
  );
  $('reviewDialog').showModal();
}
function initStudio() {
  const mobile = matchMedia('(max-width:950px)');
  mobile.addEventListener('change', (event) => {
    if (portraitMode || watchMode) return;
    spectatorPrefs.railOpen = !event.matches;
    renderSpectator();
  });
  $('recordStart').onclick = () => requestGameStart(true);
  $('confirmStart').onclick = launchGame;
  $('checkAgents').onclick = () => {
    $('startDialog').close();
    if (portraitMode) setPortraitMode(false);
    if (watchMode) setWatchMode(false);
    switchView('agents');
  };
  $('audioSettings').onclick = () => $('soundDialog').showModal();
  $('skipLine').onclick = () => {
    if (!activeRecording && !paused && speechBubble) clearBubble();
  };
  $('reviewGame').onclick = showReview;
  $('retryConnections').onclick = () => testAll(true);
  $('hostDiagnostics').onclick = () => {
    if (window.confirm('主持人诊断将显示各席接口状态，可能暴露夜间行动席位。确认查看？')) {
      hostDiagnostics = true;
      renderAgents();
    }
  };
  $('bulkAgents').onclick = openBulk;
  $('bulkSource').onchange = loadBulkSource;
  $('bulkAll').onchange = () => {
    for (const c of document.querySelectorAll('#bulkSeats input')) c.checked = $('bulkAll').checked;
  };
  $('applyBulk').onclick = applyBulk;
  $('bulkDialog').onclose = () => {
    $('bulkKey').value = '';
  };
  $('bulkDialog').addEventListener('cancel', (e) => {
    if (bulkBusy) e.preventDefault();
  });
  $('bulkDialog').querySelector('form').onsubmit = (e) => {
    if (bulkBusy) e.preventDefault();
  };
  $('eventPanel').append($('commentaryList').closest('.narrator-panel'));
  for (const button of document.querySelectorAll('[data-record-panel]'))
    button.onclick = () => {
      recordTab = button.dataset.recordPanel;
      renderRecordsPanel();
      syncRecordScroll();
    };
  renderRecordsPanel();
}
