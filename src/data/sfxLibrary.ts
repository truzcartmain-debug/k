import { SfxId } from '../types';

export interface SfxAsset {
  id: SfxId;
  label: string;
  vibe: string;
  url: string;
  defaultFlash?: 'green' | 'red';
}

export const SFX_CATALOG: SfxAsset[] = [
  {
    id: 'ding',
    label: 'Ding (Green Flash)',
    vibe: 'Correct answer, win, clean W, green flash trigger',
    url: '/assets/aistudio/ding-sound-effect.mp3',
    defaultFlash: 'green',
  },
  {
    id: 'boom',
    label: 'Boom (Red Flash)',
    vibe: 'Heavy sub-bass drop, L moment, red flash impact',
    url: '/assets/aistudio/boom-sound-effect.mp3',
    defaultFlash: 'red',
  },
  {
    id: 'bone-crack',
    label: 'Crack (Red Flash)',
    vibe: 'Hard hit, oof impact, bone crack red flash',
    url: '/assets/aistudio/bone-crack__1__9b3ba8bb.mp3',
    defaultFlash: 'red',
  },
  {
    id: 'core',
    label: 'Core (Red Flash)',
    vibe: 'Deep core impact hit, dark glitch drop, red flash',
    url: '/assets/aistudio/core-sound-effect.mp3',
    defaultFlash: 'red',
  },
  {
    id: 'shocked',
    label: 'Shocked Boom',
    vibe: 'Plot twist, dramatic claim, sudden realization',
    url: '/assets/aistudio/shocked-sound-effect_65dee4c5.mp3',
  },
  {
    id: 'metal-gear-alert',
    label: 'Alert (!)',
    vibe: 'Spotted danger, wait-what moment, sudden reveal',
    url: '/assets/aistudio/metal-gear-alert-sound-effect_XKoHReZ_a9b37689.mp3',
  },
  {
    id: 'bruh',
    label: 'Bruh',
    vibe: 'Deadpan fail, silly mistake, awkward pause',
    url: '/assets/aistudio/bruh-sound-effect_WstdzdM_6a04c344.mp3',
  },
  {
    id: 'faaah',
    label: 'Faaah Scream',
    vibe: 'Rage reaction, panic, chaotic fail',
    url: '/assets/aistudio/faaah__1__c8b03ff0.mp3',
  },
  {
    id: 'rizz',
    label: 'Rizz',
    vibe: 'Smooth comeback, confident flex, clutch play',
    url: '/assets/aistudio/rizz-sound-effect__1__dbbde7a7.mp3',
  },
  {
    id: 'camera-flash',
    label: 'Camera Flash',
    vibe: 'Freeze-frame, caught in 4K, busted snapshot',
    url: '/assets/aistudio/camera-flash-sound-effect_58f18e86.mp3',
  },
  {
    id: 'lego-die',
    label: 'Lego Break',
    vibe: 'Knocked out, instant defeat, comedic crash',
    url: '/assets/aistudio/lego-die_52863c02.mp3',
  },
  {
    id: 'spongebob-fail',
    label: 'Fail Trombone',
    vibe: 'Wasted / sad womp-womp, anticlimactic loss',
    url: '/assets/aistudio/spongebob-fail__1__7a21ade9.mp3',
  },
  {
    id: 'dry-fart',
    label: 'Dry Fart',
    vibe: 'Comedic punchline, awkward silence breaker',
    url: '/assets/aistudio/dry-fart__1__11c2bbd0.mp3',
  },
  {
    id: 'anime-ahh',
    label: 'Anime Ahh',
    vibe: 'Exaggerated meme reaction, goofy surprise',
    url: '/assets/aistudio/anime-ahh_059c7e7e.mp3',
  },
];

export const SFX_BY_ID: Record<SfxId, SfxAsset> = SFX_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SfxId, SfxAsset>
);
