// Mechanical architecture boundary and ratchet checks: `node scripts/check-boundaries.mjs`.
// Enforces zero cross-page imports, zero raw AudioContext constructors, zero `src/pages/` imports
// from `src/ui/`, `src/components/` and `src/theme/`, `@dnd-kit/*` only in `src/components/Sortable/`
// (`GOVERNANCE-4`), and ratchets for raw Web Audio node construction outside `src/lib/audio/`
// (`GOVERNANCE-3`), legacy rAF loops, raw localStorage access, and oversized files (`FOUNDATION-8`).
// Every allowlist or ceiling entry must cite a DECISIONS.md id (e.g. `FOUNDATION-2`).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SHELL_ROOT = path.resolve(THIS_DIR, '..');
const SRC_ROOT = path.join(SHELL_ROOT, 'src');

const AUDIO_HOST_FILE = 'src/lib/audio/contextHost.ts';
const SAFE_PARAM_FILE = 'src/lib/audio/safeParam.ts';
const FRAME_LOOP_FILE = 'src/lib/core/frameLoop.ts';
const STORAGE_HOST_FILE = 'src/lib/core/storage.ts';
const DEFAULT_MAX_FILE_BYTES = 40 * 1024;
const PAGES_PREFIX = 'src/pages/';
const LOW_LAYER_PREFIXES = ['src/ui/', 'src/components/', 'src/theme/'];
const DND_KIT_HOME = 'src/components/Sortable/';
const AUDIO_LIB_PREFIX = 'src/lib/audio/';
// Raw Web Audio node construction (D2, GOVERNANCE-3): `ctx.createGain()` style factories and `new XNode(`.
const RAW_WEB_AUDIO_CREATE_RE =
  /\.create(?:Oscillator|Gain|BiquadFilter|IIRFilter|Convolver|DynamicsCompressor|BufferSource|ConstantSource|StereoPanner|Panner|Delay|WaveShaper|PeriodicWave|Analyser|ChannelMerger|ChannelSplitter|MediaElementSource)\s*\(/g;
const RAW_WEB_AUDIO_NODE_RE = /\bnew\s+[A-Za-z]*Node\s*\(/g;

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
// Value uses of an audio context constructor: `new AudioContext(`, `new self.OfflineAudioContext(`,
// any property access (`w.AudioContext ?? w.webkitAudioContext`, which covers `new Ctor()` aliasing and
// `new (window.AudioContext || ...)()`), and `globalThis['AudioContext']`. Type positions (`: AudioContext`,
// `AudioContextLike`, `instanceof`) do not match.
const RAW_AUDIO_CTX_RE =
  /\bnew\s+(?:[\w$]+\.)*(?:webkit)?(?:Offline)?AudioContext\b\s*\(|\.\s*(?:webkit)?(?:Offline)?AudioContext\b|\[\s*['"](?:webkit)?(?:Offline)?AudioContext['"]\s*\]/g;
const RAW_KEYDOWN_RE = /\baddEventListener\s*\(\s*['"]keydown['"]/g;
const RAW_TONE_CTX_RE = /\bnew\s+(?:[A-Za-z_$][\w$]*\.)?Context\s*\(|\.\s*setContext\s*\(/;
const TRANSPORT_FULL_SUB_RE = /\buseSyncExternalStore\s*\(\s*transportStore\.subscribe\b/;
/** A call (not a definition) that subscribes a component to the WHOLE desk, settings, scene editor or project (W-131). */
const WHOLE_READ_RE =
  /(?<!function\s+)\b(useDesk|useOptionalDesk|useCompositionSettings|useSceneEditor|useDataBlockProject)\s*\(\s*\)/g;
const WHOLE_READ_SCOPE = 'src/pages/composition-workbench/';
const RAW_RAMP_TO_RE = /\.rampTo\s*\(/;
const RAW_FREQ_RAMP_TO_RE = /\.frequency\.rampTo\s*\(/;
const RAW_RAF_RE = /\brequestAnimationFrame\s*\(/g;
const RAW_LOCAL_STORAGE_RE = /\blocalStorage\b/g;
const TYPO_WEIGHT_RE = /\bfw\s*=|\bfontWeight\s*[:=]|<b>|<strong>/;
const TYPO_HEADING_SIZE_RE = /\bsize\s*=\s*(?:["']h[1-6]["']|\{\s*["']h[1-6]["']\s*\})/;
const TYPO_TEXT_SIZE_RE =
  /<(?:Text|Title)\b[^>]*\bsize\s*=\s*(?:["'](xs|lg|xl)["']|\{\s*["'](xs|lg|xl)["']\s*\})/;
const TYPO_INLINE_FS_RE = /\bfontSize\s*:/;
const DECISION_ID_RE = /\b[A-Z][A-Z0-9]*-\d+\b/;
const TEST_FILE_RE = /\.(test|stories)\.(ts|tsx)$/;

/**
 * Removes `//` and block comments while leaving string and template literals intact, so a `//`
 * inside a URL string or a `/*` inside an import glob does not hide real code. Newlines inside
 * block comments are kept so reported line numbers stay right.
 */
export function stripComments(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < n && source[i] !== '\n') {
        i += 1;
      }
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') {
          out += '\n';
        }
        i += 1;
      }
      i += 2;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < n) {
          out += source[i] + source[i + 1];
          i += 2;
          continue;
        }
        if (quote !== '`' && source[i] === '\n') {
          break;
        }
        out += source[i];
        i += 1;
      }
      if (i < n && source[i] === quote) {
        out += quote;
        i += 1;
      }
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/** Hard zero legacy Tone context sites: all Tone contexts bind via `bindToneToSharedContext` (`W-103`). */
const LEGACY_TONE_CTX_ALLOWLIST = {};

/**
 * Workbench files allowed a whole-desk/settings/editor/project read (W-131). Only a view that truly SHOWS every field
 * belongs here; everything else selects the fields it draws (`useDeskSelector`, `useCompositionSettingsSelector`, ...).
 */
const WHOLE_READ_ALLOWLIST = {
  'src/pages/composition-workbench/components/CompositionSettingsPanel.tsx': {
    reason: 'W-131: the settings panel shows and edits every composition setting',
  },
  'src/pages/composition-workbench/components/DataBlockMenu.tsx': {
    reason:
      'W-131: MenuPanel mounts only while the menu is open and lists every data-block with its users',
  },
  'src/pages/composition-workbench/deskTestUtils.tsx': {
    reason: 'W-131: test helper that exposes the whole desk to tests, never rendered by the app',
  },
};

/** Frozen allowlist of legacy non-hot-path rAF call sites. New loops must use `subscribeFrame`. */
const LEGACY_RAF_ALLOWLIST = {
  'src/pages/composition-workbench/components/CompositionCanvas.tsx': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/composition-workbench/components/RhythmDiff.tsx': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/harmonic-field-lab/components/Lattice3D.tsx': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/harmonic-field-lab/components/RoughnessView.tsx': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/harmonic-field-lab/components/useLocalMonzo.ts': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/radial-growth-tree/GrowthTreeRenderer.ts': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/radial-growth-tree/SolidView.ts': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/scale-explorer/usePlayback.ts': {
    max: 1,
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
};

/** Frozen allowlist of legacy localStorage sites. New persistence must use `createPersistedStore`. */
const LEGACY_LOCALSTORAGE_ALLOWLIST = {
  'src/lib/usernameSeeds.ts': {
    max: 1,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/affine-focus/state.ts': {
    max: 6,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/CompositionWorkbench.page.tsx': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/compositionSettings.tsx': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/history.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/labHandoff.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/layout/workspaceFixtures.ts': {
    max: 1,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/projects.ts': {
    max: 9,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/runtime/stateStore.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/scene/sceneSession.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/tuningRows.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/harmonic-field-lab/state/persist.ts': {
    max: 3,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/harmonic-field-lab/testUtils.tsx': {
    max: 1,
    reason: 'FOUNDATION-1: test helper',
  },
  'src/pages/interval-placement/settings.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/PointConstruction.page.tsx': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/RadialGrowthTree.page.tsx': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/raga-explorer/settings.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/scale-explorer/settings.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/scale-explorer/useSoundfont.ts': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/SegmentTangentConstruction.page.tsx': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/UsernameSeeds.page.tsx': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/theme/ThemeProvider.tsx': {
    max: 2,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/theme/tokens.ts': {
    max: 1,
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
};

/** Frozen allowlist of legacy raw `addEventListener('keydown'` sites. New shortcuts must use `commandRouter` (`FOUNDATION-3`). */
const LEGACY_KEYDOWN_ALLOWLIST = {
  'src/components/PianoRoll/VelocityLane.tsx': {
    max: 3,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/components/PianoRoll/toolCursors.ts': {
    max: 1,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/components/Stage/dock/DockStage.tsx': {
    max: 1,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/pages/composition-workbench/chordInput/ChordSessionProvider.tsx': {
    max: 2,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/pages/composition-workbench/components/VuGainPill.tsx': {
    max: 1,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/pages/composition-workbench/components/mixerDrag.ts': {
    max: 3,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/pages/harmonic-field-lab/audio/useLabAudio.ts': {
    max: 1,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/pages/harmonic-field-lab/components/MonzoPanel.tsx': {
    max: 1,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/pages/harmonic-field-lab/components/Send.tsx': {
    max: 1,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
  'src/ui/Kit.tsx': {
    max: 1,
    reason: 'AUDITFIXES-1: legacy keydown ratchet (use commandRouter, FOUNDATION-3)',
  },
};

/** Frozen allowlist of raw AudioContext constructor uses outside the host (counts of matches). */
const LEGACY_AUDIO_CTX_ALLOWLIST = {
  'src/pages/harmonic-field-lab/audio/engine.ts': {
    max: 4,
    reason: 'AUDITFIXES-2: engine closes its own context on dispose, so it cannot share the host context',
  },
};

/** Frozen allowlist of raw Web Audio node construction outside src/lib/audio/ (counts of matches). */
const LEGACY_RAW_WEB_AUDIO_ALLOWLIST = {
  'src/pages/harmonic-field-lab/audio/engine.ts': {
    max: 9,
    reason:
      'GOVERNANCE-3: frozen raw Web Audio ratchet (also AUDITFIXES-2: engine owns its context)',
  },
  'src/pages/interval-placement/sonify.ts': {
    max: 8,
    reason: 'GOVERNANCE-3: frozen raw Web Audio ratchet',
  },
  'src/pages/raga-explorer/audio.ts': {
    max: 7,
    reason: 'GOVERNANCE-3: frozen raw Web Audio ratchet',
  },
  'src/pages/affine-focus/audio.ts': {
    max: 3,
    reason: 'GOVERNANCE-3: frozen raw Web Audio ratchet',
  },
  'src/pages/segment-tangent-construction/audio.ts': {
    max: 2,
    reason: 'GOVERNANCE-3: frozen raw Web Audio ratchet',
  },
  'src/pages/composition-workbench/audio/offlineBounce.ts': {
    max: 1,
    reason: 'GOVERNANCE-3: frozen raw Web Audio ratchet',
  },
  'src/pages/harmonic-field-lab/audio/fakeContext.ts': {
    max: 1,
    reason: 'GOVERNANCE-3: frozen raw Web Audio ratchet (test double, its own FakeNode)',
  },
};

/** Frozen byte ceilings for existing large files; new non-test files cap at 40 KiB. */
const LEGACY_FILE_SIZE_CEILINGS = {
  'src/pages/harmonic-field-lab/texts.ts': {
    maxBytes: 188139,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/components/PianoRoll/PianoRoll.tsx': {
    maxBytes: 75596,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/noteTransforms.ts': {
    maxBytes: 63048,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/components/ArrangerPanel.tsx': {
    maxBytes: 62718,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/components/RelativeMenu.tsx': {
    maxBytes: 57525,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/components/NotesEditor.tsx': {
    maxBytes: 57959,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/notesEdits.ts': {
    maxBytes: 51611,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/ThemeEditor.page.tsx': {
    maxBytes: 48392,
    reason: 'FOUNDATION-7: legacy file-size ratchet; CIGREEN-1: +14 B of required curly braces',
  },
  'src/components/Stage/dock/DockStage.tsx': {
    maxBytes: 47375,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/state/intervalColor.ts': {
    maxBytes: 46820,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/scene/sceneOps.ts': {
    maxBytes: 46817,
    reason: 'FOUNDATION-7: legacy file-size ratchet; W-134 return tracks (net smaller than before)',
  },
  'src/pages/composition-workbench/audio/ToneAudioEngine.ts': {
    maxBytes: 20347,
    reason: 'W-113: post-decomposition ceiling for ToneAudioEngine',
  },
  'src/components/PianoRoll/VelocityLane.tsx': {
    maxBytes: 45892,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/components/MixerPanel.tsx': {
    maxBytes: 41939,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/audio/useLabAudio.ts': {
    maxBytes: 43028,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/components/ChordLibrary.tsx': {
    maxBytes: 42694,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
};

/**
 * Frozen allowlist of legacy non-workbench files with ad-hoc TSX typography (`fw=`, `fontWeight`,
 * `<b>`/`<strong>`, `size="h1..h6"`, `<Text|Title size="xs|lg|xl">`, inline `fontSize`).
 * Composition Workbench, `src/ui/`, `src/components/`, and all new files are at hard zero (`W-114`).
 */
const LEGACY_TYPOGRAPHY_ALLOWLIST = {
  'src/pages/Home.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/IntervalPlacement.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/NotFound.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/PointConstruction.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/RadialGrowthTree.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/RagaExplorer.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/ScaleExplorer.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/SegmentTangentConstruction.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/ThemeEditor.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/UiShowcase.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/UsernameSeeds.page.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/affine-focus/components/ClosureOrbitView.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/affine-focus/components/FamilyTrajectoryView.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/affine-focus/components/FocusStage.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/affine-focus/components/InspectorRail.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/affine-focus/components/TrajectoryTraceStrip.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/affine-focus/components/UniverseGraphView.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/DeveloperMenu.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/DissonanceView.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/FillCards.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/GlossaryDrawer.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/HeBlurSlider.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/KeysPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/LibraryRing.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/RetunerPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/ReverbControls.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/RingStats.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/RoughnessView.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/Send.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/TopBar.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/harmonic-field-lab/components/ui.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/FretboardView.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/HoverInfoPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/IntervalClassGrid.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/IntervalCountsPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/KeyboardView.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/PlacementForm.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/ResultsList.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/interval-placement/components/ScoringInfoModal.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/LadderDiagram.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/LinkedRagas.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/MurchanaMatches.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/RagaDetail.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/RagaList.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/RingDiagram.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/ScaleTransformRings.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/TanpuraSequenceEditor.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/raga-explorer/components/TheoryPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/CompareTab.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/EditVectorTab.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/InfoDrawer.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/InputPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/ModesPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/NeighboursPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/PlaybackPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/SpacesTab.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/scale-explorer/components/SummaryPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/segment-tangent-construction/PeriodicityBlockPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
  'src/pages/segment-tangent-construction/RatioAnalysisPanel.tsx': { reason: 'W-114: legacy typography ratchet' },
};

function toShellPosix(filePath) {
  return path.relative(SHELL_ROOT, filePath).split(path.sep).join('/');
}

function walkSourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push({ full, rel: toShellPosix(full), size: st.size });
    }
  }
  return out;
}

/** Returns the top-level page folder under `src/pages/` if `filePath` imports into one, or null. */
function targetPageDir(relPath) {
  if (!relPath.startsWith(PAGES_PREFIX)) {
    return null;
  }
  const parts = relPath.slice(PAGES_PREFIX.length).split('/');
  return parts.length > 1 ? parts[0] : null;
}

/** Converts `FooBar.page.tsx` to `foo-bar`, or `pages/<pageDir>/...` to `<pageDir>`. */
function ownerPageDir(relPath) {
  if (!relPath.startsWith(PAGES_PREFIX)) {
    return null;
  }
  const parts = relPath.slice(PAGES_PREFIX.length).split('/');
  if (parts.length > 1) {
    return parts[0];
  }
  const base = parts[0];
  if (base.endsWith('.page.tsx')) {
    const stem = base.slice(0, -'.page.tsx'.length);
    return stem.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  }
  return null;
}

/**
 * Import rules on one file (shell-relative POSIX `rel`): cross-page imports (relative and `@/`),
 * `src/ui|components|theme` never import `src/pages/` (GOVERNANCE-4), `@dnd-kit/*` only in
 * `src/components/Sortable/` (GOVERNANCE-4). Hard zero, no allowlist.
 */
export function analyzeImports(rel, text) {
  const violations = [];
  const inPages = rel.startsWith(PAGES_PREFIX);
  const owner = inPages ? ownerPageDir(rel) : null;
  const inLowLayer = LOW_LAYER_PREFIXES.some((p) => rel.startsWith(p));
  for (const match of text.matchAll(IMPORT_RE)) {
    const spec = match[1] ?? match[2];
    if (!spec) {
      continue;
    }
    if (spec.startsWith('@dnd-kit/') && !rel.startsWith(DND_KIT_HOME)) {
      violations.push(
        `[dnd-kit-import] ${rel} -> ${spec} (@dnd-kit/* is allowed only inside ${DND_KIT_HOME}; GOVERNANCE-4)`
      );
    }
    let resolved = null;
    if (spec.startsWith('.')) {
      resolved = path.posix.join(path.posix.dirname(rel), spec);
    } else if (spec.startsWith('@/')) {
      resolved = `src/${spec.slice(2)}`;
    }
    if (resolved === null) {
      continue;
    }
    if (inLowLayer && (resolved === 'src/pages' || resolved.startsWith(PAGES_PREFIX))) {
      violations.push(
        `[layer-import] ${rel} -> ${spec} (src/ui, src/components and src/theme must not import src/pages; GOVERNANCE-4)`
      );
    }
    const target = targetPageDir(resolved);
    if (inPages && target && owner && target !== owner) {
      violations.push(
        `[cross-page-import] ${rel} -> ${spec} (target page: ${target}; promote shared code to src/lib/ or src/components/)`
      );
    }
  }
  return violations;
}

const DECISIONS_FILE = path.join(SHELL_ROOT, 'DECISIONS.md');

/** Ids (first cell) of every DECISIONS.md table row, e.g. `FOUNDATION-8`, `W-113`. */
export function collectDecisionIds(decisionsText) {
  const ids = new Set();
  for (const m of decisionsText.matchAll(/^\|\s*([A-Z][A-Z0-9]*-\d+)\s*\|/gm)) {
    ids.add(m[1]);
  }
  return ids;
}

/** Every allowlist or ceiling `reason` must cite a DECISIONS.md id that exists. */
export function checkAllowlistMetadata(tableName, table, knownIds) {
  const out = [];
  for (const [file, entry] of Object.entries(table)) {
    const reason = entry && typeof entry.reason === 'string' ? entry.reason.trim() : '';
    const id = reason.match(DECISION_ID_RE)?.[0];
    if (!id) {
      out.push(
        `[decisions-policy] ${tableName}["${file}"] -> missing DECISIONS.md id in reason (add e.g. 'FOUNDATION-8: why')`
      );
    } else if (!knownIds.has(id)) {
      out.push(
        `[decisions-policy] ${tableName}["${file}"] -> unknown DECISIONS.md id ${id} in reason (add a row to DECISIONS.md first)`
      );
    }
  }
  return out;
}

/** Number of places where comment-stripped code builds an audio context outside the host (constructor, property, index form). */
export function countRawAudioContext(code) {
  // `typeof w.AudioContext` is a feature test or a type query, not a construction path.
  const withoutTypeof = code.replace(/\btypeof\s+[\w$.]+/g, 'typeof_');
  return [...withoutTypeof.matchAll(RAW_AUDIO_CTX_RE)].length;
}

/** Per-file max-count ratchet: absent file = max 0; over max fails; under max or no match warns. */
export function checkCountRatchet({ tag, rel, count, table, hint }) {
  const violations = [];
  const warnings = [];
  const entry = Object.hasOwn(table, rel) ? table[rel] : null;
  const max = entry ? entry.max : 0;
  if (count > max) {
    violations.push(`[${tag}] ${rel} -> ${count} match(es) exceed the allowed ${max}; ${hint}`);
  } else if (entry && count === 0) {
    warnings.push(`WARNING [${tag}] ${rel} -> no matches left, remove its allowlist entry`);
  } else if (entry && count < max) {
    warnings.push(`WARNING [${tag}] ${rel} -> ${count} match(es), lower max from ${max} to ${count}`);
  }
  return { violations, warnings };
}

/** Byte ceiling check; a listed ceiling more than 1024 B above the size warns with the new value. */
export function checkSizeCeiling({ rel, size, table, defaultMax = DEFAULT_MAX_FILE_BYTES }) {
  const violations = [];
  const warnings = [];
  const entry = Object.hasOwn(table, rel) ? table[rel] : null;
  const maxBytes = entry ? entry.maxBytes : defaultMax;
  if (size > maxBytes) {
    violations.push(
      `[file-size] ${rel} -> ${size} B exceeds ceiling ${maxBytes} B (split pure logic or subcomponents; FOUNDATION-8)`
    );
  } else if (entry && maxBytes - size > 1024) {
    warnings.push(
      `WARNING [file-size] ${rel} -> ceiling ${maxBytes} B is more than 1024 B above its size, lower maxBytes to ${size}`
    );
  }
  return { violations, warnings };
}

export const DEFAULT_CONFIG = {
  wholeRead: WHOLE_READ_ALLOWLIST,
  toneCtx: LEGACY_TONE_CTX_ALLOWLIST,
  audioCtx: LEGACY_AUDIO_CTX_ALLOWLIST,
  rawWebAudio: LEGACY_RAW_WEB_AUDIO_ALLOWLIST,
  raf: LEGACY_RAF_ALLOWLIST,
  localStorage: LEGACY_LOCALSTORAGE_ALLOWLIST,
  keydown: LEGACY_KEYDOWN_ALLOWLIST,
  sizes: LEGACY_FILE_SIZE_CEILINGS,
  typography: LEGACY_TYPOGRAPHY_ALLOWLIST,
};

/** All per-file checks except imports. Returns { violations, warnings }. */
export function analyzeSource(rel, text, size, config = DEFAULT_CONFIG) {
  const violations = [];
  const warnings = [];
  const add = (r) => {
    violations.push(...r.violations);
    warnings.push(...r.warnings);
  };
  if (TEST_FILE_RE.test(rel)) {
    return { violations, warnings };
  }
  const codeOnly = stripComments(text);

  if (rel !== AUDIO_HOST_FILE) {
    add(
      checkCountRatchet({
        tag: 'raw-audio-context',
        rel,
        count: countRawAudioContext(codeOnly),
        table: config.audioCtx,
        hint: 'use sharedAudioContextHost from src/lib/audio/contextHost.ts (FOUNDATION-4)',
      })
    );
  }
  if (!rel.startsWith(AUDIO_LIB_PREFIX)) {
    add(
      checkCountRatchet({
        tag: 'raw-web-audio',
        rel,
        count:
          [...codeOnly.matchAll(RAW_WEB_AUDIO_CREATE_RE)].length +
          [...codeOnly.matchAll(RAW_WEB_AUDIO_NODE_RE)].length,
        table: config.rawWebAudio,
        hint: 'build nodes inside src/lib/audio/ and call them from the page (GOVERNANCE-3)',
      })
    );
  }
  if (
    rel !== AUDIO_HOST_FILE &&
    !Object.hasOwn(config.toneCtx, rel) &&
    RAW_TONE_CTX_RE.test(codeOnly)
  ) {
    violations.push(
      `[raw-tone-context] ${rel} -> unify Tone context creation through src/lib/audio/contextHost.ts (W-102)`
    );
  }
  if (
    rel.startsWith(WHOLE_READ_SCOPE) &&
    !TEST_FILE_RE.test(rel) &&
    !Object.hasOwn(config.wholeRead ?? {}, rel)
  ) {
    const hooks = [...new Set([...codeOnly.matchAll(WHOLE_READ_RE)].map((m) => m[1]))];
    if (hooks.length > 0) {
      violations.push(
        `[whole-read] ${rel} -> ${hooks.join(', ')}() subscribes to everything; select only the fields this view draws (useDeskSelector, useDeskBlock, useCompositionSettingsSelector, ...), or read at call time with store.get() (W-131)`
      );
    }
  }
  if (TRANSPORT_FULL_SUB_RE.test(codeOnly)) {
    violations.push(
      `[transport-full-snapshot] ${rel} -> use transportStore.subscribeCoarse or subscribePlayhead instead of full-snapshot React subscription (W-102)`
    );
  }
  if (rel.startsWith('src/lib/audio/') && rel !== SAFE_PARAM_FILE && RAW_RAMP_TO_RE.test(codeOnly)) {
    violations.push(
      `[raw-ramp-to] ${rel} -> route parameter transitions through safeRampParam in src/lib/audio/safeParam.ts (W-102)`
    );
  }
  if (rel !== SAFE_PARAM_FILE && RAW_FREQ_RAMP_TO_RE.test(codeOnly)) {
    violations.push(
      `[raw-frequency-ramp-to] ${rel} -> use safeRampParam for frequency transitions (W-103)`
    );
  }
  if (rel !== FRAME_LOOP_FILE) {
    add(
      checkCountRatchet({
        tag: 'raw-raf',
        rel,
        count: [...codeOnly.matchAll(RAW_RAF_RE)].length,
        table: config.raf,
        hint: 'use subscribeFrame from src/lib/core/frameLoop.ts (FOUNDATION-2)',
      })
    );
  }
  if (rel !== STORAGE_HOST_FILE) {
    add(
      checkCountRatchet({
        tag: 'raw-local-storage',
        rel,
        count: [...codeOnly.matchAll(RAW_LOCAL_STORAGE_RE)].length,
        table: config.localStorage,
        hint: 'use createPersistedStore or StorageHost from src/lib/core/ (FOUNDATION-1)',
      })
    );
  }
  add(
    checkCountRatchet({
      tag: 'raw-keydown',
      rel,
      count: [...codeOnly.matchAll(RAW_KEYDOWN_RE)].length,
      table: config.keydown,
      hint: 'route shortcuts through commandRouter and clean up with listen/Terminator (FOUNDATION-3)',
    })
  );
  if (!rel.startsWith('src/theme/') && !Object.hasOwn(config.typography, rel)) {
    if (TYPO_WEIGHT_RE.test(codeOnly)) {
      violations.push(
        `[typography-weight] ${rel} -> bold/weight overrides (fw=, fontWeight, <b>, <strong>) are disallowed; all UI text is regular weight 400 (W-114)`
      );
    }
    if (TYPO_HEADING_SIZE_RE.test(codeOnly)) {
      violations.push(
        `[typography-heading-size] ${rel} -> size="h1..h6" is disallowed; use md (13px) or sm (12px) per studio type scale (W-114)`
      );
    }
    if (TYPO_TEXT_SIZE_RE.test(codeOnly)) {
      violations.push(
        `[typography-text-size] ${rel} -> <Text>/<Title> size="xs|lg|xl" is disallowed; use md (13px) primary or sm (12px) micro (W-114)`
      );
    }
    if (TYPO_INLINE_FS_RE.test(codeOnly)) {
      violations.push(
        `[typography-inline-size] ${rel} -> inline fontSize is disallowed; use CSS module tokens md/sm (W-114)`
      );
    }
  }
  add(checkSizeCeiling({ rel, size, table: config.sizes }));
  return { violations, warnings };
}

function main() {
  const knownIds = collectDecisionIds(readFileSync(DECISIONS_FILE, 'utf8'));
  const violations = [];
  const warnings = [];
  const tables = {
    WHOLE_READ_ALLOWLIST: DEFAULT_CONFIG.wholeRead,
    LEGACY_TONE_CTX_ALLOWLIST: DEFAULT_CONFIG.toneCtx,
    LEGACY_AUDIO_CTX_ALLOWLIST: DEFAULT_CONFIG.audioCtx,
    LEGACY_RAW_WEB_AUDIO_ALLOWLIST: DEFAULT_CONFIG.rawWebAudio,
    LEGACY_RAF_ALLOWLIST: DEFAULT_CONFIG.raf,
    LEGACY_LOCALSTORAGE_ALLOWLIST: DEFAULT_CONFIG.localStorage,
    LEGACY_KEYDOWN_ALLOWLIST: DEFAULT_CONFIG.keydown,
    LEGACY_FILE_SIZE_CEILINGS: DEFAULT_CONFIG.sizes,
    LEGACY_TYPOGRAPHY_ALLOWLIST: DEFAULT_CONFIG.typography,
  };
  for (const [name, table] of Object.entries(tables)) {
    violations.push(...checkAllowlistMetadata(name, table, knownIds));
  }

  const files = walkSourceFiles(SRC_ROOT);
  const seen = new Set(files.map((f) => f.rel));
  for (const { full, rel, size } of files) {
    const text = readFileSync(full, 'utf8');
    violations.push(...analyzeImports(rel, text));
    const r = analyzeSource(rel, text, size);
    violations.push(...r.violations);
    warnings.push(...r.warnings);
  }
  for (const [name, table] of Object.entries(tables)) {
    for (const file of Object.keys(table)) {
      if (!seen.has(file)) {
        warnings.push(`WARNING [stale-entry] ${name}["${file}"] -> file no longer exists, remove the entry`);
      }
    }
  }

  for (const w of warnings) {
    console.warn(`  ${w}`);
  }
  if (violations.length > 0) {
    console.error(`check:boundaries: FAILED (${violations.length} violation(s)):`);
    for (const v of violations) {
      console.error(`  ${v}`);
    }
    process.exit(1);
  }
  console.log(
    `check:boundaries: ok (${files.length} files checked, 0 violations, ${warnings.length} warning(s))`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
