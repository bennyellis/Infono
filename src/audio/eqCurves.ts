/** Built-in EQ configurations (gain in dB for 31 Hz … 16 kHz). */
export interface EqCurve {
  id: string;
  name: string;
  gains: number[];
}

export const EQ_CURVES: readonly EqCurve[] = [
  { id: 'flat', name: 'Flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: 'Bass Boost', gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  { id: 'treble', name: 'Treble Boost', gains: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6] },
  { id: 'vocal', name: 'Vocal', gains: [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1] },
  { id: 'warm', name: 'Warm', gains: [3, 3, 2, 1, 0, -1, -1, -2, -2, -3] },
  { id: 'bright', name: 'Bright', gains: [-1, -1, 0, 0, 0, 1, 2, 3, 4, 4] },
  { id: 'loudness', name: 'Loudness', gains: [5, 4, 2, 0, -1, -1, 0, 2, 4, 5] },
  { id: 'speech', name: 'Speech Clarity', gains: [-6, -5, -3, 0, 2, 4, 5, 3, 0, -2] },
  { id: 'soft', name: 'Soft', gains: [1, 1, 1, 0, 0, -1, -3, -5, -6, -7] },
  { id: 'energy', name: 'Energy', gains: [5, 4, 3, 1, -1, 0, 2, 3, 3, 2] },
  { id: 'gaming', name: 'Spatial', gains: [2, 1, 0, -1, -1, 1, 3, 4, 3, 2] },
];

export function curveById(id: string | null): EqCurve | undefined {
  return EQ_CURVES.find((c) => c.id === id);
}

export function curveName(id: string | null): string {
  return curveById(id)?.name ?? 'Custom';
}
