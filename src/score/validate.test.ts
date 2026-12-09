import { describe, expect, it } from 'vitest';
import { parseScore, type ScoreModel } from './index';

// 一拍弱起接一个 3/4 小节，含变速、双手同时演奏、休止和同键重新起音。
function fixture(): ScoreModel {
  const right = { hand: 'right', staff: 'treble', voice: 1, velocity: 80 } as const;
  const left = { hand: 'left', staff: 'bass', voice: 1 } as const;
  return {
    schemaVersion: 1, id: 'fixture', title: '校验用例', artist: '测试',
    contentStatus: 'candidate', provenanceFile: 'fixture.json', ppq: 120,
    durationTick: 480, measureStarts: [0, 120], style: { mood: 'minimal', motif: 'none' },
    keySignatures: [{ tick: 0, tonic: 'C', mode: 'major' }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }, { tick: 120, numerator: 3, denominator: 4 }],
    tempoMap: [{ tick: 0, bpm: 72 }, { tick: 240, bpm: 90 }],
    notes: [
      { ...right, noteId: 'a', midi: 60, spelledPitch: 'C4', startTick: 0, durationTick: 120 },
      { ...right, noteId: 'b', midi: 60, spelledPitch: 'C4', startTick: 120, durationTick: 360, chordId: 'c' },
      { ...right, noteId: 'd', midi: 63, spelledPitch: 'Eb4', startTick: 120, durationTick: 360, chordId: 'c' },
      { ...left, noteId: 'e', midi: 48, spelledPitch: 'C3', startTick: 120, durationTick: 360, velocity: 60 },
    ],
    rests: [{ ...left, restId: 'r', startTick: 0, durationTick: 120 }],
    clips: [{ id: 'clip', title: '末小节', sourceScoreId: 'fixture', startMeasure: 2, endMeasure: 2, startTick: 120, endTick: 480 }],
    pedalEvents: [{ tick: 120, value: 127 }, { tick: 480, value: 0 }],
  };
}

describe('统一谱面入口', () => {
  it('接受弱起、拍号与速度变化、双手复音、同声部和弦及相邻重复音', () => {
    const score = fixture();
    score.notes.reverse();
    expect(parseScore(score)).toEqual(score);
  });

  const invalid: [string, (score: ScoreModel) => void, RegExp][] = [
    ['缺失 tempo map', s => { Reflect.deleteProperty(s, 'tempoMap'); }, /tempoMap/],
    ['缺少音符时值', s => { Reflect.deleteProperty(s.notes[0], 'durationTick'); }, /durationTick/],
    ['缺少初始调号', s => { s.keySignatures[0].tick = 1; }, /keySignatures/],
    ['重复速度点', s => { s.tempoMap[1].tick = 0; }, /tempoMap/],
    ['全曲结束后变速', s => { s.tempoMap[1].tick = 481; }, /tempoMap/],
    ['无效速度', s => { s.tempoMap[1].bpm = 0; }, /bpm/],
    ['小节内部换拍号', s => { s.timeSignatures[1].tick++; }, /timeSignatures/],
    ['小节长度错误', s => { s.measureStarts.push(240); }, /measureStarts/],
    ['无效拍号分母', s => { s.timeSignatures[0].denominator = 3; }, /denominator/],
    ['空谱面', s => { s.notes = []; }, /notes/],
    ['音高越界', s => { s.notes[0].midi = 109; }, /midi/],
    ['记谱音高不符', s => { s.notes[0].spelledPitch = 'B#4'; }, /spelledPitch/],
    ['负起点', s => { s.notes[0].startTick = -1; }, /startTick/],
    ['非整数 tick', s => { s.notes[0].durationTick = 0.5; }, /durationTick/],
    ['超过全曲终点', s => { s.notes[3].durationTick++; }, /全曲范围/],
    ['重复事件标识', s => { s.rests[0].restId = 'a'; }, /ID 重复/],
    ['同键跨手重叠', s => { Object.assign(s.notes[3], { midi: 63, spelledPitch: 'Eb4' }); }, /时间重叠/],
    ['同声部不同音重叠', s => { Object.assign(s.notes[0], { midi: 67, spelledPitch: 'G4', durationTick: 121 }); }, /时间重叠/],
    ['休止与音符重叠', s => { s.rests[0].durationTick++; }, /时间重叠/],
    ['漏写中间休止', s => { s.rests[0].durationTick--; }, /空缺/],
    ['漏写起始休止', s => { s.rests = []; }, /空缺/],
    ['声部提前结束', s => { s.notes[3].durationTick--; }, /结尾/],
    ['延音续接越界', s => { s.notes[0].tieOffsetsTick = [120]; }, /tieOffsetsTick/],
    ['延音续接顺序错误', s => { s.notes[0].tieOffsetsTick = [80, 40]; }, /tieOffsetsTick/],
    ['和弦成员时值不同', s => { s.notes[2].durationTick--; }, /chordId/],
    ['和弦缺少成员', s => { s.notes.splice(2, 1); }, /chordId/],
    ['片段终点越界', s => { s.clips[0].endTick++; }, /片段起止/],
    ['空片段', s => { s.clips[0].startTick = 480; }, /片段起止/],
    ['片段小节越界', s => { s.clips[0].endMeasure = 3; }, /小节范围/],
    ['片段小节与 tick 不符', s => { s.clips[0].startTick--; }, /所标小节/],
    ['跨曲片段', s => { s.clips[0].sourceScoreId = 'another'; }, /sourceScoreId/],
    ['重复片段标识', s => { s.clips.push(s.clips[0]); }, /ID 重复/],
  ];
  it.each(invalid)('拒绝%s', (_name, mutate, message) => {
    const score = fixture();
    mutate(score);
    expect(() => parseScore(score)).toThrow(message);
  });
});
