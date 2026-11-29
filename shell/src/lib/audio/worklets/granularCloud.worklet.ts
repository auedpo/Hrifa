/**
 * Real-Time Granular Cloud Insert FX AudioWorkletProcessor (`W-118`).
 * Continuously granulates upstream stereo audio via a 4-second ring buffer with freeze.
 */
import { createGranularFxState, processGranularFxBlock } from '../dsp/granularDsp';

export const GRANULAR_CLOUD_FX_PROCESSOR = 'hrifa-granular-cloud-fx-processor';

class HrifaGranularCloudFxProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'freeze',
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'position',
        defaultValue: 0.2,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'grainSizeMs',
        defaultValue: 110,
        minValue: 20,
        maxValue: 450,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'density',
        defaultValue: 18,
        minValue: 4,
        maxValue: 48,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'pitchSemitones',
        defaultValue: 0,
        minValue: -24,
        maxValue: 24,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'spray',
        defaultValue: 0.55,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'reverse',
        defaultValue: 0.2,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'mix',
        defaultValue: 0.45,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
    ];
  }

  private state = createGranularFxState(sampleRate);
  private silent = new Float32Array(128);

  override process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) {
      return true;
    }
    const outL = out[0];
    const outR = out[1] ?? out[0];
    const inp = inputs[0];
    const inL = inp && inp.length > 0 ? inp[0] : this.silent;
    const inR = inp && inp.length > 1 ? inp[1] : inL;

    processGranularFxBlock(this.state, inL, inR, outL, outR, {
      freeze: parameters.freeze[0],
      position: parameters.position[0],
      grainSizeMs: parameters.grainSizeMs[0],
      density: parameters.density[0],
      pitchSemitones: parameters.pitchSemitones[0],
      spray: parameters.spray[0],
      reverse: parameters.reverse[0],
      mix: parameters.mix[0],
    });
    return true;
  }
}

registerProcessor(GRANULAR_CLOUD_FX_PROCESSOR, HrifaGranularCloudFxProcessor);
