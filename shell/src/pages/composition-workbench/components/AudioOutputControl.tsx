import { useCallback, useEffect, useState } from 'react';
import { Text } from '@mantine/core';
import { sharedAudioContextHost, type AudioContextHost } from '../../../lib/audio';
import { Row, Section, Select, Tip } from '../../../ui';

export interface OutputDeviceEntry {
  deviceId: string;
  kind: string;
  label: string;
}

export interface AudioOutputControlProps {
  host?: Pick<AudioContextHost, 'supportsSinkId' | 'getSinkId' | 'setSinkId'>;
  enumerateDevices?: () => Promise<readonly OutputDeviceEntry[]>;
}

const DEFAULT_SINK_SENTINEL = '__default__';

function toSelectValue(sinkId: string): string {
  return sinkId === '' ? DEFAULT_SINK_SENTINEL : sinkId;
}

function fromSelectValue(value: string): string {
  return value === DEFAULT_SINK_SENTINEL ? '' : value;
}

/**
 * Selects the Web Audio output hardware sink (`AudioContext.setSinkId`) when the browser exposes it,
 * falling back cleanly to a passive System default indicator elsewhere.
 */
export function AudioOutputControl({
  host = sharedAudioContextHost,
  enumerateDevices,
}: AudioOutputControlProps) {
  const supported = host.supportsSinkId();
  const [devices, setDevices] = useState<OutputDeviceEntry[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState<string>(() => host.getSinkId());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refreshDevices = useCallback(async () => {
    const listFn =
      enumerateDevices ??
      (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices
        ? () => navigator.mediaDevices.enumerateDevices()
        : null);
    if (!listFn) {
      return;
    }
    try {
      const all = await listFn();
      const outputs = all.filter((device) => device.kind === 'audiooutput' && device.deviceId);
      setDevices(outputs);
    } catch {
      setDevices([]);
    }
  }, [enumerateDevices]);

  useEffect(() => {
    if (!supported) {
      return;
    }
    void refreshDevices();
    if (!enumerateDevices && typeof navigator !== 'undefined' && navigator.mediaDevices) {
      const mediaDevices = navigator.mediaDevices;
      const onDeviceChange = () => {
        void refreshDevices();
      };
      mediaDevices.addEventListener?.('devicechange', onDeviceChange);
      return () => {
        mediaDevices.removeEventListener?.('devicechange', onDeviceChange);
      };
    }
    return undefined;
  }, [enumerateDevices, refreshDevices, supported]);

  const options = [
    { value: DEFAULT_SINK_SENTINEL, label: 'System default' },
    ...devices
      .filter((device) => device.deviceId !== 'default')
      .map((device, index) => ({
        value: device.deviceId,
        label: device.label || `Audio output ${index + 1}`,
      })),
  ];

  async function handleSelect(nextSelectValue: string | null) {
    if (!nextSelectValue) {
      return;
    }
    const sinkId = fromSelectValue(nextSelectValue);
    setErrorMessage(null);
    try {
      const applied = await host.setSinkId(sinkId);
      if (applied) {
        setSelectedSinkId(sinkId);
      } else {
        setErrorMessage('Output device switching is unavailable in this browser.');
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Could not switch audio output device.'
      );
    }
  }

  return (
    <Section
      heading={
        <Tip
          term="Audio output"
          text="Routes workbench playback to a specific hardware output via AudioContext.setSinkId when supported by your browser."
        >
          Audio output
        </Tip>
      }
    >
      <Row name="Output" fill>
        {supported ? (
          <Select
            aria-label="Audio output"
            data={options}
            value={toSelectValue(selectedSinkId)}
            allowDeselect={false}
            onChange={(value) => {
              void handleSelect(value);
            }}
          />
        ) : (
          <Text size="sm" c="dimmed" data-role="audio-output-unsupported">
            System default (output switching unsupported in this browser)
          </Text>
        )}
      </Row>
      {errorMessage && (
        <Text size="sm" c="red" data-role="audio-output-error">
          {errorMessage}
        </Text>
      )}
    </Section>
  );
}
