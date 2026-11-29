import { createContext, useContext } from 'react';

/** Opens a data-block in the Data-block editor panel and brings it forward. The page provides it. */
export type OpenDataBlock = (dataBlockId: string) => void;

export const OpenDataBlockContext = createContext<OpenDataBlock | null>(null);

export function useOpenDataBlock(): OpenDataBlock | null {
  return useContext(OpenDataBlockContext);
}

/** Brings the Device Chain panel forward (e.g., on double-clicking a track header in the Arranger). */
export type OpenDeviceChain = () => void;

export const OpenDeviceChainContext = createContext<OpenDeviceChain | null>(null);

export function useOpenDeviceChain(): OpenDeviceChain | null {
  return useContext(OpenDeviceChainContext);
}
