/// <reference lib="esnext" />

declare module '*?worker&url' {
  const src: string;
  export default src;
}

declare module '*?url' {
  const src: string;
  export default src;
}

declare module '@csound/browser/dist/csound.js' {
  export * from '@csound/browser';
}

interface AudioWorkletProcessorParameterDescriptor {
  name: string;
  defaultValue?: number;
  minValue?: number;
  maxValue?: number;
  automationRate?: 'a-rate' | 'k-rate';
}

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: AudioWorkletNodeOptions);
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: {
    new (options?: AudioWorkletNodeOptions): AudioWorkletProcessor;
    readonly parameterDescriptors?: AudioWorkletProcessorParameterDescriptor[];
  }
): void;

declare const currentFrame: number;
declare const currentTime: number;
declare const sampleRate: number;
