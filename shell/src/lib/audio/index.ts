export {
  bindToneToSharedContext,
  createAudioContextHost,
  getAudioSinkId,
  getSharedAudioContext,
  onAudioContextStateChange,
  setAudioSinkId,
  sharedAudioContextHost,
  supportsAudioSinkId,
  withOfflineToneContext,
  type AudioContextHost,
  type OfflineToneContextLike,
} from './contextHost';
export {
  BUILT_IN,
  DEFAULT_WET_MIX,
  IMPULSE_MAX_BYTES,
  IMPULSE_MAX_SECONDS,
  IMPULSE_NAME_MAX,
  REVERB_PRESETS,
  defaultReverb,
  makeImpulse,
  mixGains,
  resampleLinear,
  sanitizeReverb,
  type BuiltInPreset,
  type ImpulseData,
  type ReverbPreset,
  type ReverbSettings,
} from './reverb';
export type { InstrumentId, SoundfontVoiceId, StaticInstrumentId } from './instrumentIds';
export {
  GAIN_DB_MAX,
  GAIN_DB_MIN,
  MAX_LINEAR_GAIN,
  PAN_MAX,
  PAN_MIN,
  createInsertFxSlot,
  dbToLinearGain,
  formatGainDb,
  linearGainToDb,
  validateGainDb,
  validateInsertFxList,
  validatePan,
  validateReturnBusList,
  validateSendList,
  validateSynthPatch,
  type AdsrEnvelope,
  type InsertFxSlot,
  type OscillatorWave,
  type SendConfig,
  type SynthPatch,
} from './audioSchema';
export {
  INSERT_FX_REGISTRY,
  INSERT_FX_TYPES,
  defaultInsertFxParams,
  getInsertFxDescriptor,
  isInsertFxTypeId,
  type InsertFxCategory,
  type InsertFxDescriptor,
  type InsertFxParamSpec,
  type InsertFxTypeId,
} from './insertFxRegistry';
export {
  createInsertFx,
  createInsertFxSync,
  setWorkletInsertFxErrorHandler,
  type CreateInsertFxDeps,
  type InsertFxInstance,
} from './insertFxFactory';
export { getWorkletFxSpec, type WorkletFxSpec } from './workletFxCatalog';
export { clampAudioNumber, safeRampParam, type SafeRampOptions } from './safeParam';
export { createWorkerTicker, warmWorkerTicker, type TickerHandle } from './workerTicker';
export {
  instrumentDefinition,
  instrumentRegistry,
  sampledInstruments,
  type InstrumentDefinition,
  type SampledInstrumentDefinition,
  type SoundfontInstrumentDefinition,
  type SynthInstrumentDefinition,
} from './instrumentRegistry';
export {
  hasSoundfontVoice,
  isSoundfontVoice,
  listLoadedSoundfonts,
  loadSoundfontData,
  loadSoundfontFile,
  loadedSoundfont,
  parseSoundfontVoice,
  soundfontFileId,
  soundfontRawBuffer,
  soundfontVoice,
  soundfontVoiceId,
  subscribeSoundfontLibrary,
  unloadSoundfont,
  type SoundfontInfo,
  type SoundfontPatch,
  type SoundfontPresetInfo,
} from './soundfontLibrary';
export {
  SOUNDFONT_WORKLET_KEY,
  SOUNDFONT_WORKLET_PROCESSOR,
  SoundfontWorkletVoice,
  createSoundfontWorkletVoice,
  hzToSoundfontMidiBend,
  type SoundfontWorkletVoiceOptions,
} from './soundfontWorkletVoice';
export {
  getGranularBuffer,
  listGranularBuffers,
  loadGranularAudioFile,
  registerGranularBuffer,
  subscribeGranularBuffers,
  unregisterGranularBuffer,
  type GranularBufferEntry,
} from './granularBufferStore';
export {
  createWorkletSynthVoice,
  getWorkletSynthSpec,
  type CreateWorkletSynthVoiceOptions,
  type WorkletSynthKind,
  type WorkletSynthSpec,
  type WorkletSynthVoiceHandle,
} from './workletSynthVoice';
export {
  connectWorkletToDestination,
  createWorkletNode,
  ensureWorkletModule,
  resetWorkletRegistrations,
  resolveRawAudioContext,
  supportsAudioWorklet,
  type WorkletHostDeps,
  type WorkletNodeLike,
  type WorkletPortLike,
} from './workletHost';
export {
  canRememberFiles,
  forgetSavedSoundfont,
  loadSavedSoundfont,
  pickSoundfontHandle,
  requestSoundfontPermission,
  saveSoundfontHandle,
  soundfontPermission,
  type FileHandleLike,
  type SavedSoundfont,
} from './soundfontStore';
export {
  CSOUND_PRESETS,
  DEFAULT_CSOUND_PRESET_ID,
  getCsoundPreset,
  type CsoundPreset,
} from './csoundPresets';
export {
  createCsoundVoice,
  type CreateCsoundVoiceOptions,
  type CsoundInstanceLike,
  type CsoundModuleLike,
  type CsoundVoiceHandle,
  type CsoundVoiceParams,
} from './csoundHost';
export {
  encodeWavPcm,
  encodeWavPcmReport,
  type EncodeWavOptions,
  type EncodeWavReport,
  type WavBitDepth,
} from './wavEncoder';
export {
  renderSoundfont,
  type RenderSoundfontOptions,
  type SoundfontNote,
  type SoundfontRender,
  type SynthProcessorLike,
} from './soundfontSynth';
export type {
  NoteExpressionChannels,
  PerformanceEventBase,
  PerformancePlanBase,
  PlaybackClock,
  PlaybackSession,
  SecondsPerformanceEvent,
  SecondsPerformancePlan,
  SecondsPlaybackEngine,
  SecondsPlaybackRequest,
} from './playbackTypes';
