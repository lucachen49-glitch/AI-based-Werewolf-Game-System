'use strict';

const models = {
  qwen3_tts: {
    id: 'qwen3_tts',
    label: 'Qwen3-TTS 1.7B Q8',
    backend: 'local',
    default: true,
    free: true,
    status: 'default',
  },
  moss_tts_nano: {
    id: 'moss_tts_nano',
    label: 'MOSS-TTS-Nano 100M ONNX',
    backend: 'local',
    default: false,
    free: true,
    status: 'fallback',
    useFor: ['numbers', 'dense_numbers', 'repeated_callouts', 'abnormal_sentence'],
  },
  edge_neural: {
    id: 'edge_neural',
    label: '系统自然音色兼容后端',
    backend: 'compatibility',
    default: false,
    free: true,
    status: 'compatibility',
  },
};

function getModel(id) {
  return models[id] || models.qwen3_tts;
}

function fallbackOrder(preferred = 'qwen3_tts') {
  const order = [preferred, 'moss_tts_nano', 'qwen3_tts', 'edge_neural'];
  return [...new Set(order)].filter((id) => models[id]);
}

function chooseModel({ preferred = 'qwen3_tts', isDenseNumber = false, abnormal = false } = {}) {
  if (isDenseNumber || abnormal) return { ...models.moss_tts_nano, fallbackFor: preferred };
  return getModel(preferred);
}

function modelRecord({ requested, selected, fallbackReason = '' } = {}) {
  return {
    requested: getModel(requested).id,
    selected: getModel(selected || requested).id,
    fallbackReason: String(fallbackReason || ''),
  };
}

module.exports = { models, getModel, fallbackOrder, chooseModel, modelRecord };
