'use strict';
const fs = require('node:fs');
const path = require('node:path');
const tasks = new Set(['speech', 'night', 'vote', 'hunter']);
const networkErrorCodes = new Set([
  'EACCES',
  'EPERM',
  'EAI_AGAIN',
  'ENOTFOUND',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'EADDRNOTAVAIL',
  'EPIPE',
  'ABORT_ERR',
  'ERR_STREAM_PREMATURE_CLOSE',
  'ERR_AGENT_REDIRECT',
  'ERR_UPSTREAM_REDIRECT',
  'ERR_UPSTREAM_UPGRADE',
  'UPSTREAM_PRIVATE_ADDRESS',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_SSL_WRONG_VERSION_NUMBER',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'UND_ERR_ABORTED',
]);
const configFailureReasons = new Set([
  'timeout',
  'spawn_failed',
  'process_exit',
  'input_failed',
  'output_limit',
  'empty_output',
  'windows_required',
  'invalid_record',
  'file_read_failed',
  'invalid_profiles',
  'unknown',
]);
const events = new Set([
  'game_completed',
  'started',
  'retrying',
  'response_received',
  'failed',
  'cancelled',
  'validation_failed',
  'stopped',
  'action_validated',
  'speech_local_checked',
  'speech_review_started',
  'speech_review_received',
]);

const validationRules = {
  ACTION_OBJECT_REQUIRED: {
    field: 'action',
    expected: 'object',
    reason: '行动结果必须是 JSON 对象',
  },
  SPEECH_REQUIRED: {
    field: 'speech',
    expected: 'non_empty_string',
    reason: '缺少 speech 发言字段',
  },
  SPEECH_TYPE: { field: 'speech', expected: 'non_empty_string', reason: 'speech 字段必须是字符串' },
  SPEECH_EMPTY: {
    field: 'speech',
    expected: 'non_empty_string',
    reason: 'speech 发言为空或仅有空白',
  },
  SPEECH_STYLE: {
    field: 'speech',
    expected: 'scene_style_constraints',
    reason: '发言风格或场景长度约束未满足',
  },
  SPEECH_VOTE_ELIGIBILITY: {
    field: 'speech',
    expected: 'current_vote_eligibility',
    reason: '当前投票资格与规则不符',
  },
  SPEECH_TOO_LONG: {
    field: 'speech',
    expected: 'at_most_1400_unicode_characters',
    reason: '发言超过 1400 个 Unicode 字符',
  },
  SPEECH_SEAT_MISMATCH: {
    field: 'speech',
    expected: 'current_speaker_seat',
    reason: '发言自报座号与当前席位不符',
  },
  SPEAKER_SEAT_REQUIRED: {
    field: 'speakerSeat',
    expected: 'current_speaker_seat',
    reason: '缺少 speakerSeat 字段',
  },
  SPEAKER_SEAT_TYPE: {
    field: 'speakerSeat',
    expected: 'integer_seat',
    reason: 'speakerSeat 必须是整数',
  },
  SPEAKER_SEAT_RANGE: {
    field: 'speakerSeat',
    expected: 'seat_in_room',
    reason: 'speakerSeat 超出本房间范围',
  },
  SPEAKER_SEAT_MISMATCH: {
    field: 'speakerSeat',
    expected: 'current_speaker_seat',
    reason: 'speakerSeat 与请求席位不符',
  },
  SPEECH_PRIVATE_SOURCE: {
    field: 'speech',
    expected: 'visible_system_notification',
    reason: '系统私有通知来源与可见记录不符',
  },
  SPEECH_PUBLIC_DEATH: {
    field: 'speech',
    expected: 'official_public_death_history',
    reason: '出局陈述与正式公开记录矛盾',
  },
  SPEECH_SELF_VOTE: {
    field: 'speech',
    expected: 'official_self_vote_history',
    reason: '本人历史投票陈述与官方票型不符',
  },
  SPEECH_OPPORTUNITY: {
    field: 'speech',
    expected: 'recorded_self_speech_opportunities',
    reason: '本人后续回应或发言机会与实际记录不符',
  },
  SPEECH_CHRONOLOGY: {
    field: 'speech',
    expected: 'recorded_speech_order',
    reason: '引用的后续回应与实际发言顺序不符',
  },
  SPEECH_REMAINING_TURNS: {
    field: 'speech',
    expected: 'actual_remaining_speakers',
    reason: '末位仍声称等待本批后续发言再决定',
  },
  TARGET_REQUIRED: { field: 'target', expected: 'seat_or_null', reason: '缺少 target 目标字段' },
  TARGET_TYPE: {
    field: 'target',
    expected: 'seat_or_null',
    reason: 'target 必须是整数座位号或 null',
  },
  TARGET_OUT_OF_RANGE: {
    field: 'target',
    expected: 'seat_or_null',
    reason: 'target 座位号超出本房间范围',
  },
  TARGET_NOT_ALLOWED: {
    field: 'target',
    expected: 'allowed_seat_or_null',
    reason: 'target 不在本次行动的合法目标中',
  },
  SAVE_REQUIRED: { field: 'save', expected: 'boolean', reason: '缺少 save 行动字段' },
  SAVE_TYPE: { field: 'save', expected: 'boolean', reason: 'save 字段必须是布尔值' },
  POISON_REQUIRED: { field: 'poison', expected: 'seat_or_null', reason: '缺少 poison 目标字段' },
  POISON_TYPE: {
    field: 'poison',
    expected: 'seat_or_null',
    reason: 'poison 必须是整数座位号或 null',
  },
  POISON_OUT_OF_RANGE: {
    field: 'poison',
    expected: 'seat_or_null',
    reason: 'poison 座位号超出本房间范围',
  },
  SAVE_UNAVAILABLE: {
    field: 'save',
    expected: 'available_action',
    reason: '当前规则或资源状态不允许执行 save 行动',
  },
  POTION_CONFLICT: {
    field: 'poison',
    expected: 'one_action_only',
    reason: '同一晚同时使用两种互斥技能',
  },
  POISON_UNAVAILABLE: {
    field: 'poison',
    expected: 'available_action',
    reason: '当前资源状态不允许执行 poison 行动',
  },
  POISON_NOT_ALLOWED: {
    field: 'poison',
    expected: 'allowed_seat_or_null',
    reason: 'poison 不在本次行动的合法目标中',
  },
};
const validationTypes = new Set([
  'missing',
  'null',
  'array',
  'object',
  'string',
  'number',
  'boolean',
]);

function scrubText(value) {
  return value
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [redacted]')
    .replace(
      /(["']?(?:x-api-key|api[_ -]?key|authorization|access[_ -]?token|client[_ -]?secret|token|secret|password|key)["']?\s*:\s*)("[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
      '$1"[redacted]"',
    )
    .replace(
      /\b(api[_ -]?key|authorization|access[_ -]?token|token|secret|password)\s*=\s*[^\s,;]+/gi,
      '$1=[redacted]',
    )
    .replace(
      /([?&](?:api[_-]?key|authorization|access[_-]?token|key|token|secret|signature|sig)=)[^&\s]+/gi,
      '$1[redacted]',
    )
    .replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}\b/g, '[redacted-key]');
}
function diagnosticMessages(messages) {
  if (!Array.isArray(messages) || messages.length > 128) return;
  return messages.map((message) => ({
    role: ['system', 'developer', 'user', 'assistant'].includes(message?.role)
      ? message.role
      : 'unknown',
    content:
      typeof message?.content === 'string'
        ? scrubText(message.content)
        : Array.isArray(message?.content)
          ? message.content.map((part) =>
              typeof part === 'string'
                ? scrubText(part)
                : part && typeof part === 'object'
                  ? {
                      type: part.type,
                      text: typeof part.text === 'string' ? scrubText(part.text) : undefined,
                    }
                  : part,
            )
          : undefined,
  }));
}

function safeValidation(input) {
  if (
    !input ||
    input.version !== 1 ||
    typeof input.rule !== 'string' ||
    !Object.hasOwn(validationRules, input.rule)
  )
    return;
  const rule = validationRules[input.rule];
  const result = {
    version: 1,
    rule: input.rule,
    field: rule.field,
    expected: rule.expected,
    reason: rule.reason,
  };
  if (validationTypes.has(input.actualType)) result.actualType = input.actualType;
  if (input.roomSize === 6 || input.roomSize === 12) result.roomSize = input.roomSize;
  if (input.fieldTypes && typeof input.fieldTypes === 'object') {
    result.fieldTypes = {};
    for (const field of ['target', 'save', 'poison', 'speech', 'speakerSeat']) {
      if (validationTypes.has(input.fieldTypes[field]))
        result.fieldTypes[field] = input.fieldTypes[field];
    }
  }
  if (['SPEECH_TOO_LONG', 'SPEECH_STYLE'].includes(input.rule)) {
    for (const field of ['actualLength', 'maxLength'])
      if (Number.isSafeInteger(input[field]) && input[field] >= 0) result[field] = input[field];
  }
  if (rule.field === 'speakerSeat') {
    if (
      Number.isInteger(input.expectedSeat) &&
      input.expectedSeat >= 1 &&
      input.expectedSeat <= (result.roomSize || 12)
    )
      result.expectedSeat = input.expectedSeat;
    if (Number.isSafeInteger(input.actualSeat)) result.actualSeat = input.actualSeat;
  }
  if (Array.isArray(input.issues) && rule.field === 'speech') {
    const speechRules = new Set([
      'SPEECH_SEAT_MISMATCH',
      'SPEECH_PRIVATE_SOURCE',
      'SPEECH_PUBLIC_DEATH',
      'SPEECH_CHRONOLOGY',
      'SPEECH_SELF_VOTE',
      'SPEECH_VOTE_ELIGIBILITY',
      'SPEECH_OPPORTUNITY',
      'SPEECH_REMAINING_TURNS',
    ]);
    result.issues = input.issues
      .slice(0, 6)
      .filter((issue) => issue && speechRules.has(issue.rule))
      .map((issue) => {
        const detail = { rule: issue.rule };
        if (Number.isSafeInteger(issue.round) && issue.round >= 1) detail.round = issue.round;
        if (['discussion', 'pk', 'lastWords', 'night'].includes(issue.stage))
          detail.stage = issue.stage;
        if (Array.isArray(issue.relatedSeats))
          detail.relatedSeats = issue.relatedSeats
            .slice(0, 2)
            .filter(
              (seat) => Number.isInteger(seat) && seat >= 1 && seat <= (result.roomSize || 12),
            );
        if (typeof issue.text === 'string') detail.text = scrubText(issue.text).slice(0, 5600);
        if (Array.isArray(issue.evidenceRefs))
          detail.evidenceRefs = issue.evidenceRefs
            .filter((ref) => typeof ref === 'string')
            .slice(0, 12)
            .map((ref) => scrubText(ref).slice(0, 100));
        return detail;
      });
  }
  if (rule.field === 'target' || rule.field === 'poison') {
    for (const field of ['isInteger', 'inSeatRange', 'targetAllowed']) {
      if (typeof input[field] === 'boolean') result[field] = input[field];
    }
    if (
      Number.isInteger(input.allowedTargetCount) &&
      input.allowedTargetCount >= 0 &&
      input.allowedTargetCount <= (result.roomSize || 12)
    )
      result.allowedTargetCount = input.allowedTargetCount;
  }
  return result;
}

function safeSpeechAudit(input) {
  if (
    !input ||
    ![1, 2, 3].includes(input.version) ||
    !Number.isInteger(input.seat) ||
    input.seat < 1 ||
    input.seat > 12 ||
    !Number.isInteger(input.round) ||
    input.round < 1 ||
    typeof input.speech !== 'string'
  )
    return;
  const result = {
    version: input.version,
    ...(input.method === 'local-rules' ? { method: input.method } : {}),
    seat: input.seat,
    round: input.round,
    speech: scrubText(input.speech).slice(0, 5600),
  };
  if (Number.isFinite(input.validationDurationMs) && input.validationDurationMs >= 0)
    result.validationDurationMs = input.validationDurationMs;
  if (typeof input.originalSpeech === 'string')
    result.originalSpeech = scrubText(input.originalSpeech).slice(0, 5600);
  const fields = [
    'replacement',
    'text',
    'kind',
    'source',
    'certainty',
    'round',
    'stage',
    'subjectSeat',
    'targetSeat',
    'value',
    'affirmed',
    'evidenceRefs',
    'origin',
    'status',
    'rule',
    'code',
    'reason',
    'expected',
  ];
  const expectedFields = [
    'evidenceRef',
    'round',
    'timing',
    'target',
    'eligible',
    'visibleNoticeRefs',
    'received',
    'seat',
    'remainingSeats',
    'nextStage',
    'anchorRef',
    'completedRefs',
    'current',
    'beforeRef',
    'afterRef',
    'beforeSequence',
    'afterSequence',
  ];
  const scalar = (value) =>
    value === null ||
    typeof value === 'boolean' ||
    Number.isFinite(value) ||
    typeof value === 'string';
  const cleanValue = (value) =>
    typeof value === 'string' ? scrubText(value).slice(0, 5600) : value;
  for (const list of ['claims', 'issues', 'warnings', 'checks', 'repairs']) {
    result[list] = (Array.isArray(input[list]) ? input[list] : []).slice(0, 256).map((item) => {
      const detail = {};
      if (!item || typeof item !== 'object') return detail;
      for (const field of fields) {
        const value = item[field];
        if (field === 'expected' && value && typeof value === 'object') {
          detail.expected = {};
          for (const key of expectedFields) {
            if (scalar(value[key])) detail.expected[key] = cleanValue(value[key]);
            else if (Array.isArray(value[key]))
              detail.expected[key] = value[key].filter(scalar).slice(0, 128).map(cleanValue);
          }
        } else if (scalar(value)) detail[field] = cleanValue(value);
        else if (field === 'evidenceRefs' && Array.isArray(value))
          detail[field] = value
            .filter((ref) => typeof ref === 'string')
            .slice(0, 12)
            .map(cleanValue);
      }
      return detail;
    });
  }
  return result;
}

const gameRecordFields = new Set([
  'publicOrder',
  'decisionPublicOrder',
  'visiblePublicOrder',
  'change',
  'evidenceRefs',
  'round',
  'phase',
  'kind',
  'text',
  'private',
  'seat',
  'id',
  'target',
  'eligible',
  'stage',
  'ballots',
  'pkCandidates',
  'abstentions',
  'exiled',
  'eliminated',
  'counts',
  'tied',
  'result',
  'type',
  'data',
  'save',
  'poison',
  'canShoot',
  'victimVisible',
  'potions',
  'canSave',
  'poisonAvailable',
  'sequence',
  'pk',
  'lastWords',
  'timing',
  'source',
  'shooter',
  'choices',
  'alive',
  'role',
  'name',
  'cause',
  'entries',
]);
function safeGameRecord(value, depth = 0) {
  if (depth > 16) throw Error('对局快照嵌套过深');
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map((item) => safeGameRecord(item, depth + 1));
  if (!value || typeof value !== 'object') throw Error('对局快照字段无效');
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => gameRecordFields.has(key) || /^(?:[0-9]|1[0-2])$/.test(key))
      .map(([key, item]) => [key, safeGameRecord(item, depth + 1)]),
  );
}
function safeGameSnapshot(input) {
  const roles = new Set(['狼人', '预言家', '女巫', '守卫', '猎人', '平民']);
  if (
    !input ||
    input.version !== 1 ||
    input.phase !== 'ended' ||
    !Number.isInteger(input.round) ||
    input.round < 1 ||
    ![null, '好人', '狼人'].includes(input.winner) ||
    !Array.isArray(input.players) ||
    ![6, 12].includes(input.players.length) ||
    !Array.isArray(input.logs) ||
    !Array.isArray(input.voteHistory) ||
    !Array.isArray(input.speechHistory) ||
    !Array.isArray(input.privateHistory)
  )
    throw Error('终局快照无效');
  const seats = new Set();
  const players = input.players.map((player) => {
    if (
      !player ||
      !Number.isInteger(player.seat) ||
      player.seat < 1 ||
      player.seat > input.players.length ||
      seats.has(player.seat) ||
      !roles.has(player.role) ||
      typeof player.alive !== 'boolean'
    )
      throw Error('终局玩家信息无效');
    seats.add(player.seat);
    return {
      seat: player.seat,
      role: player.role,
      alive: player.alive,
      ...(typeof player.cause === 'string' ? { cause: scrubText(player.cause) } : {}),
    };
  });
  return {
    version: 1,
    phase: 'ended',
    round: input.round,
    winner: input.winner,
    players,
    logs: safeGameRecord(input.logs),
    voteHistory: safeGameRecord(input.voteHistory),
    speechHistory: safeGameRecord(input.speechHistory),
    privateHistory: safeGameRecord(input.privateHistory),
  };
}

function safeEntry(entry) {
  const result = {
    time: new Date().toISOString(),
    event: events.has(entry.event) ? entry.event : 'failed',
  };
  if (typeof entry.requestId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(entry.requestId))
    result.requestId = entry.requestId;
  if (
    typeof entry.logicalActionId === 'string' &&
    /^[a-zA-Z0-9_-]{1,100}$/.test(entry.logicalActionId)
  )
    result.logicalActionId = entry.logicalActionId;
  if (Number.isSafeInteger(entry.attemptNumber) && entry.attemptNumber >= 0)
    result.attemptNumber = entry.attemptNumber;
  if (typeof entry.gameId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(entry.gameId))
    result.gameId = entry.gameId;
  if (result.event === 'game_completed') {
    result.source = 'browser';
    result.snapshot = safeGameSnapshot(entry.snapshot);
  }
  if (
    typeof entry.previousRequestId === 'string' &&
    /^[-a-zA-Z0-9_]{1,80}$/.test(entry.previousRequestId)
  )
    result.previousRequestId = entry.previousRequestId;
  if (['manual', 'fact', 'style', 'format'].includes(entry.retryKind))
    result.retryKind = entry.retryKind;
  if (['timeout', 'network', 'format', 'validation'].includes(entry.failureType))
    result.failureType = entry.failureType;
  if (entry.task === 'vote' && result.event === 'action_validated') {
    const summary = entry.decisionSummary;
    if (
      summary &&
      typeof summary.text === 'string' &&
      summary.text.trim() &&
      Array.from(summary.text).length <= 160 &&
      ['new_information', 'reevaluation', 'strategy', 'unchanged', 'unspecified'].includes(
        summary.change,
      ) &&
      Array.isArray(summary.evidenceRefs) &&
      summary.evidenceRefs.length <= 8 &&
      summary.evidenceRefs.every((ref) => typeof ref === 'string')
    )
      result.decisionSummary = {
        text: scrubText(summary.text),
        change: summary.change,
        evidenceRefs: summary.evidenceRefs.map((ref) => scrubText(ref).slice(0, 100)),
      };
    if (entry.decisionWarning === 'VOTE_SUMMARY_INVALID')
      result.decisionWarning = entry.decisionWarning;
  }
  if (tasks.has(entry.task)) result.task = entry.task;
  if (Number.isInteger(entry.seat) && entry.seat >= 1 && entry.seat <= 12) result.seat = entry.seat;
  if (Number.isInteger(entry.round) && entry.round >= 1) result.round = entry.round;
  if (Number.isFinite(entry.durationMs) && entry.durationMs >= 0)
    result.durationMs = Math.round(entry.durationMs);
  if (Number.isInteger(entry.httpStatus) && entry.httpStatus >= 100 && entry.httpStatus <= 599)
    result.httpStatus = entry.httpStatus;
  if (typeof entry.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(entry.code))
    result.code = entry.code;
  if (typeof entry.endpointHost === 'string' && entry.endpointHost.length <= 253) {
    try {
      const host = new URL('https://' + entry.endpointHost).hostname;
      if (host === entry.endpointHost.toLowerCase() && scrubText(host) === host)
        result.endpointHost = host;
    } catch {
      // Only a hostname is retained. URLs, credentials and paths are discarded.
    }
  }
  if (typeof entry.model === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(entry.model))
    result.model = scrubText(entry.model);
  if (['medium', 'high', 'xhigh'].includes(entry.reasoningEffort))
    result.reasoningEffort = entry.reasoningEffort;
  if (networkErrorCodes.has(entry.networkErrorCode))
    result.networkErrorCode = entry.networkErrorCode;
  if (configFailureReasons.has(entry.configFailureReason))
    result.configFailureReason = entry.configFailureReason;
  if (Number.isFinite(entry.credentialReadDurationMs) && entry.credentialReadDurationMs >= 0)
    result.credentialReadDurationMs = Math.round(entry.credentialReadDurationMs);
  if (
    [
      'preparation',
      'reading_credentials',
      'awaiting_upstream_headers',
      'reading_upstream_body',
      'validating_response',
      'validating_speech',
    ].includes(entry.failurePhase)
  )
    result.failurePhase = entry.failurePhase;
  if (
    ['MISSING_JSON', 'INCOMPLETE_JSON', 'MULTIPLE_JSON_VALUES', 'INVALID_JSON'].includes(
      entry.jsonIssue,
    )
  )
    result.jsonIssue = entry.jsonIssue;
  for (const field of ['requestedFormat', 'reportedFormat']) {
    if (['json_schema', 'json_object', 'text'].includes(entry[field])) result[field] = entry[field];
  }
  for (const field of [
    'generationDurationMs',
    'validationDurationMs',
    'responseChars',
    'assistantMessageCount',
    'commentaryMessageCount',
    'finalMessageCount',
  ]) {
    if (Number.isInteger(entry[field]) && entry[field] >= 0 && entry[field] <= 2 * 1024 * 1024)
      result[field] = entry[field];
  }
  if (
    result.event === 'validation_failed' &&
    ['INVALID_ACTION', 'INVALID_AGENT_RESPONSE', 'SPEECH_TOO_LONG'].includes(result.code)
  ) {
    const validation = safeValidation(entry.validation);
    if (validation) result.validation = validation;
  }
  if (
    result.event === 'action_validated' &&
    result.code === 'ACTION_VALIDATED' &&
    entry.validatedAction &&
    typeof entry.validatedAction === 'object'
  ) {
    const action = {};
    if (
      entry.validatedAction.target === null ||
      (Number.isInteger(entry.validatedAction.target) &&
        entry.validatedAction.target >= 1 &&
        entry.validatedAction.target <= 12)
    )
      action.target = entry.validatedAction.target;
    if (typeof entry.validatedAction.save === 'boolean') action.save = entry.validatedAction.save;
    if (
      entry.validatedAction.poison === null ||
      (Number.isInteger(entry.validatedAction.poison) &&
        entry.validatedAction.poison >= 1 &&
        entry.validatedAction.poison <= 12)
    )
      action.poison = entry.validatedAction.poison;
    if (Object.keys(action).length) result.validatedAction = action;
  }
  if (['speech', 'vote', 'night', 'hunter'].includes(result.task)) {
    const speechAudit = safeSpeechAudit(entry.speechAudit);
    if (speechAudit) result.speechAudit = speechAudit;
    const reviewContext = diagnosticMessages(entry.reviewContext);
    if (reviewContext) result.reviewContext = reviewContext;
    if (typeof entry.reviewResponse === 'string')
      result.reviewResponse = scrubText(entry.reviewResponse).slice(0, 2 * 1024 * 1024);
    const messages = diagnosticMessages(entry.requestContext);
    if (messages) result.requestContext = messages;
    if (typeof entry.assistantResponse === 'string')
      result.assistantResponse = scrubText(entry.assistantResponse).slice(0, 2 * 1024 * 1024);
  }
  if (
    ['preparation', 'awaiting_upstream_headers', 'reading_upstream_body', 'unknown'].includes(
      entry.timeoutPhase,
    )
  )
    result.timeoutPhase = entry.timeoutPhase;
  if (Number.isFinite(entry.timeoutLimitMs) && entry.timeoutLimitMs >= 0)
    result.timeoutLimitMs = Math.round(entry.timeoutLimitMs);
  if (typeof entry.errorMessage === 'string')
    result.errorMessage = scrubText(entry.errorMessage).slice(0, 2000);
  return result;
}
function cleanGameLogs(directory, now = Date.now()) {
  const cutoff = now - 72 * 60 * 60 * 1000;
  let names = [];
  try {
    names = fs.readdirSync(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const name of names) {
    if (!/^[a-zA-Z0-9_-]{1,80}\.jsonl$/.test(name)) continue;
    const file = path.join(directory, name);
    let stat, text;
    try {
      stat = fs.statSync(file);
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    const lines = text.split(/\r?\n/).filter(Boolean);
    const retained = lines.filter((line) => {
      try {
        const time = Date.parse(JSON.parse(line).time);
        return Number.isFinite(time) ? time >= cutoff : stat.mtimeMs >= cutoff;
      } catch {
        return stat.mtimeMs >= cutoff;
      }
    });
    if (!retained.length) {
      if (stat.mtimeMs < cutoff) fs.rmSync(file, { force: true });
      else if (text) fs.writeFileSync(file, '', 'utf8');
      continue;
    }
    const next = retained.join('\n') + '\n';
    if (next !== text) fs.writeFileSync(file, next, 'utf8');
  }
}

const logQueues = new Map();
async function retainLog(file, now) {
  let stat, text;
  try {
    stat = await fs.promises.stat(file);
    text = await fs.promises.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const cutoff = now - 72 * 60 * 60 * 1000;
  const retained = text
    .split(/\r?\n/)
    .filter(Boolean)
    .filter((line) => {
      try {
        const time = Date.parse(JSON.parse(line).time);
        return Number.isFinite(time) ? time >= cutoff : stat.mtimeMs >= cutoff;
      } catch {
        return stat.mtimeMs >= cutoff;
      }
    });
  const next = retained.length ? retained.join('\n') + '\n' : '';
  if (!next && stat.mtimeMs < cutoff) await fs.promises.rm(file, { force: true });
  else if (next !== text) await fs.promises.writeFile(file, next, 'utf8');
}
async function cleanAgentLogs(file, gameDirectory, now) {
  await retainLog(file, now);
  let names;
  try {
    names = await fs.promises.readdir(gameDirectory);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const candidates = names.filter((name) => /^[a-zA-Z0-9_-]{1,80}\.jsonl$/.test(name));
  for (let i = 0; i < candidates.length; i += 50) {
    for (const name of candidates.slice(i, i + 50))
      await retainLog(path.join(gameDirectory, name), now);
    await new Promise((resolve) => setImmediate(resolve));
  }
}
function createAgentLogger({
  file = path.join(__dirname, 'logs', 'agent-requests.jsonl'),
  gameDirectory = path.join(path.dirname(file), 'agent-games'),
} = {}) {
  let warned = false,
    nextCleanupAt = 0,
    tail = Promise.resolve();
  const directory = path.dirname(file),
    queueKey = path.resolve(directory);
  const enqueue = (entry, completion = false) => {
    const safe = safeEntry(entry),
      line = JSON.stringify(safe) + '\n';
    const operation = (logQueues.get(queueKey) || Promise.resolve()).then(async () => {
      await fs.promises.mkdir(directory, { recursive: true });
      const now = Date.now();
      if (now >= nextCleanupAt) {
        await cleanAgentLogs(file, gameDirectory, now);
        nextCleanupAt = now + 60 * 60 * 1000;
      }
      const gameFile = safe.gameId ? path.join(gameDirectory, safe.gameId + '.jsonl') : null;
      if (completion) {
        if (!gameFile) throw Error('缺少对局编号');
        await fs.promises.mkdir(gameDirectory, { recursive: true });
        const containsCompletion = async (targetFile) => {
          let previous = '';
          try {
            previous = await fs.promises.readFile(targetFile, 'utf8');
          } catch (error) {
            if (error.code !== 'ENOENT') throw error;
          }
          return previous.split('\n').some((text) => {
            try {
              const entry = JSON.parse(text);
              return entry.event === 'game_completed' && entry.gameId === safe.gameId;
            } catch {
              return false;
            }
          });
        };
        const [gameSaved, aggregateSaved] = await Promise.all([
          containsCompletion(gameFile),
          containsCompletion(file),
        ]);
        if (!gameSaved) await fs.promises.appendFile(gameFile, line, 'utf8');
        if (!aggregateSaved) await fs.promises.appendFile(file, line, 'utf8');
        return;
      }
      await fs.promises.appendFile(file, line, 'utf8');
      if (gameFile) {
        await fs.promises.mkdir(gameDirectory, { recursive: true });
        await fs.promises.appendFile(gameFile, line, 'utf8');
      }
    });
    const settled = operation.catch(() => {
      if (!warned) {
        warned = true;
        console.error('Agent 请求诊断日志写入失败，请检查 logs 文件夹的写入权限。');
      }
    });
    logQueues.set(queueKey, settled);
    tail = settled;
    void settled.then(() => {
      if (logQueues.get(queueKey) === settled) logQueues.delete(queueKey);
    });
    return operation;
  };
  const log = (entry) => {
    void enqueue(entry).catch(() => {});
  };
  log.complete = async (entry) => enqueue({ ...entry, event: 'game_completed' }, true);
  log.flush = () => logQueues.get(queueKey) || tail;
  return log;
}
module.exports = { createAgentLogger, safeEntry, safeGameSnapshot, cleanGameLogs };
