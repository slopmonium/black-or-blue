// The settings sheet: calibration, examples, fine-tuning, camera, app, backup.
// Renders what it's given and reports what the user changes.

import type { Label, Rgb8 } from '../analysis';
import type { BoxSize, Smoothing } from '../core/types';
import { all, byId, rgbCss } from './dom';
import { stripSvg, type StripInput } from './strip';

export interface SampleRow {
  id: string;
  label: Label;
  swatch: Rgb8;
  meta: string;
  /** Taken in another mode (shown dimmed). */
  otherMode: boolean;
}

export interface SettingsProps {
  calibration: { title: string; detail: string; action: string; swatch: Rgb8 | null };
  modeName: string;
  boundaryText: string;
  strip: StripInput;
  samples: SampleRow[];
  canClearSamples: boolean;
  lean: number;
  leanLabel: string;
  roiSize: BoxSize;
  smoothing: Smoothing;
  sceneStrengthPct: number;
  torch: { supported: boolean; on: boolean };
  lock: { supported: boolean; on: boolean };
  showNumbers: boolean;
  lenses: { id: string; label: string; selected: boolean }[];
  cameraText: string;
}

export interface SettingsHandlers {
  onCalibrate(): void;
  onClearCalibration(): void;
  onRemoveSample(id: string): void;
  onClearSamples(): void;
  onLean(lean: number): void;
  onBoxSize(size: BoxSize): void;
  onSmoothing(s: Smoothing): void;
  onSceneStrength(pct: number): void;
  onTorch(on: boolean): void;
  onLock(on: boolean): void;
  onShowNumbers(on: boolean): void;
  onLens(deviceId: string): void;
  onExport(): void;
  onImport(text: string): void;
  onReset(): void;
}

export class SettingsView {
  private readonly el = {
    wrSwatch: byId('wrSwatch'), wrTitle: byId('wrTitle'), wrDetail: byId('wrDetail'),
    wrSet: byId<HTMLButtonElement>('wrSet'), wrClear: byId<HTMLButtonElement>('wrClear'),
    modeName: byId('sampleModeName'), modelText: byId('modelText'), strip: byId('strip'), list: byId('sampleList'),
    samplesClear: byId<HTMLButtonElement>('samplesClear'),
    bias: byId<HTMLInputElement>('bias'), biasVal: byId('biasVal'),
    scene: byId<HTMLInputElement>('sceneStrength'), sceneVal: byId('sceneVal'),
    torchRow: byId('torchRow'), torch: byId<HTMLInputElement>('torchToggle'),
    lockRow: byId('lockRow'), lock: byId<HTMLInputElement>('lockToggle'),
    numbers: byId<HTMLInputElement>('numbersToggle'),
    deviceRow: byId('deviceRow'), device: byId<HTMLSelectElement>('deviceSelect'),
    caps: byId('capsText'),
  };
  private readonly segments = all<HTMLElement>(document, '.seg[data-setting]');
  private modeName = '';

  constructor(h: SettingsHandlers) {
    const e = this.el;
    e.wrSet.addEventListener('click', h.onCalibrate);
    e.wrClear.addEventListener('click', h.onClearCalibration);
    e.samplesClear.addEventListener('click', () => confirm(`Remove all your ${this.modeName} examples?`) && h.onClearSamples());
    e.list.addEventListener('click', (ev) => {
      const id = (ev.target as Element).closest<HTMLElement>('[data-sample]')?.dataset.sample;
      if (id) h.onRemoveSample(id);
    });
    e.bias.addEventListener('input', () => h.onLean(Number(e.bias.value)));
    for (const seg of this.segments) {
      seg.addEventListener('click', (ev) => {
        const v = (ev.target as Element).closest('button')?.dataset.v;
        if (!v) return;
        if (seg.dataset.setting === 'roiSize') h.onBoxSize(v as BoxSize);
        else if (seg.dataset.setting === 'smoothing') h.onSmoothing(v as Smoothing);
      });
    }
    e.scene.addEventListener('input', () => h.onSceneStrength(Number(e.scene.value)));
    e.torch.addEventListener('change', () => h.onTorch(e.torch.checked));
    e.lock.addEventListener('change', () => h.onLock(e.lock.checked));
    e.numbers.addEventListener('change', () => h.onShowNumbers(e.numbers.checked));
    e.device.addEventListener('change', () => h.onLens(e.device.value));
    byId('exportBtn').addEventListener('click', h.onExport);
    const importInput = byId<HTMLInputElement>('importInput');
    importInput.addEventListener('change', async () => {
      const file = importInput.files?.[0];
      importInput.value = '';
      if (file) h.onImport(await file.text());
    });
    byId('resetBtn').addEventListener('click', () => confirm('Reset calibration, examples and settings?') && h.onReset());
  }

  render(p: SettingsProps): void {
    const e = this.el;
    e.wrSwatch.classList.toggle('empty', !p.calibration.swatch);
    e.wrSwatch.style.background = p.calibration.swatch ? rgbCss(p.calibration.swatch) : '';
    e.wrTitle.textContent = p.calibration.title;
    e.wrDetail.textContent = p.calibration.detail;
    e.wrSet.textContent = p.calibration.action;
    e.wrClear.disabled = !p.calibration.swatch;

    this.modeName = p.modeName;
    e.modeName.textContent = p.modeName;
    e.modelText.textContent = p.boundaryText;
    this.renderStrip(p.strip);
    this.renderSamples(p.samples);
    e.samplesClear.disabled = !p.canClearSamples;

    e.bias.value = String(p.lean);
    e.biasVal.textContent = p.leanLabel;
    for (const seg of this.segments) {
      const value = seg.dataset.setting === 'roiSize' ? p.roiSize : p.smoothing;
      for (const b of all<HTMLButtonElement>(seg, 'button')) b.setAttribute('aria-pressed', String(b.dataset.v === value));
    }
    e.scene.value = String(p.sceneStrengthPct);
    e.sceneVal.textContent = `${p.sceneStrengthPct}%`;

    e.torchRow.hidden = !p.torch.supported;
    e.torch.checked = p.torch.on;
    e.lockRow.hidden = !p.lock.supported;
    e.lock.checked = p.lock.on;
    e.numbers.checked = p.showNumbers;
    e.deviceRow.hidden = p.lenses.length < 2;
    e.device.replaceChildren(...p.lenses.map((l) => new Option(l.label, l.id, false, l.selected)));
    e.caps.textContent = p.cameraText;
  }

  /** Just the strip: updated often while the sheet is open, to follow the camera. */
  renderStrip(strip: StripInput): void {
    this.el.strip.innerHTML = stripSvg(strip);
  }

  private renderSamples(rows: SampleRow[]): void {
    const list = this.el.list;
    if (!rows.length) {
      const note = document.createElement('div');
      note.className = 'empty-note';
      note.textContent = 'No examples yet.';
      list.replaceChildren(note);
      return;
    }
    list.replaceChildren(...rows.map((r) => {
      const row = document.createElement('div');
      row.className = `sample${r.otherMode ? ' other' : ''}`;
      const sw = Object.assign(document.createElement('span'), { className: 'sw' });
      sw.style.background = rgbCss(r.swatch);
      const tag = Object.assign(document.createElement('span'), { className: `tag ${r.label}`, textContent: r.label });
      const meta = Object.assign(document.createElement('span'), { className: 'meta', textContent: r.meta });
      const del = Object.assign(document.createElement('button'), { type: 'button' });
      del.dataset.sample = r.id;
      del.setAttribute('aria-label', 'Remove example');
      del.innerHTML = '<svg><use href="#i-trash"/></svg>';
      row.append(sw, tag, meta, del);
      return row;
    }));
  }
}
