import type { ActiveVoiceRecord, KeyBinding, KeyboardLayoutId } from './index';
import { keyLabel, noteLabel } from './index';
import type { ScoreNote } from '@/score';

const rows = [
  ['Backquote', ...'1234567890'.split('').map(key => `Digit${key}`), 'Minus', 'Equal'],
  [...'QWERTYUIOP'.split('').map(key => `Key${key}`), 'BracketLeft', 'BracketRight', 'Backslash'],
  [...'ASDFGHJKL'.split('').map(key => `Key${key}`), 'Semicolon', 'Quote'],
  [...'ZXCVBNM'.split('').map(key => `Key${key}`), 'Comma', 'Period', 'Slash'],
];
export function PhysicalKeymap({
  bindings,
  base,
  targets,
  voices,
  keyboardLayout = 'qwerty',
  detectedLayoutMap = null,
}: {
  bindings: KeyBinding[];
  base: number;
  targets: ScoreNote[];
  voices: ActiveVoiceRecord[];
  keyboardLayout?: KeyboardLayoutId;
  detectedLayoutMap?: ReadonlyMap<string, string> | null;
}) {
  return <div className="physical-keymap" aria-label="左右手电脑键盘分区" data-keyboard-layout={keyboardLayout}>
    {(['left', 'right'] as const).map(hand => <div className="physical-hand" key={hand} data-hand={hand}>
      <span className="physical-hand-label">{hand === 'left' ? '左手' : '右手'}</span>
      {rows.map((row, index) => <div className="physical-key-row" key={index}>{row.filter(code => bindings.some(binding => binding.code === code && binding.hand === hand)).map(code => {
        const binding = bindings.find(binding => binding.code === code)!;
        const midi = base + binding.semitoneOffset;
        const target = targets.some(note => note.hand === hand && note.midi === midi);
        return <kbd key={code} data-code={code} title={noteLabel(midi)} className={`${target ? 'is-target' : ''} ${voices.some(voice => voice.midi === midi && voice.hand === hand) ? 'is-held' : ''}`}>{keyLabel(code, keyboardLayout, detectedLayoutMap)}</kbd>;
      })}</div>)}
    </div>)}
  </div>;
}
