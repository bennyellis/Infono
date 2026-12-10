import type { SourceDevice } from '../../types/device';

export function sourceStatus(s: SourceDevice, activeId: string | null, headphonesConnected: boolean): string {
  if (!headphonesConnected) return s.isThisDevice ? 'This phone · headphones offline' : 'Unavailable';
  if (!s.connected) return s.isThisDevice ? 'App control only' : 'Not connected';
  const parts = [s.isThisDevice ? 'Audio + App' : 'Audio'];
  if (s.id === activeId) parts.push('playing');
  return `Connected (${parts.join(', ')})`;
}
