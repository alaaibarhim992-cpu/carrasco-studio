import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { audioEngine } from '../core/audioEngine';
import {
  detectScaleFromNotes,
  findOutOfScaleNotes,
  generateChordProgression,
  generateCounterMelody,
  generateScaleMelody,
  snapNotesToScale,
  suggestChordsForScale,
  transposeNotesToScale,
} from '../core/ai/musicTheoryAi';
import { NOTE_NAMES, ScaleId, SCALES } from '../core/musicTheory';
import { Language, MidiNote, Track } from '../core/types';

interface AIPianoRollTheoryBarProps {
  notes: MidiNote[];
  scaleRoot: number;
  scaleId: ScaleId;
  totalBeats: number;
  activeTrack: Track | undefined;
  lang: Language;
  onChangeScale: (root: number, scaleId: ScaleId) => void;
  onReplaceNotes: (notes: MidiNote[]) => void;
  onAppendNotes: (notes: MidiNote[]) => void;
}

export const AIPianoRollTheoryBar: React.FC<AIPianoRollTheoryBarProps> = ({
  notes,
  scaleRoot,
  scaleId,
  totalBeats,
  activeTrack,
  lang,
  onChangeScale,
  onReplaceNotes,
  onAppendNotes,
}) => {
  const [open, setOpen] = useState(false);
  const [targetTransposeRoot, setTargetTransposeRoot] = useState(scaleRoot);
  const [targetTransposeScale, setTargetTransposeScale] = useState<ScaleId>('hijaz');
  const [notice, setNotice] = useState('');

  const outOfScale = findOutOfScaleNotes(notes, scaleRoot, scaleId);
  const suggestedChords = suggestChordsForScale(scaleRoot, scaleId, 4);
  const bars = Math.max(1, Math.round(totalBeats / 4));

  const handleDetect = () => {
    const res = detectScaleFromNotes(notes);
    onChangeScale(res.detectedRoot, res.detectedScaleId);
    const label = SCALES.find((s) => s.id === res.detectedScaleId)?.name ?? res.detectedScaleId;
    setNotice(
      lang === 'ar'
        ? `تم اكتشاف السلم: ${NOTE_NAMES[res.detectedRoot]} ${label} (ثقة ${Math.round(res.confidence * 100)}%)`
        : `Detected Scale: ${NOTE_NAMES[res.detectedRoot]} ${label} (${Math.round(res.confidence * 100)}% fit)`
    );
  };

  const handleFixOutOfScale = () => {
    if (outOfScale.length === 0) return;
    onReplaceNotes(snapNotesToScale(notes, scaleRoot, scaleId));
    setNotice(
      lang === 'ar'
        ? `تم تصحيح ${outOfScale.length} نوتات خارج السلم تلقائياً.`
        : `Snapped ${outOfScale.length} out-of-scale note(s) cleanly.`
    );
  };

  const handleGenProgression = () => {
    const style =
      scaleId === 'hijaz' || scaleId === 'bayati' || scaleId === 'rast' ? 'arabic' : 'sad';
    const prog = generateChordProgression(scaleRoot, scaleId, Math.min(4, bars), style);
    onAppendNotes(prog);
    setNotice(lang === 'ar' ? 'تمت إضافة تتابع كوردات متناسق.' : 'Inserted chord progression.');
  };

  const handleGenMelody = () => {
    const mel = generateScaleMelody(scaleRoot, scaleId, Math.min(4, bars), 'medium', Date.now() % 997);
    onAppendNotes(mel);
    setNotice(lang === 'ar' ? 'تم توليد لحن على السلم المختار.' : 'Generated scale-locked melody.');
  };

  const handleGenCounter = () => {
    const cm = generateCounterMelody(notes, scaleRoot, scaleId, Math.min(4, bars));
    onAppendNotes(cm);
    setNotice(lang === 'ar' ? 'تمت إضافة Counter Melody متناغم.' : 'Added harmonious Counter Melody.');
  };

  const handleTranspose = () => {
    const next = transposeNotesToScale(
      notes,
      scaleRoot,
      scaleId,
      targetTransposeRoot,
      targetTransposeScale
    );
    onReplaceNotes(next);
    onChangeScale(targetTransposeRoot, targetTransposeScale);
    const label = SCALES.find((s) => s.id === targetTransposeScale)?.name ?? targetTransposeScale;
    setNotice(
      lang === 'ar'
        ? `تم تحويل النوتات إلى ${NOTE_NAMES[targetTransposeRoot]} ${label}.`
        : `Transposed notes to ${NOTE_NAMES[targetTransposeRoot]} ${label}.`
    );
  };

  return (
    <div className="border-t border-[var(--studio-border)] pt-1.5 mt-1" data-testid="ai-theory-bar">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            data-testid="ai-theory-toggle"
            className="h-7 px-2.5 rounded-md bg-[var(--studio-violet-tint)] hover:brightness-110 border border-[var(--studio-accent-border)] text-[11px] font-semibold text-[var(--studio-violet-light)] flex items-center gap-1"
          >
            <Sparkles className="w-3 h-3 text-[var(--studio-teal-text)]" />
            <span>{lang === 'ar' ? 'مساعد النظريات والمقامات AI' : 'AI Theory & Maqam'}</span>
            {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={handleDetect}
            data-testid="ai-theory-detect"
            className="h-7 px-2 rounded-md bg-[var(--studio-elevated)] hover:bg-[var(--studio-hover)] border border-[var(--studio-border)] text-[11px] text-[var(--studio-text)]"
          >
            {lang === 'ar' ? 'كشف المقام' : 'Detect Scale'}
          </button>

          {outOfScale.length > 0 && (
            <button
              type="button"
              onClick={handleFixOutOfScale}
              data-testid="ai-theory-fix-out"
              className="h-7 px-2 rounded-md bg-[var(--studio-secondary-tint)] hover:opacity-90 border border-[var(--studio-meter-warn)]/45 text-[11px] font-semibold text-[var(--studio-amber-text)] flex items-center gap-1"
            >
              <Wand2 className="w-3 h-3" />
              <span>
                {lang === 'ar'
                  ? `إصلاح ${outOfScale.length} خارج السلم`
                  : `Fix ${outOfScale.length} Out-of-Scale`}
              </span>
            </button>
          )}
        </div>

        {notice && <span className="text-[11px] text-[var(--studio-teal-text)] truncate max-w-[320px]">{notice}</span>}
      </div>

      {open && (
        <div className="mt-2 rounded-lg border border-[var(--studio-border)] bg-[var(--studio-well-bg)] p-2.5 space-y-2">
          {/* Quick Generators */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleGenProgression}
              className="h-7 px-2.5 rounded bg-[var(--studio-secondary-tint)] hover:brightness-110 text-[11px] font-semibold text-[var(--studio-blue-text)]"
            >
              + {lang === 'ar' ? 'تتابع كوردات' : 'Chord Progression'}
            </button>
            <button
              type="button"
              onClick={handleGenMelody}
              className="h-7 px-2.5 rounded bg-[var(--studio-violet-tint)] hover:brightness-110 text-[11px] font-semibold text-[var(--studio-violet-light)]"
            >
              + {lang === 'ar' ? 'توليد لحن' : 'Generate Melody'}
            </button>
            <button
              type="button"
              onClick={handleGenCounter}
              className="h-7 px-2.5 rounded bg-[var(--studio-teal-tint)] hover:brightness-110 text-[11px] font-semibold text-[var(--studio-teal-text)]"
            >
              + {lang === 'ar' ? 'لحن مضاد Counter' : 'Counter Melody'}
            </button>

            <div className="flex items-center gap-1 ml-auto flex-wrap">
              <span className="text-[10px] text-[var(--studio-text-muted)]">
                {lang === 'ar' ? 'تحويل إلى:' : 'Transpose:'}
              </span>
              <select
                aria-label="Target Transpose Root"
                value={targetTransposeRoot}
                onChange={(e) => setTargetTransposeRoot(Number(e.target.value))}
                className="h-7 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-text-strong)]"
              >
                {NOTE_NAMES.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
              <select
                aria-label="Target Transpose Scale"
                value={targetTransposeScale}
                onChange={(e) => setTargetTransposeScale(e.target.value as ScaleId)}
                className="h-7 rounded bg-[var(--studio-surface)] border border-[var(--studio-border)] px-1.5 text-[11px] text-[var(--studio-text-strong)]"
              >
                {SCALES.filter((s) => s.id !== 'chromatic').map((s) => (
                  <option key={s.id} value={s.id}>
                    {lang === 'ar' ? s.nameAr : s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleTranspose}
                className="h-7 px-2.5 rounded studio-btn-primary text-[11px] font-semibold"
              >
                {lang === 'ar' ? 'تحويل' : 'Apply'}
              </button>
            </div>
          </div>

          {/* Suggested Scale/Maqam Chords Palette */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-[var(--studio-text-muted)]">
              {lang === 'ar' ? 'كوردات السلم (اضغط للمعاينة والإدراج):' : 'Scale Chords (Click to Audition & Insert):'}
            </span>
            {suggestedChords.map((ch) => (
              <button
                key={ch.roman + ch.symbol}
                type="button"
                onClick={() => {
                  if (activeTrack) {
                    ch.pitches.forEach((p) => audioEngine.previewNote(activeTrack, p, 95, 0.55));
                  }
                  const startBeat = notes.length
                    ? Math.min(totalBeats - 1, Math.max(...notes.map((n) => n.startBeat + n.durationBeats)))
                    : 0;
                  const inserted: MidiNote[] = ch.pitches.map((pitch, idx) => ({
                    id: `ch-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
                    pitch,
                    startBeat,
                    durationBeats: 2,
                    velocity: 92,
                  }));
                  onAppendNotes(inserted);
                }}
                className="h-7 px-2 rounded bg-[var(--studio-surface)] hover:bg-[var(--studio-teal-tint)] border border-[var(--studio-border)] text-[11px] font-mono text-[var(--studio-teal-text)]"
              >
                {ch.roman} · {ch.symbol}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
