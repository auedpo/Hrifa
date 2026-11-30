/*!
 * Full MIT license text: /THIRD-PARTY-NOTICES.txt
 * MIT-attributed Airwindows `IronOxide5` AudioWorkletProcessor (`W-116`).
 * Copyright (c) 2016 Chris Johnson / Airwindows, MIT License.
 */
import { createIronOxide5State, processIronOxide5Block } from '../dsp/ironOxide5Dsp';

export const IRON_OXIDE5_PROCESSOR = 'hrifa-iron-oxide5-processor';

class HrifaIronOxide5Processor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'inputTrim',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'tapeHigh',
        defaultValue: 0.562341325190349,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'tapeLow',
        defaultValue: 0.562341325190349,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'flutter',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'noise',
        defaultValue: 0.25,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      {
        name: 'outputTrim',
        defaultValue: 0.5,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate' as const,
      },
      { name: 'mix', defaultValue: 1, minValue: 0, maxValue: 1, automationRate: 'k-rate' as const },
    ];
  }

  private state = createIronOxide5State(sampleRate);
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

    processIronOxide5Block(
      this.state,
      inL,
      inR,
      outL,
      outR,
      {
        inputTrim: parameters.inputTrim[0],
        tapeHigh: parameters.tapeHigh[0],
        tapeLow: parameters.tapeLow[0],
        flutter: parameters.flutter[0],
        noise: parameters.noise[0],
        outputTrim: parameters.outputTrim[0],
        mix: parameters.mix[0],
      },
      true
    );
    return true;
  }
}

registerProcessor(IRON_OXIDE5_PROCESSOR, HrifaIronOxide5Processor);
