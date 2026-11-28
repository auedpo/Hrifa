import { bankOperators } from '../../dataBlockTransformPacks';
import { registerDataBlockType } from '../registry';
import { emptyPacket, packetBlock } from './blank';

export const BANK_TYPE_ID = 'bank';

/**
 * Bank: a generic `bank` (nested ragged list of lists) of ANY domain (W-61, W-95). Meaning stays a
 * tag on the data (`domain`), not a type; edited in the universal sequence editor with structural
 * operators (`bankOperators`). Generic catch-all, so omitted from "New data-block".
 */
export function registerBankType() {
  return registerDataBlockType({
    id: BANK_TYPE_ID,
    label: 'Bank',
    container: 'sequence',
    family: 'generic',
    channels: [],
    payload: 'packet',
    accepts: (packet) => packet.kind === 'bank',
    createBlank: (request) => packetBlock(BANK_TYPE_ID, request, emptyPacket('bank', 'symbol')),
    preview: 'values-text',
    editorId: 'sequence-editor',
    creatable: false,
    operators: bankOperators,
    noAuditionReason: 'A Bank has no sound of its own; use Hear as ... or a node.',
  });
}
