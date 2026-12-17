// What happens in the promotional video: three friends meet before a game night. Everything below is said into a real call and translated live.
import type { Lang } from '../src/shared/langs.ts';

export interface Person {
  id: string;
  name: string;
  lang: Lang;
  hue: number;
  /** comfortable pitch of the character in Hz, every language */ pitch: [number, number];
  /** a voice of demo/friends.json, or none: one is made */ from?: string;
  /** what they use: the desktop app with models, the desktop app without, or a phone browser */ on:
    'provider' | 'desktop' | 'phone';
  /** which of the generated characters (ui/face.tsx) */ face: number;
}
export const PEOPLE: Person[] = [
  { id: 'lin', name: '小林', lang: 'zh', hue: 22, face: 14, pitch: [100, 165], on: 'provider' },
  { id: 'haruto', name: 'はると', lang: 'ja', hue: 165, face: 33, pitch: [95, 170], from: 'haruto', on: 'desktop' },
  { id: 'jiwoo', name: '지우', lang: 'ko', hue: 280, face: 47, pitch: [95, 180], from: 'jiwoo', on: 'phone' },
];
export interface Line {
  who: string;
  text: string;
  /** how it is pronounced, when the written form has names in another script */ said?: string;
  /** what it means, for the English captions of the video */ en: string;
}
export const LINES: Line[] = [
  {
    who: 'lin',
    text: '晚上好！今晚九点一起打游戏，人到齐了吗？',
    en: 'Evening! Gaming together at nine tonight. Is everyone here?',
  },
  {
    who: 'haruto',
    text: 'もちろん行くよ！でも新しいマップは、まだやったことないんだ。',
    en: "Sure, I'm coming! But I haven't played the new map yet.",
  },
  {
    who: 'lin',
    text: '没关系，我带你。我还叫了一个韩国朋友。',
    en: "No problem, I'll show you. I invited a Korean friend too.",
  },
  {
    who: 'jiwoo',
    text: '안녕하세요! 링크 하나로 바로 들어왔어요. 저도 같이 해도 될까요?',
    en: 'Hi! I got straight in with one link. Can I play too?',
  },
  {
    who: 'haruto',
    text: 'もちろん！三人いれば絶対勝てるね。',
    en: "Of course! With three of us, we'll definitely win.",
  },
  { who: 'lin', text: '好，一会儿见！', en: 'Great, see you in a bit!' },
];
/** typed into the voice channel's conversation at the end */
export const TYPED = {
  who: 'lin',
  text: '新地图攻略：开局先去北边的塔拿装备。',
  en: 'New map tip: grab gear at the north tower first.',
};
export const GROUP = { name: '周五开黑', channel: '游戏之夜' };
