import { createContext, useContext } from 'react';

/** Opens a data-block in the Data-block editor panel and brings it forward. The page provides it. */
export type OpenDataBlock = (dataBlockId: string) => void;

export const OpenDataBlockContext = createContext<OpenDataBlock | null>(null);

export function useOpenDataBlock(): OpenDataBlock | null {
  return useContext(OpenDataBlockContext);
}
