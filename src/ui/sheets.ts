// The slide-up sheets (settings, help, install): one open at a time.

import { all, one } from './dom';

export type SheetId = 'settingsSheet' | 'helpSheet' | 'installSheet';

export class Sheets {
  private readonly sheets: HTMLElement[];
  private readonly openListeners = new Set<(id: SheetId) => void>();
  private readonly closeListeners = new Set<() => void>();

  constructor(root: ParentNode) {
    this.sheets = all(root, '.sheet');
    for (const b of all(root, '[data-close]')) b.addEventListener('click', () => this.closeAll());
    // Tapping the dimmed backdrop closes too.
    for (const s of this.sheets) s.addEventListener('click', (e) => e.target === s && this.closeAll());
  }

  open(id: SheetId): void {
    for (const s of this.sheets) s.hidden = s.id !== id;
    this.openListeners.forEach((l) => l(id));
    const body = this.sheets.find((s) => s.id === id);
    if (body) one(body, '.sheet-body').scrollTop = 0;
  }

  closeAll(): void {
    for (const s of this.sheets) s.hidden = true;
    this.closeListeners.forEach((l) => l());
  }

  isOpen(id?: SheetId): boolean {
    return this.sheets.some((s) => !s.hidden && (!id || s.id === id));
  }

  onOpen(listener: (id: SheetId) => void): void {
    this.openListeners.add(listener);
  }

  onClose(listener: () => void): void {
    this.closeListeners.add(listener);
  }
}
