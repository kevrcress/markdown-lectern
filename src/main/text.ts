/**
 * Decode a document as UTF-8 (a BOM is dropped). Bytes that are not valid UTF-8 are almost always a legacy
 * Windows-1252 file, so those are decoded as that rather than shown with replacement characters.
 */
export function decodeText(bytes: Uint8Array): { text: string; encoding?: 'windows-1252' } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252' };
  }
}
