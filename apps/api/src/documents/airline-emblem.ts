import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import type { DocumentFileDelivery } from './documents.service';

export async function airlineEmblem(
  file: DocumentFileDelivery,
  digest: string,
): Promise<DocumentFileDelivery> {
  if (
    !Object.hasOwn(frames, digest) ||
    file.mimeType !== 'image/png' ||
    file.sizeBytes > 5 * 1024 * 1024
  )
    return file;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of file.stream) {
    const bytes = Buffer.from(part as Uint8Array);
    size += bytes.length;
    if (size > file.sizeBytes) throw new Error('Invalid airline logo length');
    chunks.push(bytes);
  }
  if (size !== file.sizeBytes) throw new Error('Incomplete airline logo');
  const input = Buffer.concat(chunks);
  const frame = frames[createHash('sha256').update(input).digest('hex')];
  if (!frame) return { ...file, stream: Readable.from(input) };
  const output = await renderEmblem(input, frame);
  return { ...file, stream: Readable.from(output), sizeBytes: output.length };
}

export async function renderEmblem(
  input: Buffer,
  [w, h, left, top, right, bottom, outline]: Frame,
) {
  const width = right - left,
    height = bottom - top;
  const image = sharp(input, { limitInputPixels: w * h }).extract({
    left,
    top,
    width,
    height,
  });
  if (outline) {
    const points = outline
      .map(([x, y]) => [x - left, y - top].join(','))
      .join(' ');
    const mask = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><polygon points="${points}"/></svg>`,
    );
    image.composite([{ input: mask, blend: 'dest-in' }]);
  }
  return image.png().toBuffer();
}
// Only verified originals have known artwork bounds. A replacement must stay intact.
// Native width, height, left, top, right, bottom and optional outline for adjacent lettering.
type Frame = [
  number,
  number,
  number,
  number,
  number,
  number,
  [number, number][]?,
];
const frames: Record<string, Frame> = {
  // 2S
  '4923d20286805da3e35c068ce8e908e940a8d75b5be00a9b9aa329a7557cc814': [
    500, 195, 0, 0, 106, 195,
  ],
  // 8Q
  '6028175f4d5d9eb8f281f264fc10852dcec1fbd659c30f93f221f6da7efe9d36': [
    547, 365, 74, 125, 180, 240,
  ],
  // A9
  '329c6095c8b3d14ef0aafb81e5845fe4b0d05f2dceac266c1d332588a65ef4e2': [
    240, 240, 0, 0, 240, 240,
  ],
  // AF
  '52d9ebc885ea0fc6779d6ba9409129270b7b23ed54647aee339bd680a54a0f24': [
    554, 554, 136, 192, 418, 296,
  ],
  // AV
  '604d7ec9c33f45b67b7f0f72f7eae1a3bda911d3965d49b0ff3f5b29e6407389': [
    250,
    131,
    75,
    0,
    175,
    97,
    [
      [75, 0],
      [175, 0],
      [175, 45],
      [145, 97],
      [106, 97],
      [75, 46],
    ],
  ],
  // AZ
  '943569c9c0f9fdb89615dfac19d993a9277853a5b6e1c51b9157d193f3aa3ffc': [
    554, 554, 89, 131, 427, 423,
  ],
  // B9
  a095e7ca2f2bac90c11c99fca5f738bb9665f084a3479e6669fb402ffce1137c: [
    250, 229, 40, 0, 214, 175,
  ],
  // BA
  '7fff696a57c65eed4feb67bf8f19dd1bf5717851241a8759bcdc648405e12434': [
    547,
    365,
    309,
    142,
    489,
    200,
    [
      [309, 142],
      [489, 142],
      [489, 200],
      [405, 200],
      [405, 177],
      [309, 177],
    ],
  ],
  // BJ
  '60b63a2a79a7703d05b055c11cde36695f958bd9b530a42d28a2b58b2be11a9a': [
    439,
    198,
    49,
    67,
    147,
    129,
    [
      [49, 67],
      [147, 67],
      [147, 90],
      [137, 90],
      [127, 129],
      [49, 129],
    ],
  ],
  // EK
  d6a14fa1262963dc89cd89b36f67523778cc7d203ac7dbf3309f16f26ce6236c: [
    378,
    400,
    125,
    83,
    253,
    237,
    [
      [125, 83],
      [253, 83],
      [253, 237],
      [180, 237],
      [175, 226],
      [125, 226],
    ],
  ],
  // EP
  '22a5ccc229d48cde40787b6ecb5a39bd9943373e9c58e29bba9f6c807a221081': [
    467, 428, 45, 0, 426, 372,
  ],
  // EY
  '64d79e6b4bf93e8fa675480a41a52165195ba051d3289d235c44918db4500bce': [
    320,
    320,
    14,
    171,
    78,
    212,
    [
      [14, 171],
      [62, 171],
      [58, 181],
      [78, 181],
      [78, 212],
      [14, 212],
    ],
  ],
  // FG
  '4b1b72f363c0aba709ec04d4ab5021ea27c8bb7defd0a19c7cc3f9763a24e02e': [
    185, 185, 34, 44, 152, 111,
  ],
  // FH
  '8e1a640a0597a48dd9d2871833a7fa5bf93286beb14025453f14dc61fe790d15': [
    447, 447, 148, 98, 299, 231,
  ],
  // GF
  b6e6bb1d28057ffef15b2c9003524b6f031409a6a21867c224bd11254d59f75f: [
    600, 600, 381, 182, 580, 411,
  ],
  // HH
  af772b93783c40407ee5f39a347f349fb0742ba1460cc841f3383a1ffd5b8af8: [
    376, 531, 17, 53, 355, 278,
  ],
  // I3
  '036f4b6d6f4ccbfdddcfbb55d8b5b87565da10366718e6fc5dd4be8d4c5e72b4': [
    554, 554, 197, 131, 362, 290,
  ],
  // IR
  d437d3c252f50f696dc980a69c394e6a6667092bfc5be455b464dbb08a764748: [
    344, 290, 0, 0, 344, 290,
  ],
  // IS
  e023b4df4bd70515c740d086bc90942f2c4a1add3e085e117a3db5162df236c4: [
    554, 554, 183, 114, 352, 321,
  ],
  // J2
  '7a2519a6b49e44d977481a0a194cd95fb66adadca0057331990e410483730219': [
    670, 457, 272, 29, 449, 222,
  ],
  // JI
  '967ad28c53eae485d17de5d8cdb0b2e83eee5626739208547184b19f8a6a4fbb': [
    447, 447, 68, 168, 186, 281,
  ],
  // KL
  '45c7e54a2a08b0712beb9c4a39b9da005da4064104f971f0b0b4a8427b286884': [
    654, 468, 236, 128, 414, 243,
  ],
  // KU
  '5c26f338fa7faf25832e5c1fe392bf2863657f8ae050fc0617477614df3f8e3f': [
    738, 414, 56, 147, 352, 278,
  ],
  // LH
  '3511d06f0616c33199adc862b83985de738b5a67b66b40f7b564853a4946a741': [
    547, 561, 64, 130, 483, 553,
  ],
  // N4
  '761412ff1892064a68f100319e19dd2af734341cfdc92cf7b7de9c507555406d': [
    248, 156, 6, 59, 139, 98,
  ],
  // OS
  e30085177aa3ed8de8ffea23ff151995d6b1136feb628d31490df01a4dfac199: [
    447, 447, 76, 143, 371, 302,
  ],
  // PC
  a9f2e58d323b1e94fb3bb0bdedfc36932334a2e9109a12b90b4366848c6562c4: [
    400, 400, 159, 80, 369, 223,
  ],
  // QB
  a50ceb8fb8b25c55c9dd4a05696ac3ec33b3ec5baf2857859aae1d89ef6387f5: [
    447, 447, 61, 234, 375, 378,
  ],
  // QR
  ad01f57556827c1667685d2094d1c905e059395d2971f3ca522ab022aa25404f: [
    320, 320, 212, 108, 309, 200,
  ],
  // RV
  '18223f3d1b4c21d29628ec411a768aa780f4c098e299c3465c20600f9de8ea73': [
    390, 270, 112, 13, 280, 162,
  ],
  // SU
  ff6d312ad949feefc30e4b1d077999ff9ba23ab8d213451278aea75ba3338616: [
    700,
    438,
    490,
    133,
    667,
    240,
    [
      [490, 240],
      [535, 166],
      [667, 133],
      [667, 240],
    ],
  ],
  // TI
  '17b04c6f283993770c8155304536071cddb51a89af6b75314870ffccc8493e79': [
    515,
    388,
    37,
    125,
    156,
    264,
    [
      [37, 125],
      [156, 125],
      [142, 168],
      [142, 227],
      [156, 264],
      [37, 264],
    ],
  ],
  // TK
  '8274eb2e50716da5caaa87499ee7a5df11d1c462bd10e5aa4490009f3938ae13': [
    516, 387, 163, 102, 353, 296,
  ],
  // W5
  '3e77b36318ccf824af5ab9ce1f24dce59901412cea6c97f544e6380a76098626': [
    554, 554, 47, 38, 521, 376,
  ],
  // XC
  e8f6065da645d05fd9a7b3869f184f9949d92983411daf1969eee85976630167: [
    600,
    600,
    26,
    217,
    187,
    382,
    [
      [26, 217],
      [187, 217],
      [187, 286],
      [160, 308],
      [160, 382],
      [26, 382],
    ],
  ],
  // XQ
  c96683d23a02320c7339e9a02546a5ccedcba693dd91b581bebcf08af2132ea5: [
    547, 365, 55, 125, 167, 244,
  ],
  // Y9
  '0c83aec2014ed3ac2561ebf891e339a53805aee98d1ba8578cf4fd4dcbde6807': [
    400, 400, 78, 97, 346, 277,
  ],
  // ZO
  '710249923d8d75723a6b2a0b16046516f02ffcb66b1c8827cd509a22b523578f': [
    400, 400, 47, 66, 366, 283,
  ],
  // ZY
  '9b96fcf1bc0ae2c5d6615fd3b887f48bca52306c3538302ede107d9ca317bf03': [
    282,
    179,
    56,
    45,
    226,
    134,
    [
      [56, 96],
      [100, 101],
      [190, 101],
      [214, 45],
      [226, 45],
      [226, 134],
      [56, 134],
    ],
  ],
};
