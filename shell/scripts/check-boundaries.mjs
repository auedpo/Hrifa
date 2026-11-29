// Mechanical architecture boundary and ratchet checks: `node scripts/check-boundaries.mjs`.
// Enforces zero cross-page imports, zero raw AudioContext constructors, and ratchets for
// legacy rAF loops, raw localStorage access, and oversized files (`FOUNDATION-8`).
// Every allowlist or ceiling entry must cite a DECISIONS.md id (e.g. `FOUNDATION-2`).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SHELL_ROOT = path.resolve(THIS_DIR, '..');
const SRC_ROOT = path.join(SHELL_ROOT, 'src');
const PAGES_ROOT = path.join(SRC_ROOT, 'pages');

const AUDIO_HOST_FILE = 'src/lib/audio/contextHost.ts';
const SAFE_PARAM_FILE = 'src/lib/audio/safeParam.ts';
const FRAME_LOOP_FILE = 'src/lib/core/frameLoop.ts';
const STORAGE_HOST_FILE = 'src/lib/core/storage.ts';
const DEFAULT_MAX_FILE_BYTES = 40 * 1024;

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const RAW_AUDIO_CTX_RE = /\bnew\s+(?:globalThis\.|window\.)?(?:webkit)?AudioContext\s*\(/;
const RAW_TONE_CTX_RE = /\bnew\s+(?:[A-Za-z_$][\w$]*\.)?Context\s*\(|\.\s*setContext\s*\(/;
const TRANSPORT_FULL_SUB_RE = /\buseSyncExternalStore\s*\(\s*transportStore\.subscribe\b/;
const RAW_RAMP_TO_RE = /\.rampTo\s*\(/;
const RAW_FREQ_RAMP_TO_RE = /\.frequency\.rampTo\s*\(/;
const RAW_RAF_RE = /\brequestAnimationFrame\s*\(/;
const RAW_LOCAL_STORAGE_RE = /\blocalStorage\b/;
const TYPO_WEIGHT_RE = /\bfw\s*=|\bfontWeight\s*[:=]|<b>|<strong>/;
const TYPO_HEADING_SIZE_RE = /\bsize\s*=\s*(?:["']h[1-6]["']|\{\s*["']h[1-6]["']\s*\})/;
const TYPO_TEXT_SIZE_RE =
  /<(?:Text|Title)\b[^>]*\bsize\s*=\s*(?:["'](xs|lg|xl)["']|\{\s*["'](xs|lg|xl)["']\s*\})/;
const TYPO_INLINE_FS_RE = /\bfontSize\s*:/;
const DECISION_ID_RE = /\b[A-Z]+-\d+\b/;
const TEST_FILE_RE = /\.(test|stories)\.(ts|tsx)$/;

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

/** Hard zero legacy Tone context sites: all Tone contexts bind via `bindToneToSharedContext` (`W-103`). */
const LEGACY_TONE_CTX_ALLOWLIST = {};

/** Frozen allowlist of legacy non-hot-path rAF call sites. New loops must use `subscribeFrame`. */
const LEGACY_RAF_ALLOWLIST = {
  'src/pages/composition-workbench/components/CompositionCanvas.tsx': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/composition-workbench/components/RhythmDiff.tsx': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/harmonic-field-lab/components/Lattice3D.tsx': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/harmonic-field-lab/components/RoughnessView.tsx': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/harmonic-field-lab/components/useLocalMonzo.ts': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/radial-growth-tree/GrowthTreeRenderer.ts': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/radial-growth-tree/SolidView.ts': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
  'src/pages/scale-explorer/usePlayback.ts': {
    reason: 'FOUNDATION-2: legacy rAF ratchet',
  },
};

/** Frozen allowlist of legacy localStorage sites. New persistence must use `createPersistedStore`. */
const LEGACY_LOCALSTORAGE_ALLOWLIST = {
  'src/components/Stage/dock/DockStage.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/components/Stage/persistence.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/lib/usernameSeeds.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/affine-focus/state.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/CompositionWorkbench.page.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/compositionSettings.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/deskStore.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/history.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/labHandoff.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/layout/workspaceFixtures.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/projects.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/reloading.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/runtime/stateStore.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/scene/sceneSession.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/composition-workbench/tuningRows.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/harmonic-field-lab/audio/impulseStorage.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/harmonic-field-lab/state/persist.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/harmonic-field-lab/testUtils.tsx': {
    reason: 'FOUNDATION-1: test helper',
  },
  'src/pages/interval-placement/settings.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/PointConstruction.page.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/RadialGrowthTree.page.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/raga-explorer/settings.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/scale-explorer/settings.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/scale-explorer/useSoundfont.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/SegmentTangentConstruction.page.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/pages/UsernameSeeds.page.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/theme/ThemeProvider.tsx': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
  'src/theme/tokens.ts': {
    reason: 'FOUNDATION-1: legacy localStorage ratchet',
  },
};

/** Frozen byte ceilings for existing large files; new non-test files cap at 40 KiB. */
const LEGACY_FILE_SIZE_CEILINGS = {
  'src/pages/harmonic-field-lab/texts.ts': {
    maxBytes: 190464,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/components/PianoRoll/PianoRoll.tsx': {
    maxBytes: 75776,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/noteTransforms.ts': {
    maxBytes: 65536,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/components/ArrangerPanel.tsx': {
    maxBytes: 63488,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/components/RelativeMenu.tsx': {
    maxBytes: 59392,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/components/NotesEditor.tsx': {
    maxBytes: 58368,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/notesEdits.ts': {
    maxBytes: 53248,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/ThemeEditor.page.tsx': {
    maxBytes: 50176,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/components/Stage/dock/DockStage.tsx': {
    maxBytes: 49152,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/state/intervalColor.ts': {
    maxBytes: 49152,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/scene/sceneOps.ts': {
    maxBytes: 49152,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/audio/ToneAudioEngine.ts': {
    maxBytes: 24576,
    reason: 'W-113: post-decomposition ceiling for ToneAudioEngine',
  },
  'src/components/PianoRoll/VelocityLane.tsx': {
    maxBytes: 48128,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/composition-workbench/components/MixerPanel.tsx': {
    maxBytes: 47104,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/audio/useLabAudio.ts': {
    maxBytes: 45056,
    reason: 'FOUNDATION-7: legacy file-size ratchet',
  },
  'src/pages/harmonic-field-lab/components/ChordLibrary.tsx': {
    maxBytes: 45056,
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
function targetPageDir(filePath) {
  const rel = path.relative(PAGES_ROOT, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  const parts = rel.split(path.sep);
  return parts.length > 1 ? parts[0] : null;
}

/** Converts `FooBar.page.tsx` to `foo-bar`, or `pages/<pageDir>/...` to `<pageDir>`. */
function ownerPageDir(filePath) {
  const rel = path.relative(PAGES_ROOT, filePath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  const parts = rel.split(path.sep);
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

const violations = [];

function checkAllowlistMetadata(tableName, table) {
  for (const [file, entry] of Object.entries(table)) {
    const reason = entry && typeof entry.reason === 'string' ? entry.reason.trim() : '';
    if (!reason || !DECISION_ID_RE.test(reason)) {
      violations.push(
        `[decisions-policy] ${tableName}["${file}"] -> missing valid DECISIONS.md id in reason (add e.g. 'FOUNDATION-8: why')`
      );
    }
  }
}

checkAllowlistMetadata('LEGACY_RAF_ALLOWLIST', LEGACY_RAF_ALLOWLIST);
checkAllowlistMetadata('LEGACY_LOCALSTORAGE_ALLOWLIST', LEGACY_LOCALSTORAGE_ALLOWLIST);
checkAllowlistMetadata('LEGACY_TONE_CTX_ALLOWLIST', LEGACY_TONE_CTX_ALLOWLIST);
checkAllowlistMetadata('LEGACY_FILE_SIZE_CEILINGS', LEGACY_FILE_SIZE_CEILINGS);
checkAllowlistMetadata('LEGACY_TYPOGRAPHY_ALLOWLIST', LEGACY_TYPOGRAPHY_ALLOWLIST);

const files = walkSourceFiles(SRC_ROOT);

for (const { full, rel, size } of files) {
  const text = readFileSync(full, 'utf8');

  if (rel.startsWith('src/pages/')) {
    const owner = ownerPageDir(full);
    for (const match of text.matchAll(IMPORT_RE)) {
      const spec = match[1] ?? match[2];
      if (!spec || !spec.startsWith('.')) {
        continue;
      }
      const resolved = path.resolve(path.dirname(full), spec);
      const target = targetPageDir(resolved);
      if (target && owner && target !== owner) {
        violations.push(
          `[cross-page-import] ${rel} -> ${spec} (target page: ${target}; promote shared code to src/lib/ or src/components/)`
        );
      }
    }
  }

  if (TEST_FILE_RE.test(rel)) {
    continue;
  }

  if (rel !== AUDIO_HOST_FILE && RAW_AUDIO_CTX_RE.test(text)) {
    violations.push(
      `[raw-audio-context] ${rel} -> use sharedAudioContextHost from src/lib/audio/contextHost.ts (FOUNDATION-4)`
    );
  }

  const codeOnly = stripComments(text);

  if (
    rel !== AUDIO_HOST_FILE &&
    !Object.hasOwn(LEGACY_TONE_CTX_ALLOWLIST, rel) &&
    RAW_TONE_CTX_RE.test(codeOnly)
  ) {
    violations.push(
      `[raw-tone-context] ${rel} -> unify Tone context creation through src/lib/audio/contextHost.ts (W-102)`
    );
  }

  if (TRANSPORT_FULL_SUB_RE.test(codeOnly)) {
    violations.push(
      `[transport-full-snapshot] ${rel} -> use transportStore.subscribeCoarse or subscribePlayhead instead of full-snapshot React subscription (W-102)`
    );
  }

  if (
    rel.startsWith('src/lib/audio/') &&
    rel !== SAFE_PARAM_FILE &&
    RAW_RAMP_TO_RE.test(codeOnly)
  ) {
    violations.push(
      `[raw-ramp-to] ${rel} -> route parameter transitions through safeRampParam in src/lib/audio/safeParam.ts (W-102)`
    );
  }

  if (rel !== SAFE_PARAM_FILE && RAW_FREQ_RAMP_TO_RE.test(codeOnly)) {
    violations.push(
      `[raw-frequency-ramp-to] ${rel} -> use safeRampParam for frequency transitions (W-103)`
    );
  }

  if (rel !== FRAME_LOOP_FILE && !Object.hasOwn(LEGACY_RAF_ALLOWLIST, rel) && RAW_RAF_RE.test(text)) {
    violations.push(
      `[raw-raf] ${rel} -> use subscribeFrame from src/lib/core/frameLoop.ts (FOUNDATION-2)`
    );
  }

  if (
    rel !== STORAGE_HOST_FILE &&
    !Object.hasOwn(LEGACY_LOCALSTORAGE_ALLOWLIST, rel) &&
    RAW_LOCAL_STORAGE_RE.test(text)
  ) {
    violations.push(
      `[raw-local-storage] ${rel} -> use createPersistedStore or StorageHost from src/lib/core/ (FOUNDATION-1)`
    );
  }

  if (
    !rel.startsWith('src/theme/') &&
    !Object.hasOwn(LEGACY_TYPOGRAPHY_ALLOWLIST, rel)
  ) {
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

  const ceilingEntry = LEGACY_FILE_SIZE_CEILINGS[rel];
  const maxBytes = ceilingEntry ? ceilingEntry.maxBytes : DEFAULT_MAX_FILE_BYTES;
  if (size > maxBytes) {
    violations.push(
      `[file-size] ${rel} -> ${size} B exceeds ceiling ${maxBytes} B (split pure logic or subcomponents; FOUNDATION-8)`
    );
  }
}

if (violations.length > 0) {
  console.error(`check:boundaries: FAILED (${violations.length} violation(s)):`);
  for (const v of violations) {
    console.error(`  ${v}`);
  }
  process.exit(1);
}

console.log(`check:boundaries: ok (${files.length} files checked, 0 violations)`);
