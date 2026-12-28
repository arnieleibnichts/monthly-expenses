/** Byte order mark first, then strict UTF-8, then Windows-1252. */
export function decode(bytes: Uint8Array): { text: string; encoding: string } {
  const bom = (...b: number[]) => b.every((x, i) => bytes[i] === x)
  const read = (label: string, fatal = false) => new TextDecoder(label, { fatal }).decode(bytes)
  if (bom(0xef, 0xbb, 0xbf)) return { text: read('utf-8'), encoding: 'utf-8' }
  if (bom(0xff, 0xfe)) return { text: read('utf-16le'), encoding: 'utf-16le' }
  if (bom(0xfe, 0xff)) return { text: read('utf-16be'), encoding: 'utf-16be' }
  try {
    return { text: read('utf-8', true), encoding: 'utf-8' }
  } catch {
    return { text: read('windows-1252'), encoding: 'windows-1252' }
  }
}
