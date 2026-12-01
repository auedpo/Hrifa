import { useEffect, useRef, useState } from 'react';
import { Group, Modal, Progress, Stack, Text } from '@mantine/core';
import type { WavBitDepth } from '../../../lib/audio';
import { Button, Checkbox, ScrubNumber, Select } from '../../../ui';
import { bounceSceneToWav } from '../audio/offlineBounce';
import { transportStore } from '../audio/transportStore';
import { useOptionalCompositionSettings } from '../compositionSettings';
import { useOptionalDeskNow } from '../desk';
import { readCurrentProject } from '../projects';
import { useOptionalSceneEvaluationContext } from '../scene/SceneEvaluationContext';

function downloadWavBuffer(fileName: string, buffer: ArrayBuffer): void {
  const blob = new Blob([buffer], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function sanitizeFileBase(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'hrifa-bounce';
}

export interface ExportWavModalProps {
  opened: boolean;
  onClose: () => void;
}

export function ExportWavModal({ opened, onClose }: ExportWavModalProps) {
  const sceneEval = useOptionalSceneEvaluationContext();
  const compSettings = useOptionalCompositionSettings();

  const [sampleRate, setSampleRate] = useState<'44100' | '48000'>('48000');
  const [bitDepth, setBitDepth] = useState<'16' | '24'>('24');
  const [rangeMode, setRangeMode] = useState<'full' | 'loop'>('full');
  const [tailSeconds, setTailSeconds] = useState(2.5);
  const [normalize, setNormalize] = useState(true);

  const [bouncing, setBouncing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!opened) {
      abortRef.current?.abort();
      abortRef.current = null;
      setBouncing(false);
      setProgress(0);
      setPhase('');
      setError(null);
    }
  }, [opened]);

  const activeSceneId = sceneEval?.activeSceneId ?? null;
  const evaluation = sceneEval?.evaluation ?? null;
  const deskNow = useOptionalDeskNow();
  const loopRegion = transportStore.getSnapshot().loop;
  const hasLoopRegion = Boolean(
    loopRegion.enabled && loopRegion.endQuarters > loopRegion.startQuarters
  );
  const canExport = Boolean(activeSceneId && evaluation?.plan && deskNow && !bouncing);

  const handleExport = async () => {
    if (!activeSceneId || !evaluation?.plan || !deskNow) {
      return;
    }
    setError(null);
    setBouncing(true);
    setProgress(0.05);
    setPhase('Preparing offline bounce…');

    // Stop live playback before swapping Tone context to OfflineContext
    transportStore.requestStop();

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const sr = sampleRate === '44100' ? 44100 : 48000;
      const depth: WavBitDepth = bitDepth === '16' ? 16 : 24;
      const rangeQuarters =
        rangeMode === 'loop' && hasLoopRegion
          ? { start: loopRegion.startQuarters, end: loopRegion.endQuarters }
          : undefined;
      const soloInFront = compSettings
        ? {
            enabled: compSettings.settings.soloInFront,
            dimDb: compSettings.settings.soloInFrontDimDb,
          }
        : undefined;

      const result = await bounceSceneToWav({
        plan: evaluation.plan,
        blocks: deskNow().allDataBlocks,
        sceneId: activeSceneId,
        sampleRate: sr,
        bitDepth: depth,
        tailSeconds,
        normalize,
        rangeQuarters,
        soloInFront,
        signal: ac.signal,
        onProgress: (p, label) => {
          setProgress(p);
          setPhase(label);
        },
      });

      const currentProject = readCurrentProject();
      const base = sanitizeFileBase(currentProject?.name || 'hrifa-scene');
      const suffix = rangeQuarters ? '-loop' : '';
      downloadWavBuffer(`${base}${suffix}-${sr / 1000}k-${depth}bit.wav`, result.wavBuffer);
      onClose();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setPhase('Export cancelled.');
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      abortRef.current = null;
      setBouncing(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={() => {
        if (bouncing) {
          abortRef.current?.abort();
        }
        onClose();
      }}
      title="Export WAV"
      centered
      size="sm"
    >
      <Stack gap="sm">
        {!activeSceneId || !evaluation?.plan ? (
          <Text size="sm" c="dimmed">
            Open a Scene with audible tracks to bounce an offline stereo WAV.
          </Text>
        ) : (
          <>
            <Group justify="space-between" align="center">
              <Text size="sm">Sample rate</Text>
              <Select
                aria-label="WAV sample rate"
                size="xs"
                w={150}
                disabled={bouncing}
                data={[
                  { value: '44100', label: '44.1 kHz' },
                  { value: '48000', label: '48 kHz' },
                ]}
                value={sampleRate}
                onChange={(v) => setSampleRate(v === '44100' ? '44100' : '48000')}
              />
            </Group>

            <Group justify="space-between" align="center">
              <Text size="sm">Bit depth</Text>
              <Select
                aria-label="WAV bit depth"
                size="xs"
                w={150}
                disabled={bouncing}
                data={[
                  { value: '24', label: '24-bit PCM' },
                  { value: '16', label: '16-bit PCM (TPDF)' },
                ]}
                value={bitDepth}
                onChange={(v) => setBitDepth(v === '16' ? '16' : '24')}
              />
            </Group>

            <Group justify="space-between" align="center">
              <Text size="sm">Range</Text>
              <Select
                aria-label="WAV export range"
                size="xs"
                w={150}
                disabled={bouncing}
                data={[
                  { value: 'full', label: 'Full Scene' },
                  {
                    value: 'loop',
                    label: hasLoopRegion ? 'Loop Region' : 'Loop Region (none)',
                    disabled: !hasLoopRegion,
                  },
                ]}
                value={rangeMode}
                onChange={(v) => setRangeMode(v === 'loop' && hasLoopRegion ? 'loop' : 'full')}
              />
            </Group>

            <Group justify="space-between" align="center">
              <Text size="sm">Reverb / release tail</Text>
              <div style={{ width: 150 }}>
                <ScrubNumber
                  aria-label="WAV tail seconds"
                  value={tailSeconds}
                  range={[0, 10]}
                  step={0.5}
                  defaultValue={2.5}
                  format={(v) => `${v.toFixed(1)} s`}
                  disabled={bouncing}
                  onChange={setTailSeconds}
                />
              </div>
            </Group>

            <Checkbox
              label="Normalize peak to -0.5 dBFS"
              checked={normalize}
              disabled={bouncing}
              onChange={(event) => setNormalize(event.currentTarget.checked)}
            />
          </>
        )}

        {bouncing && (
          <Stack gap={4}>
            <Progress value={Math.round(progress * 100)} size="sm" animated />
            <Text size="sm" c="dimmed">
              {phase}
            </Text>
          </Stack>
        )}

        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}

        <Group justify="flex-end" gap="xs" mt="xs">
          <Button
            variant="default"
            onClick={() => {
              if (bouncing) {
                abortRef.current?.abort();
              } else {
                onClose();
              }
            }}
          >
            {bouncing ? 'Cancel Export' : 'Close'}
          </Button>
          <Button disabled={!canExport} onClick={() => void handleExport()}>
            Export WAV
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Compact header trigger button that opens `ExportWavModal` for the active Scene. */
export function ExportWavButton() {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Button variant="default" size="xs" aria-label="Export WAV" onClick={() => setOpened(true)}>
        Export WAV
      </Button>
      <ExportWavModal opened={opened} onClose={() => setOpened(false)} />
    </>
  );
}
