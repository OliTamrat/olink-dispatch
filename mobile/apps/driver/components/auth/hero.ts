/** Middle of the space between the top bar and the sheet that overlaps the hero from below. */
export function heroCenter(h: number, topBar: number, overlap: number) {
  return topBar + Math.max(0, h - overlap - topBar) / 2
}
