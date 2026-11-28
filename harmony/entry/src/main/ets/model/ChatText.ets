// Extended emoji clusters used by our catalog: variation selectors, tones,
// combining marks, keycaps, flags and any number of ZWJ-joined characters.
export interface TextEdit { text: string; caret: number; }
function extension(code: number): boolean {
  return code === 0xFE0F || code === 0xFE0E || code === 0x20E3 || code >= 0x1F3FB && code <= 0x1F3FF || code >= 0x300 && code <= 0x36F || code >= 0xE0020 && code <= 0xE007F;
}
export function clusterBoundaries(text: string): number[] {
  const boundaries: number[] = [0]; let offset = 0; let joined = false; let regional = 0;
  for (const char of text) {
    const code = char.codePointAt(0) || 0; const isRegional = code >= 0x1F1E6 && code <= 0x1F1FF;
    const append = offset === 0 || extension(code) || code === 0x200D || joined || isRegional && regional % 2 === 1;
    if (!append) { boundaries.push(offset); }
    joined = code === 0x200D; regional = isRegional ? regional + 1 : 0; offset += char.length;
  }
  if (boundaries[boundaries.length - 1] !== text.length) { boundaries.push(text.length); }
  return boundaries;
}
export function insertAtSelection(text: string, value: string, start: number, end: number): TextEdit {
  const boundaries = clusterBoundaries(text); const left = Math.max(0, Math.min(start, end, text.length)); const right = Math.max(left, Math.min(Math.max(start, end), text.length));
  let from = 0; let to = text.length;
  boundaries.forEach((point: number) => { if (point <= left) { from = point; } });
  for (let i = 0; i < boundaries.length; i++) { if (boundaries[i] >= right) { to = boundaries[i]; break; } }
  const result = text.slice(0, from) + value + text.slice(to);
  return result.length <= 4000 ? { text: result, caret: from + value.length } : { text: text, caret: left };
}
export function deleteAtSelection(text: string, start: number, end: number): TextEdit {
  if (start !== end) { return insertAtSelection(text, '', start, end); }
  if (start <= 0) { return { text: text, caret: 0 }; }
  const boundaries = clusterBoundaries(text); let from = 0; let to = Math.max(0, Math.min(start, text.length));
  for (let i = 1; i < boundaries.length; i++) { if (boundaries[i] >= to) { from = boundaries[i - 1]; to = boundaries[i]; break; } }
  return { text: text.slice(0, from) + text.slice(to), caret: from };
}
