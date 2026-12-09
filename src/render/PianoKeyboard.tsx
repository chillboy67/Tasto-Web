import { useLayoutEffect, useMemo, useRef } from 'react';
import { keyLabel, noteLabel, type ActiveVoiceRecord, type KeyBinding, type KeyboardLayoutId } from '@/input';
import type { ScoreModel, ScoreNote } from '@/score';

interface KeyGeometry { midi: number; black: boolean; left: number; width: number }
interface KeyboardProps {
  keys: KeyGeometry[];
  base: number;
  bindings: KeyBinding[];
  score?: ScoreModel;
  targets: ScoreNote[];
  pressed: number[];
  voices: ActiveVoiceRecord[];
  sounding: number[];
  disabled: boolean;
  showNoteNames?: boolean;
  showKeyLabels?: boolean;
  keyboardLayout?: KeyboardLayoutId;
  detectedLayoutMap?: ReadonlyMap<string, string> | null;
  onPress: (id: number, midi: number) => void;
  onRelease: (id: number) => void;
}
const blackHeight = 0.63;

export function PianoKeyboard({
  keys,
  base,
  bindings,
  score,
  targets,
  pressed,
  voices,
  sounding,
  disabled,
  showNoteNames = true,
  showKeyLabels = true,
  keyboardLayout = 'qwerty',
  detectedLayoutMap = null,
  onPress,
  onRelease,
}: KeyboardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const repaint = useRef<() => void>(() => {});
  const faces = useMemo(() => {
    const used = new Set(score?.notes.map(note => note.midi));
    return keys.map(key => {
      const shortcuts = bindings.filter(item => base + item.semitoneOffset === key.midi).map(item => {
        const keyText = keyLabel(item.code, keyboardLayout, detectedLayoutMap);
        return {
          ...item,
          keyText,
          label: `${item.hand === 'left' ? '左 ' : item.hand === 'right' ? '右 ' : ''}${keyText}`,
          compactLabel: `${item.hand === 'left' ? '左' : item.hand === 'right' ? '右' : ''}${keyText}`,
        };
      });
      return { ...key, name: noteLabel(key.midi), shortcuts, used: score ? used.has(key.midi) : undefined };
    });
  }, [base, bindings, detectedLayoutMap, keyboardLayout, keys, score]);

  useLayoutEffect(() => {
    function draw() {
      const surface = canvas.current;
      if (!surface) return;
      const { width, height } = surface.getBoundingClientRect();
      if (!width || !height) return;
      const dpr = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      if (surface.width !== pixelWidth) surface.width = pixelWidth;
      if (surface.height !== pixelHeight) surface.height = pixelHeight;
      const ctx = surface.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.textAlign = 'center';
      const style = getComputedStyle(surface);
      const gold = style.getPropertyValue('--gold').trim() || '#DFC793';
      const heldColor = style.getPropertyValue('--key-pressed').trim() || style.getPropertyValue('--right-note').trim();
      const onKeyPressed = style.getPropertyValue('--on-key-pressed').trim() || '#16181B';
      const playbackColor = style.getPropertyValue('--left-note').trim() || '#B2B9C5';
      const onNote = style.getPropertyValue('--on-note').trim() || '#181A1E';
      const leftHand = style.getPropertyValue('--left-hand').trim() || '#B9C0CB';
      const rightHand = style.getPropertyValue('--right-hand').trim() || '#E3DEC9';
      const accent = style.getPropertyValue('--accent').trim() || '#DDD7C8';
      const dark = document.documentElement.dataset.theme === 'dark';
      for (const black of [false, true]) {
        for (const face of faces) {
          if (face.black !== black) continue;
          const x = face.left * width / 100;
          const w = face.width * width / 100;
          const h = height * (black ? blackHeight : 1);
          const held = pressed.includes(face.midi);
          const playing = sounding.includes(face.midi);
          const fill = ctx.createLinearGradient(x, 0, x + (black ? w : 0), h);
          fill.addColorStop(0, black ? '#3b433d' : dark ? '#c8cabe' : '#dedfd4');
          fill.addColorStop(0.23, black ? '#303832' : dark ? '#e0e1d6' : '#faf9f2');
          fill.addColorStop(1, black ? '#172019' : dark ? '#cecec0' : '#ecebe2');
          ctx.fillStyle = held ? heldColor : playing ? playbackColor : fill;
          ctx.fillRect(x, 0, w, h);
          ctx.strokeStyle = black ? '#172019' : '#afb4a9';
          ctx.strokeRect(x + 0.5, -0.5, w - 1, h);
          ctx.fillStyle = held ? accent : black ? '#121913' : '#bfc2b7';
          ctx.fillRect(x, h - (black ? 5 : 3), w, black ? 5 : 3);
          if (targets.some(note => note.midi === face.midi)) {
            ctx.fillStyle = gold;
            ctx.fillRect(x + 1, h - 8, w - 2, 4);
          }
          const activeVoices = voices.filter(voice => voice.midi === face.midi);
          const spacing = Math.min(10, (w - 2) / Math.max(1, activeVoices.length));
          activeVoices.forEach((voice, index) => {
            const markerX = x + w / 2 + (index - (activeVoices.length - 1) / 2) * spacing;
            ctx.beginPath();
            ctx.arc(markerX, h - 3.5, Math.min(2.5, spacing * 0.4), 0, Math.PI * 2);
            ctx.fillStyle = voice.hand === 'left' ? leftHand : voice.hand === 'right' ? rightHand : accent;
            ctx.fill();
            ctx.strokeStyle = '#181A1E';
            ctx.stroke();
          });
          const center = x + w / 2;
          const noteFontSize = black
            ? Math.max(7, Math.min(9, Math.floor(w * 0.44)))
            : Math.max(8, Math.min(10, Math.floor(w * 0.34)));
          const keyFontSize = black
            ? Math.max(8, Math.min(10, Math.floor(w * 0.52)))
            : Math.max(8, Math.min(11, Math.floor(w * 0.38)));
          const textMaxWidth = Math.max(1, w - 2);
          if (showNoteNames) {
            ctx.fillStyle = held ? onKeyPressed : playing ? onNote : black ? '#f3f3e9' : '#29372d';
            ctx.font = `${noteFontSize}px ${style.fontFamily}`;
            ctx.fillText(face.name, center, h - (black ? 10 : 11), textMaxWidth);
          }
          if (showKeyLabels) {
            ctx.font = `600 ${keyFontSize}px ${style.fontFamily}`;
            const lineStep = Math.max(9, keyFontSize + 2);
            const shortcutBaseY = showNoteNames ? h - (black ? 22 : 24) : h - (black ? 11 : 13);
            face.shortcuts.forEach((shortcut, index) => {
              const displayLabel = black
                ? w < 24
                  ? shortcut.keyText
                  : shortcut.compactLabel
                : w < 32
                  ? shortcut.compactLabel
                  : shortcut.label;
              if (black && !held && !playing) {
                ctx.fillStyle =
                  shortcut.hand === 'left' ? leftHand : shortcut.hand === 'right' ? rightHand : '#f3f3e9';
              } else {
                ctx.fillStyle = held ? onKeyPressed : playing ? onNote : '#29372d';
              }
              ctx.fillText(displayLabel, center, shortcutBaseY - index * lineStep, textMaxWidth);
            });
          }
        }
      }
    }
    repaint.current = draw;
    draw();
  }, [faces, pressed, voices, sounding, targets, showNoteNames, showKeyLabels]);

  useLayoutEffect(() => {
    const draw = () => repaint.current();
    const resize = new ResizeObserver(draw);
    resize.observe(canvas.current!);
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-mood'] });
    let resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    function updateResolution() {
      resolution.removeEventListener('change', updateResolution);
      resolution = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      resolution.addEventListener('change', updateResolution);
      draw();
    }
    resolution.addEventListener('change', updateResolution);
    return () => { resize.disconnect(); theme.disconnect(); resolution.removeEventListener('change', updateResolution); };
  }, []);

  return <div className="piano-keyboard">
    <canvas ref={canvas} aria-hidden="true" />
    {faces.map(face => {
      const held = pressed.includes(face.midi);
      const target = targets.some(note => note.midi === face.midi);
      const playing = sounding.includes(face.midi);
      const hint = face.shortcuts.map(shortcut => shortcut.label).join(' / ');
      return <button key={face.midi} type="button" tabIndex={-1} disabled={disabled}
        aria-label={hint ? `${face.name} · ${hint}` : face.name} aria-pressed={held}
        data-midi={face.midi} data-code={face.shortcuts[0]?.code} data-used={face.used} data-target={target} data-sounding={playing}
        className={`piano-key ${face.black ? 'black' : 'white'}${held ? ' pressed' : ''}${target ? ' target' : ''}${playing ? ' sounding' : ''}`}
        style={{ left: `${face.left}%`, width: `${face.width}%`, height: `${face.black ? blackHeight * 100 : 100}%` }}
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          onPress(event.pointerId, face.midi);
        }}
        onPointerUp={event => onRelease(event.pointerId)} onPointerCancel={event => onRelease(event.pointerId)}
        onLostPointerCapture={event => onRelease(event.pointerId)}>
        <span className="piano-shortcuts">{face.shortcuts.map(shortcut => <span key={shortcut.code} data-hand={shortcut.hand} data-code={shortcut.code}>{shortcut.label}</span>)}</span><small>{face.name}</small>
      </button>;
    })}
  </div>;
}
