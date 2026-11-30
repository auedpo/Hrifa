/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed Airwindows `Air2` AudioWorkletProcessor (`W-116`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 */
import { createAir2State, processAir2Block } from '../dsp/air2Dsp';

export const STEREO_AIR_PROCESSOR = 'hrifa-stereo-air-processor';

class HrifaStereoAirProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'hiss',
        defaultValue: 0.65,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'glitter',
        defaultValue: 0.6,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'air',
        defaultValue: 0.6,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'silk',
        defaultValue: 0.25,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'mix',
        defaultValue: 0.75,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
    ];
  }

  private state = createAir2State(sampleRate);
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

    processAir2Block(
      this.state,
      inL,
      inR,
      outL,
      outR,
      {
        hiss: parameters.hiss[0],
        glitter: parameters.glitter[0],
        air: parameters.air[0],
        silk: parameters.silk[0],
        mix: parameters.mix[0],
      },
      true
    );
    return true;
  }
}

registerProcessor(STEREO_AIR_PROCESSOR, HrifaStereoAirProcessor);
