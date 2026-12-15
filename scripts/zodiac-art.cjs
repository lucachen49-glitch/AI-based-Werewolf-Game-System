'use strict';
// Explicit, single-submission production through the game's configured image provider.
const fs = require('node:fs/promises'),
  path = require('node:path'),
  { createHash } = require('node:crypto');
const { createImageConfigStore } = require('../image-config.cjs'),
  { createImageProvider } = require('../image-provider.cjs');
const { run } = require('../video-media.cjs');
const base = path.resolve(__dirname, '../output/imagegen/zodiac-show'),
  out = path.resolve(__dirname, '../assets/zodiac');
const designs = {
  aries:
    'Aries woman, 25. Scarlet high ponytail, long lively flyaways, golden curved ram-horn ear cuffs (jewelry only), sporty vermilion cropped racing jacket with white stripes over a black top. Defiant open grin, blazing amber eyes. Coral scarlet background.',
  taurus:
    'Taurus man, 29. Broad powerful jaw, warm tan complexion, muscular stocky shoulders, short neat espresso buzz cut, slit eyebrow, chunky golden hoop in ear, forest green urban workwear jacket with tiny bull lapel, ivory tee. Mildly amused, unflappable. Rich emerald background.',
  gemini:
    'Gemini man, 24. Dramatic black and platinum split-color hair parted in the middle, double chain ear cuffs, oversize acid yellow zip-up hoodie over black shirt. Cheeky lopsided smirk and one raised brow. Yellow and ochre background.',
  cancer:
    'Cancer woman, 25. Fluffy short chestnut curls, round kind face with freckles, crescent gold hairclip, soft peach oversized cable knit cardigan over a white tee. Endearing warm smile. Warm salmon pink background.',
  leo: 'Leo man, 28. Voluminous golden swept-back mane, dark brows and stubble on strong chin. Confident dazzling smile. Copper gold varsity jacket with stylized lion crest on shoulder, open over black tee. Fiery amber background.',
  virgo:
    'Virgo woman, 27. Precise blue-black chin-length bob with blunt straight bangs, slim round silver spectacles, tiny ear studs, crisp white collar under teal modern tailored jacket. Cool skeptical raised brow. Mint teal background.',
  libra:
    'Libra man, 28. Neatly waved ash-blond side part, long elegant face, fine hanging balance scale brooch on sharp champagne blazer, dark turtleneck, diplomat with enigmatic slight smile. Cornflower blue background.',
  scorpio:
    'Scorpio woman, 27. Waist length straight dark purple hair swept over one shoulder, sharp violet eyes, metallic scorpion tail drop earrings, plum leather jacket and choker. Knowing cold half-smile. Deep orchid purple background.',
  sagittarius:
    'Sagittarius man, 23. Tangerine orange short spiky hair with dark undercut, cheek bandage, blue sporty windbreaker with orange arrow motif, big carefree toothy laugh. Blue sky background.',
  capricorn:
    'Capricorn woman, 30. Black hair in high elegant tight bun, stray curled sideburns, gold angular earrings, expensive dark green business suit with goat-horn-shaped gold brooch and silk blouse. Serious cool deadpan expression. Jade green background.',
  aquarius:
    'Aquarius man, 25. Electric cobalt blue tousled hair, clear futuristic headphone cups on ears, silver reflective techwear jacket and cobalt collar. Quizzical mischievous side glance. Vivid cyan blue background.',
  pisces:
    'Pisces woman, 24. Long fluffy candy pink and lilac waves, paired silver fish clips near temple, lilac iridescent bomber jacket with pearl details. Dreamy amused smile, big glistening indigo eyes. Periwinkle pink background.',
};
const template =
  'A production expression sheet with EXACTLY TWO perfectly equal portrait panels SIDE BY SIDE, each occupying HALF of the landscape canvas edge to edge. The SAME original adult Chinese character appears twice in exactly the same pose and framing. Left half has OPEN eyes and expressive face. Right half has both eyes gently CLOSED and mouth softly shut for sleeping. The heads are centered at 25% and 75% width respectively. No border, divider, captions, UI, writing, words, numbers, watermark, logos, or extra figures. Both views from mid-chest up with a little margin above the entire hairstyle, face large, eye line 40% down from top, near frontal 3/4 angle looking at camera, hands off screen. Trendy Chinese manhua reality show cast, expressive appealing adult faces, premium graphic novel cover illustration, bold tapered navy ink contours, geometric cel shadows, luminous hair highlights, beautiful rich colors, subtle halftone printing, cool violet rim light. Each half has an identical simple flat vibrant pop background with a few understated diagonal halftone speed lines and tiny star sparks, no scenery. ';
const hash = (b) => createHash('sha256').update(b).digest('hex');
const inputs = Object.keys(designs).concat('stage');
async function generate(id) {
  const root = path.join(base, id);
  await fs.mkdir(root, { recursive: true });
  const config = createImageConfigStore(),
    info = await config.status();
  if (!info.configured) throw Error('Missing configured image service');
  const references = ['aries', 'taurus', 'stage'].includes(id)
    ? []
    : [await fs.readFile(path.join(base, 'aries', 'source.png'))];
  const prompt =
    id === 'stage'
      ? 'Wide cinematic anime environment, background plate for an original mystery reality game show. Beautiful empty midnight violet planetarium circular television studio. Deep midnight blue and indigo architectural proscenium with subtle cyan and lavender edge lights, a huge gold astrolabe tilted around a glowing blue eclipsed moon, pinprick stars and fine silver constellation lines, glossy stepped stage reflecting the light. Layered theatrical illustration, dramatic depth and hand inked graphic novel shadows. Symmetrical wide view, dark readable negative space at center. No people, letters, signage, chairs, UI or text.'
      : template +
        (references.length
          ? 'Reference is ONLY for art style, lighting and panel proportions. Replace the character, silhouette, face, clothes, hair, mood and background completely. '
          : '') +
        designs[id];
  const state = {
    id,
    model: info.model,
    prompt,
    size: '1536x1024',
    references: references.map(hash),
    started: new Date(),
    status: 'submitting',
  };
  const status = path.join(root, 'request.json');
  try {
    await fs.writeFile(status, JSON.stringify(state, null, 2), { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') {
      console.log(id, 'already requested');
      return;
    }
    throw e;
  }
  console.log(id, 'submitting');
  try {
    const data = await createImageProvider({ config }).generate({
      mode: references.length ? 'edit' : 'generation',
      references,
      prompt,
      size: state.size,
    });
    await fs.writeFile(path.join(root, 'source.png'), data, { flag: 'wx' });
    Object.assign(state, { status: 'done', sha256: hash(data), completed: new Date() });
  } catch (e) {
    state.status = e.code === 'IMAGE_REJECTED' ? 'rejected' : 'unknown';
    state.error = e.code || 'save failed';
    console.error(id, e.message);
    process.exitCode = 1;
  }
  await fs.writeFile(status, JSON.stringify(state, null, 2));
  console.log(id, state.status);
  return state.status;
}
async function pack(ids) {
  await fs.mkdir(out, { recursive: true });
  const manifest = {};
  for (const id of ids) {
    const root = path.join(base, id),
      src = path.join(root, 'source.png');
    const request = JSON.parse(
      await fs.readFile(path.join(root, 'fallback.json')).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
        return fs.readFile(path.join(root, 'request.json'));
      }),
    );
    if (request.status !== 'done' || hash(await fs.readFile(src)) !== request.sha256)
      throw Error(id + ' missing source');
    const files =
      id === 'stage'
        ? { '': 'scale=1536:1024' }
        : {
            '': 'crop=iw/2-8:ih:4:0,scale=756:1008',
            '-closed': 'crop=iw/2-8:ih:iw/2+4:0,scale=756:1008',
            '-thumb': 'crop=iw/2-8:iw/2-8:4:ih*0.045,scale=256:256',
          };
    const outputs = {};
    for (const [suffix, filter] of Object.entries(files)) {
      const file = id + suffix + '.webp';
      await run(['-y', '-i', src, '-vf', filter, '-q:v', '92', path.join(out, file)]);
      outputs[file] = hash(await fs.readFile(path.join(out, file)));
    }
    manifest[id] = { ...request, outputs };
  }
  if (ids.length === inputs.length)
    await fs.writeFile(path.join(out, 'art.json'), JSON.stringify(manifest, null, 2) + '\n');
}
(async () => {
  const [action, ...ids] = process.argv.slice(2);
  if (ids.some((id) => !inputs.includes(id))) throw Error('Invalid asset');
  if (action === 'pack') return pack(ids.length ? ids : inputs);
  if (action !== 'request' || !ids.length) throw Error('Expected request <ids> or pack');
  const pending = ids.slice();
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      while (pending.length) {
        const id = pending.shift();
        const status = await generate(id);
        if (status && status !== 'done') pending.length = 0;
      }
    }),
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
