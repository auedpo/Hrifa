/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed Airwindows `CreamCoat` AudioWorkletProcessor (`W-116`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 */
import { createCreamCoatState, processCreamCoatBlock } from '../dsp/creamCoatDsp';

export const CREAM_COAT_PROCESSOR = 'hrifa-cream-coat-processor';

class HrifaCreamCoatProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'select',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'regen',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'derez',
        defaultValue: 1,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'predelay',
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'mix',
        defaultValue: 0.35,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
    ];
  }

  private state = createCreamCoatState(sampleRate);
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

    processCreamCoatBlock(
      this.state,
      inL,
      inR,
      outL,
      outR,
      {
        select: parameters.select[0],
        regen: parameters.regen[0],
        derez: parameters.derez[0],
        predelay: parameters.predelay[0],
        mix: parameters.mix[0],
      },
      true
    );
    return true;
  }
}

registerProcessor(CREAM_COAT_PROCESSOR, HrifaCreamCoatProcessor);
