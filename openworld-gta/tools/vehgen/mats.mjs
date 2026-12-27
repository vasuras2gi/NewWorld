// Materials. kind tells the game's shader what a surface is: see VehicleBatch.js (KIND).
export const KIND = { plain: 0, paint: 1, paint2: 2, head: 3, tail: 4, reverse: 5, ind: 6, drl: 7, glass: 8, lens: 9, tex: 10, screen: 11, sirenR: 12, sirenB: 13, glow: 14, tailLens: 15, glassO: 16, rimFar: 17, cabin: 18 };
const K = KIND, L = [];
// name, colour (sRGB hex), roughness, metalness, clear coat 0..1, kind, opacity (glass)
const add = (name, hex, rough, metal, coat = 0, kind = K.plain, a = 1) => { M[name] = L.length; L.push({ name, hex, rough, metal, coat, kind, a }); };
export const M = {};
add('paint', 0xffffff, 0.45, 0.35, 1, K.paint);
add('paint2', 0xffffff, 0.45, 0.35, 1, K.paint2);          // second colour (roof, stripes, police doors)
add('jamb', 0x9a9a9a, 0.6, 0.2, 0.2, K.paint);              // paint inside the door frames
add('gap', 0x08090a, 0.95, 0);
add('black', 0x2f3033, 0.6, 0);                              // textured plastic
add('gloss', 0x121316, 0.25, 0, 0.9);                        // piano black
add('rubber', 0x2a2b2d, 0.88, 0);
add('under', 0x26272a, 0.95, 0.1);
add('chrome', 0xd4d8dd, 0.12, 1, 0.3);
add('satin', 0x9aa0a8, 0.38, 0.9);                           // brushed aluminium
add('steel', 0x8a8f96, 0.45, 0.8);
add('dark', 0x4a4d52, 0.45, 0.55);                            // gunmetal
add('glass', 0x10161a, 0.03, 0, 1, K.glass, 0.34);
add('glassDark', 0x0b0e11, 0.03, 0, 1, K.glass, 0.72);
add('glassO', 0x0c1013, 0.05, 0, 1, K.glassO);                // windows of far cars, not see-through
add('frit', 0x060708, 0.05, 0, 1, K.glass, 1);
add('lens', 0xeef4fa, 0.02, 0, 1, K.lens, 0.10);
add('bowl', 0x5b6066, 0.22, 0.95);
add('bowlDark', 0x26282c, 0.3, 0.6);
add('head', 0xf4f8ff, 0.15, 0.1, 0.5, K.head);
add('drl', 0xe9f2ff, 0.25, 0, 0.5, K.drl);
add('tail', 0xb0080c, 0.12, 0, 1, K.tail);
add('tailLens', 0x5c0508, 0.08, 0, 1, K.tailLens);
add('reverse', 0xe8ecef, 0.2, 0, 1, K.reverse);
add('ind', 0xe87a10, 0.2, 0, 1, K.ind);
add('seat', 0x5d6067, 0.72, 0, 0, K.cabin);
add('seat2', 0x42444a, 0.8, 0, 0, K.cabin);
add('dash', 0x37393e, 0.7, 0, 0, K.cabin);
add('dash2', 0x54575e, 0.7, 0, 0, K.cabin);
add('liner', 0xb3afa6, 0.95, 0, 0, K.cabin);
add('carpet', 0x2c2d30, 1, 0, 0, K.cabin);
add('wood', 0x5a3a22, 0.35, 0, 0.5, K.cabin);
add('tyre', 0x333436, 0.86, 0);
add('rim', 0xc4c8ce, 0.32, 0.75, 0.4);
add('rimDark', 0x4b4e54, 0.38, 0.65, 0.4);
add('rimFar', 0x9a9ea6, 0.42, 0.7, 0, K.rimFar);              // spokes drawn by the shader
add('disc', 0x8f949b, 0.32, 1);
add('caliper', 0xb01818, 0.4, 0.2, 0.6);
add('white', 0xe8e9ea, 0.5, 0, 0.5);
add('yellow', 0xe8a80c, 0.5, 0, 0.5);
add('red', 0x9c1414, 0.5, 0, 0.5);
add('orange', 0xe06510, 0.5, 0, 0.3);
add('tex', 0xffffff, 0.55, 0, 0.3, K.tex);                   // samples the decal sheet
add('screen', 0xffffff, 0.2, 0, 0.8, K.screen);
add('sirenR', 0xc01010, 0.1, 0, 1, K.sirenR);
add('sirenB', 0x1030c0, 0.1, 0, 1, K.sirenB);
add('glow', 0xffe9b8, 0.4, 0, 0.3, K.glow);
add('galv', 0x8b9197, 0.55, 0.6);
add('wrap', 0x7a5233, 0.7, 0, 0, K.cabin);                               // tan leather
export const MATS = L;
