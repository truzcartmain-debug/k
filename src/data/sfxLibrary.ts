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
  {
    id: 'apple-pay',
    label: 'Apple Pay Chime',
    vibe: 'Clean transaction ding, money win, paid/verified moment',
    url: '/assets/aistudio/applepay_44425ec6.mp3',
    defaultFlash: 'green',
  },
  {
    id: 'ding-bright',
    label: 'Ding Bell (Bright)',
    vibe: 'Lightbulb idea moment, clean point scored, crisp confirmation',
    url: '/assets/aistudio/ding-sound-effect_2_bf9c08a6.mp3',
    defaultFlash: 'green',
  },
  {
    id: 'explosion',
    label: 'Explosion',
    vibe: 'Massive comedic boom, mind-blown moment, chaotic wipeout',
    url: '/assets/aistudio/capcut-explosion-sound_59cf38ab.mp3',
    defaultFlash: 'red',
  },
  {
    id: 'gunshot',
    label: 'Gunshot Impact',
    vibe: 'Savage roast hit, instant knockout punchline, sharp shot',
    url: '/assets/aistudio/gunshot-meme_e8274159.mp3',
    defaultFlash: 'red',
  },
  {
    id: 'wrong-buzzer',
    label: 'Wrong Buzzer',
    vibe: 'Incorrect take, game show buzzer fail, debunked claim',
    url: '/assets/aistudio/wrong-answer-sound-effect_d8655fbe.mp3',
    defaultFlash: 'red',
  },
  {
    id: 'sicko-mode',
    label: 'Sicko Mode',
    vibe: 'Menacing dark synth drop, cold entrance, plot twist aura',
    url: '/assets/aistudio/the-beginning-of-sicko-mode-sound-effect-for-memes_xAcUeuI_6315e210.mp3',
  },
  {
    id: 'undertaker-bell',
    label: 'Undertaker Bell',
    vibe: 'Deadly ominous warning, someone is cooked, boss entrance',
    url: '/assets/aistudio/undertakers-bell_2UwFCIe_1c45d5f1.mp3',
  },
  {
    id: 'among-us-reveal',
    label: 'Among Us Reveal',
    vibe: 'Sus betrayal reveal, plot twist accusation, dramatic sting',
    url: '/assets/aistudio/among-us-role-reveal-sound_2a1a36e0.mp3',
  },
  {
    id: 'suspense-riser',
    label: 'Suspense Riser',
    vibe: 'Tension buildup, dramatic countdown, high-stakes reveal',
    url: '/assets/aistudio/cinemaitc-suspense-riser_99e11064.mp3',
  },
  {
    id: 'dexter-suspense',
    label: 'Dexter Realization',
    vibe: 'Creepy plot-twist realization, suspicious glare, dark secret',
    url: '/assets/aistudio/dexter-meme_4a716f2a.mp3',
  },
  {
    id: 'get-out',
    label: 'GET OUT!',
    vibe: 'Instant kick-out, atrocious take, abrupt comedic interruption',
    url: '/assets/aistudio/tuco-get-out_6142bc0b.mp3',
  },
  {
    id: 'huh-cat',
    label: 'Huh? (Cat)',
    vibe: 'Confused what-did-you-say moment, baffled reaction, skeptical pause',
    url: '/assets/aistudio/huh-cat-meme_f260f5ec.mp3',
  },
  {
    id: 'cat-laugh',
    label: 'Cat Laugh',
    vibe: 'Mocking laugh, mischievous troll, funny fail reaction',
    url: '/assets/aistudio/cat-laugh-meme-1_ddb7d4b5.mp3',
  },
  {
    id: 'anime-wow',
    label: 'Anime Wow',
    vibe: 'Amazed reaction, sparkly impressiveness, mind-blown praise',
    url: '/assets/aistudio/anime-wow-sound-effect_5118c619.mp3',
  },
  {
    id: 'oh-my-gah',
    label: 'Oh My Gah!',
    vibe: 'Comedic anime shock, adorable surprise, sudden plot twist',
    url: '/assets/aistudio/oh-my-gah-osaka-no-background-music_12fd58af.mp3',
  },
  {
    id: 'screaming-chicken',
    label: 'Screaming Chicken',
    vibe: 'Unhinged panic scream, chaotic yelling, pure distress meme',
    url: '/assets/aistudio/chicken-on-tree-screaming_419e073e.mp3',
  },
  {
    id: 'ack-scream',
    label: 'Ack Scream',
    vibe: 'Sharp startled yelp, sudden pain or shock reaction',
    url: '/assets/aistudio/ack_6247b97b.mp3',
  },
  {
    id: 'duck-squeak',
    label: 'Duck Squeak',
    vibe: 'Silly bonk, playful censored bleep, lighthearted fail',
    url: '/assets/aistudio/duck-toy-sound_bcbc2386.mp3',
  },
  {
    id: 'awkward-moment',
    label: 'Awkward Moment',
    vibe: 'Dead silence after bad joke, cringe pause, uncomfortable beat',
    url: '/assets/aistudio/awkward-moment_f91ef5f8.mp3',
  },
  {
    id: 'heavenly-choir',
    label: 'Heavenly Choir',
    vibe: 'Angelic choir reveal, divine save, glorious clutch, wholesome glow',
    url: '/assets/aistudio/heavenly-music-meme-mp3_31dd5075.mp3',
  },
  {
    id: 'spiderman-meme',
    label: 'Spiderman Sax',
    vibe: 'Smooth chill meme groove, caught red-handed, funny confrontation',
    url: '/assets/aistudio/spiderman-meme-song_a029a61b.mp3',
  },
  {
    id: 'romance-swell',
    label: 'Romance Swell',
    vibe: 'Dramatic love/friendship moment, wholesome slow-mo, ironic romance',
    url: '/assets/aistudio/romanceeeeeeeeeeeeee_9c73d5f1.mp3',
  },
];

export const SFX_BY_ID: Record<SfxId, SfxAsset> = SFX_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SfxId, SfxAsset>
);
