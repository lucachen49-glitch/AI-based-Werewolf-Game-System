'use strict';

const library = {
  items: [],
  selected: new Set(),
  page: 0,
  shown: [],
  pending: [],
  removing: false,
  pendingSync: '',
};
const pageSize = 10;
const deletionKey = 'nightfall-last-deleted-recording';

function fileSize(bytes) {
  if (bytes == null) return '无法读取';
  if (bytes < 1024) return bytes + ' B';
  const unit = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : 1;
  return (bytes / 1024 ** unit).toFixed(2) + ' ' + ['B', 'KiB', 'MiB', 'GiB'][unit];
}
function totalSize(items) {
  return fileSize(items.reduce((sum, j) => sum + (j.bytes || 0), 0));
}
function libraryStatus(job) {
  if (job.status === 'ready') return job.complete ? 'complete' : 'unfinished';
  return ['saving', 'recording'].includes(job.status) ? 'processing' : job.status;
}
function libraryRow(row, label, job) {
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.dataset.recordingId = job.id;
  check.checked = library.selected.has(job.id);
  check.setAttribute('aria-label', '选择 ' + job.filename);
  check.disabled = !job.canDelete || library.removing;
  check.onchange = () => {
    if (check.checked) library.selected.add(job.id);
    else library.selected.delete(job.id);
    renderSelection();
  };
  const bytes = document.createElement('strong');
  bytes.textContent = fileSize(job.bytes);
  const remove = document.createElement('button');
  remove.className = 'delete-one';
  remove.disabled = check.disabled;
  remove.textContent = '删除';
  remove.onclick = () => askDelete([job]);
  row.dataset.status = libraryStatus(job);
  row.append(check, label, bytes, remove);
}
function renderSelection() {
  const selected = library.items.filter((j) => library.selected.has(j.id));
  $('librarySelected').textContent =
    '已选 ' + selected.length + ' 条 · 预计释放 ' + totalSize(selected);
  $('deleteSelected').disabled = !selected.length || library.removing;
  const choices = library.shown.filter((j) => j.canDelete);
  const checked = choices.filter((j) => library.selected.has(j.id));
  $('libraryAll').disabled = !choices.length || library.removing;
  $('libraryAll').checked = !!choices.length && checked.length === choices.length;
  $('libraryAll').indeterminate = checked.length > 0 && checked.length < choices.length;
}
function updateLibrary(items) {
  const pendingSync = recordingTranscriptPendingIds()
    .map((id) => id + recordingTranscriptStatus(id))
    .join();
  const changed =
    pendingSync !== library.pendingSync || JSON.stringify(items) !== JSON.stringify(library.items);
  library.pendingSync = pendingSync;
  library.items = items;
  for (const id of library.selected)
    if (!items.some((j) => j.id === id && j.canDelete)) library.selected.delete(id);
  if (view === 'library' && (changed || !$('libraryPage').textContent)) renderLibrary();
}
function renderLibrary() {
  const items = library.items;
  const term = $('librarySearch').value.trim().toLowerCase();
  const status = $('libraryFilter').value;
  const perspective = $('libraryPerspective').value;
  const matched = items.filter(
    (j) =>
      (!status || libraryStatus(j) === status) &&
      (!perspective || (j.perspective || 'legacy') === perspective) &&
      (j.filename + ' ' + new Date(j.createdAt).toLocaleString('zh-CN'))
        .toLowerCase()
        .includes(term),
  );
  if ($('librarySort').value === 'asc') matched.reverse();
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  library.page = Math.min(library.page, pages - 1);
  library.shown = matched.slice(library.page * pageSize, (library.page + 1) * pageSize);
  $('libraryTotal').textContent =
    items.length +
    ' 条记录 · 已占用 ' +
    totalSize(items) +
    ' · ' +
    items.filter((j) => j.status === 'missing').length +
    ' 条视频缺失';
  $('libraryPage').textContent =
    '共 ' + matched.length + ' 条 · ' + (library.page + 1) + ' / ' + pages + ' 页';
  $('libraryPrev').disabled = !library.page;
  $('libraryNext').disabled = library.page + 1 >= pages;
  recordingRenderList(library.shown);
  if (!library.shown.length)
    $('recordingList').textContent = items.length
      ? '没有匹配的录像。'
      : '还没有录像。从游戏大厅选择「录制本局」开始。';
  renderSelection();
}
function askDelete(items) {
  if (library.removing || !items.length || items.some((j) => !j.canDelete)) return;
  library.pending = items.slice();
  $('deleteSummary').textContent =
    '已选择 ' + items.length + ' 条，预计释放 ' + totalSize(items) + '。';
  $('deleteFiles').replaceChildren(
    ...items.map((j) => {
      const li = document.createElement('li');
      li.textContent = j.filename + (j.status === 'missing' ? '（视频缺失，清理关联数据）' : '');
      return li;
    }),
  );
  $('deleteDialog').showModal();
}
function forgetRecording(id) {
  // Discard any list response that was already in flight when the delete finished.
  libraryRequest++;
  removedRecordings.add(id);
  recordingTranscriptOutbox.delete(id);
  if (recordingTranscriptPending()[id]) recordingTranscriptSavePending(id, new Map());
  if ($('topicsDialog').dataset.recording === id) {
    $('topicsDialog').close();
    delete $('topicsDialog').dataset.recording;
    $('topicsContent').replaceChildren();
  }
  library.selected.delete(id);
  library.items = library.items.filter((j) => j.id !== id);
  if (library.pending.some((j) => j.id === id)) {
    library.pending = [];
    $('deleteDialog').close();
  }
}
async function deleteConfirmed() {
  if (library.removing || !library.pending.length) return;
  library.removing = true;
  $('deleteDialog').close();
  const failed = [],
    removed = [];
  const items = library.pending.splice(0);
  renderLibrary();
  for (const job of items) {
    $('libraryMessage').textContent =
      '正在清理 ' + (removed.length + failed.length + 1) + ' / ' + items.length + '…';
    try {
      const result = await recordingRequest('/api/recordings/' + job.id, { method: 'DELETE' });
      if (!result.deleted || result.id !== job.id) throw Error('服务未确认清理结果');
      forgetRecording(job.id);
      removed.push(result);
      try {
        localStorage.setItem(deletionKey, job.id);
      } catch {
        // Storage can be disabled. Other tabs still refresh from the local service.
      }
    } catch (e) {
      failed.push(job.filename + ' · ' + e.message);
      library.selected.add(job.id);
    }
  }
  library.removing = false;
  $('libraryMessage').textContent =
    '已删除 ' +
    removed.length +
    ' 条，清理 ' +
    totalSize(removed) +
    '。' +
    (failed.length ? '以下录像未清理完成，可重试：' + failed.join('；') : '');
  recordingClearNotice();
  recordingUpdateLatestPlayback(library.items);
  recordingUpdateStatusFromList(library.items);
  renderLibrary();
  await refreshRecordings();
}
function initLibrary() {
  $('openLibrary').onclick = () => {
    if (activeRecording || recordingPreparing) {
      toast('请在录制结束后打开录像库');
      return;
    }
    if (portraitMode) setPortraitMode(false);
    if (watchMode) setWatchMode(false);
    switchView('library');
  };
  $('refreshLibrary').onclick = () => {
    $('libraryMessage').textContent = '';
    void refreshRecordings();
  };
  for (const id of ['libraryFilter', 'libraryPerspective', 'librarySort', 'librarySearch']) {
    $(id).addEventListener(id === 'librarySearch' ? 'input' : 'change', () => {
      library.page = 0;
      library.selected.clear();
      renderLibrary();
    });
  }
  $('libraryAll').onchange = () => {
    for (const j of library.shown)
      if (j.canDelete) {
        if ($('libraryAll').checked) library.selected.add(j.id);
        else library.selected.delete(j.id);
      }
    renderLibrary();
  };
  $('libraryPrev').onclick = () => {
    library.page--;
    renderLibrary();
  };
  $('libraryNext').onclick = () => {
    library.page++;
    renderLibrary();
  };
  $('deleteSelected').onclick = () =>
    askDelete(library.items.filter((j) => library.selected.has(j.id)));
  $('confirmDelete').onclick = deleteConfirmed;
  window.addEventListener('storage', (e) => {
    if (e.key !== deletionKey || !/^[a-f0-9-]{36}$/.test(e.newValue)) return;
    forgetRecording(e.newValue);
    recordingUpdateLatestPlayback(library.items);
    recordingUpdateStatusFromList(library.items);
    if (view === 'library') renderLibrary();
  });
}
