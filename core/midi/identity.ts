// Universal SysEx Identity Request / Reply
// ────────────────────────────────────────────────────────────────────────────
// Standard MIDI 1.0 Universal Non-Realtime SysEx (sub-ID #1 = 0x06).
//
//   Request:  F0 7E 7F 06 01 F7
//             └ broadcast device-id 7F = "any device on this port"
//
//   Reply:    F0 7E <id> 06 02 <mfg-id 1 or 3 bytes> <family LSB> <family MSB>
//                                <model LSB> <model MSB> <V1 V2 V3 V4> F7
//
// 3-byte manufacturer IDs always start with 0x00. Audiothingies = 00 21 22
// (matches our MM2 program-dump header), so any reply whose mfg ID is
// 00 21 22 is the device we want.

const SYSEX_START = 0xF0;
const SYSEX_END   = 0xF7;
const UNIVERSAL_NON_REALTIME = 0x7E;
const BROADCAST = 0x7F;
const SUB_ID_GENERAL_INFO = 0x06;
const SUB_ID_IDENTITY_REQUEST = 0x01;
const SUB_ID_IDENTITY_REPLY = 0x02;

export const AUDIOTHINGIES_MANUFACTURER = [0x00, 0x21, 0x22] as const;

export function buildIdentityRequest(): number[] {
  return [SYSEX_START, UNIVERSAL_NON_REALTIME, BROADCAST, SUB_ID_GENERAL_INFO, SUB_ID_IDENTITY_REQUEST, SYSEX_END];
}

export interface IdentityReply {
  manufacturerId: number[];
  family: [number, number];
  model: [number, number];
  version: [number, number, number, number];
  isAudiothingies: boolean;
}

/**
 * Parse an Identity Reply. Returns null if the bytes don't match the
 * Universal Identity Reply shape — caller can ignore non-matching messages.
 */
export function parseIdentityReply(data: Uint8Array | number[]): IdentityReply | null {
  const d = data;
  if (d.length < 13) return null;
  if (d[0] !== SYSEX_START || d[1] !== UNIVERSAL_NON_REALTIME) return null;
  if (d[3] !== SUB_ID_GENERAL_INFO || d[4] !== SUB_ID_IDENTITY_REPLY) return null;

  // Manufacturer ID: 1 byte (non-zero) or 3 bytes (00 then 2 bytes).
  let i = 5;
  let mfg: number[];
  if (d[i] === 0x00) {
    mfg = [d[i], d[i + 1], d[i + 2]];
    i += 3;
  } else {
    mfg = [d[i]];
    i += 1;
  }
  if (i + 7 >= d.length) return null;

  const family: [number, number] = [d[i++], d[i++]];
  const model: [number, number]  = [d[i++], d[i++]];
  const version: [number, number, number, number] = [d[i++], d[i++], d[i++], d[i++]];

  const isAudiothingies =
    mfg.length === AUDIOTHINGIES_MANUFACTURER.length &&
    mfg.every((b, k) => b === AUDIOTHINGIES_MANUFACTURER[k]);

  return { manufacturerId: mfg, family, model, version, isAudiothingies };
}

/** Heuristic name match for outputs/inputs ("MicroMonsta 2", "MicroMonsta"). */
export function isLikelyMicroMonsta(name: string | null | undefined): boolean {
  return !!name && /micromonsta/i.test(name);
}

/** Pretty firmware string from version bytes. Format depends on vendor; this
 *  is a best-effort presentation that works for most synths. */
export function formatVersion(v: readonly number[]): string {
  return v.join('.');
}
