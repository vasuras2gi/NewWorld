// =====================================================================================
//  GestureClips — the rituals and show-boxing of each fighting style: 3 per style.
//    respect   : the style's salute (fist-and-palm, wai kru, glove touch, rei...)
//    taunt     : a calm provocation (beckon, open palms, Ali shuffle, kiai)
//    flourish  : a show of form (crane -> tiger, Ram Muay, victory arms, zanshin)
//  Every gesture grows out of the style's own stance (key 0 / last key = guard) and the controller
//  fades it in and out, so it never pops. All are dignified on purpose: bows, salutes and forms
//  real martial artists perform, not cartoon emotes.
//  Conventions as in StyleClips: spine/neck pitch negative = forward bend, arm pitch + = raise forward,
//  left arm z negative = out to the side (right arm z positive).
// =====================================================================================
import { STYLE_GUARDS } from "./StyleClips";

export function buildGestureClips(C, GUARD) {
  const S = C.smooth.pts;
  const clips = {};
  const add = (id, name, duration, frames, extra) => {
    clips[id] = {
      id, name, category: "gesture", mask: "full", loop: false, duration,
      fadeIn: 0.24, fadeOutDur: 0.34,
      keys: frames.map(([t, pose]) => ({ t, curve: S, pose })),
      ...(extra || {}),
    };
  };

  // relaxed upright body: the starting point for bows and salutes
  const UP = {
    pelvisX: 0, pelvisY: 0.838, pelvisZ: 0, pelvis: [0, 0, 0], spine: [-0.03, 0, 0], head: [0.02, 0, 0],
    leftLeg: [0.04, 0, -0.04], lKnee: [-0.08, 0, 0], rightLeg: [0.04, 0, 0.04], rKnee: [-0.08, 0, 0],
    leftArm: [0.06, 0, -0.08], lElbow: [0.24, 0, 0], rightArm: [0.06, 0, 0.08], rElbow: [0.24, 0, 0],
  };
  const u = (o) => ({ ...UP, ...o });
  const FS = GUARD;
  const g = (G) => (o) => ({ ...G, ...(o || {}) });
  const gf = g(FS), gk = g(STYLE_GUARDS.kungfu), gm = g(STYLE_GUARDS.muaythai), gb = g(STYLE_GUARDS.boxing), gr = g(STYLE_GUARDS.karate);

  // ================================================================== FREESTYLE
  {
    const fist = { rightArm: [0.33, 1.22, -0.04], rElbow: [2.03, 0, 0] };
    add("gs_fs_respect", "Respect (fist to chest, nod)", 1.9, [
      [0, gf()],
      [0.2, u({ rightArm: [0.3, 0.6, 0.3], rElbow: [1.3, 0, 0], head: [0.04, 0.1, 0] })],
      [0.38, u({ ...fist, head: [0.05, 0.05, 0] })],
      [0.56, u({ ...fist, spine: [-0.28, 0, 0], head: [-0.1, 0, 0] })],
      [0.74, u({ ...fist, spine: [-0.26, 0, 0], head: [-0.08, 0, 0] })],
      [0.9, u({ rightArm: [0.3, 0.5, 0.3], rElbow: [1.2, 0, 0] })],
      [1, gf()],
    ]);
    const lean = { pelvisY: 0.8, pelvis: [0, -0.2, 0.03], spine: [0.02, -0.1, 0.05], leftLeg: [0.22, 0, -0.05], lKnee: [-0.3, 0, 0], rightLeg: [-0.18, 0, 0.08], rKnee: [-0.3, 0, 0], rightArm: [0.35, -0.1, 0.2], rElbow: [1.2, 0, 0] };
    const beck = (e, hz = 0.14) => gf({ ...lean, head: [0.14, 0.28, hz], leftArm: [1.15, 0.2, -0.22], lElbow: [e, 0, 0] });
    add("gs_fs_comeon", "Come On (beckon)", 2.3, [
      [0, gf()],
      [0.18, beck(1.0)],
      [0.3, beck(0.5)], [0.42, beck(1.3)], [0.54, beck(0.5)], [0.66, beck(1.3)], [0.78, beck(0.6)],
      [0.9, gf({ ...lean, head: [0.1, 0.3, 0.08], leftArm: [0.9, 0.2, -0.18], lElbow: [1.5, 0, 0] })],
      [1, gf()],
    ]);
    // neck roll, shoulder rolls, shake out the hands: the warm-up every fighter does
    add("gs_fs_warmup", "Warm-up (neck + shoulder roll)", 3.0, [
      [0, gf()],
      [0.1, gf({ pelvisY: 0.82, head: [0.15, 0.55, 0.28] })],
      [0.22, gf({ pelvisY: 0.81, head: [0.4, 0, 0.0] })],
      [0.34, gf({ pelvisY: 0.82, head: [0.15, -0.55, -0.28] })],
      [0.46, gf({ pelvisY: 0.81, head: [-0.25, 0, 0] })],
      [0.58, gf({ pelvisY: 0.82, spine: [-0.03, 0, 0.09], leftArm: [0.45, 0, -0.35], lElbow: [0.5, 0, 0], rightArm: [0.3, 0, 0.22], rElbow: [0.7, 0, 0], head: [0.05, 0.1, -0.08] })],
      [0.7, gf({ pelvisY: 0.82, spine: [-0.03, 0, -0.09], leftArm: [0.3, 0, -0.22], lElbow: [0.7, 0, 0], rightArm: [0.45, 0, 0.35], rElbow: [0.5, 0, 0], head: [0.05, -0.1, 0.08] })],
      [0.8, gf({ pelvisY: 0.8, leftArm: [0.25, 0.1, -0.25], lElbow: [0.35, 0, 0], rightArm: [0.3, -0.1, 0.25], rElbow: [0.45, 0, 0], spine: [-0.06, 0, 0] })],
      [0.88, gf({ pelvisY: 0.82, leftArm: [0.3, 0.1, -0.22], lElbow: [0.55, 0, 0], rightArm: [0.25, -0.1, 0.22], rElbow: [0.35, 0, 0] })],
      [1, gf()],
    ]);
  }

  // ================================================================== KUNG FU
  {
    // baoquan: right fist covered by the left palm at the sternum, elbows level, then a bow
    const SAL = { leftArm: [0.2, -0.89, -0.53], lElbow: [1.82, 0, 0], rightArm: [0.03, 0.93, 0.7], rElbow: [1.89, 0, 0], leftLeg: [0.03, 0, -0.02], rightLeg: [0.03, 0, 0.02] };
    add("gs_kf_salute", "Baoquan Salute", 3.0, [
      [0, gk()],
      [0.18, u({ leftArm: [0.15, -0.4, -0.3], lElbow: [1.0, 0, 0], rightArm: [0.1, 0.4, 0.4], rElbow: [1.0, 0, 0], head: [0.02, 0.15, 0] })],
      [0.34, u(SAL)],
      [0.46, u(SAL)],
      [0.6, u({ ...SAL, spine: [-0.42, 0, 0], head: [-0.1, 0, 0] })],
      [0.74, u({ ...SAL, spine: [-0.4, 0, 0], head: [-0.1, 0, 0] })],
      [0.88, u(SAL)],
      [0.95, u({ leftArm: [0.15, -0.4, -0.3], lElbow: [1.0, 0, 0], rightArm: [0.1, 0.4, 0.4], rElbow: [1.0, 0, 0] })],
      [1, gk()],
    ]);
    const low = { pelvisY: 0.64, pelvis: [0, -0.4, 0], spine: [-0.1, -0.2, 0], leftLeg: [0.7, 0, -0.15], lKnee: [-0.95, 0, 0], rightLeg: [-0.5, 0, 0.15], rKnee: [-0.85, 0, 0], rightArm: [-0.1, -0.1, 0.3], rElbow: [2.0, 0, 0], leftArm: [1.5, 0.1, -0.15], head: [0.1, 0.5, 0.12] };
    const bk = (e, o) => gk({ ...low, lElbow: [e, 0, 0], ...(o || {}) });
    add("gs_kf_beckon", "Come Hither (hand beckon)", 2.5, [
      [0, gk()],
      [0.2, bk(0.12)],
      [0.3, bk(0.12)],
      [0.4, bk(0.8)], [0.5, bk(0.12)], [0.6, bk(0.8)], [0.7, bk(0.12)],
      [0.82, bk(0.12, { head: [0.12, 0.45, 0.2], spine: [-0.08, -0.2, 0.04] })],
      [0.92, gk({ pelvisY: 0.72 })],
      [1, gk()],
    ]);
    const crane = { pelvisY: 0.84, pelvis: [0.04, -0.2, 0], spine: [0.04, -0.1, 0], head: [0, 0.3, 0], leftLeg: [0.05, 0, -0.04], lKnee: [-0.18, 0, 0], rightLeg: [1.62, 0, 0.06], rKnee: [-2.1, 0, 0], leftArm: [0.5, 0, -1.15], lElbow: [0.55, 0, 0], rightArm: [0.5, 0, 1.15], rElbow: [0.55, 0, 0] };
    const tiger = { pelvisY: 0.6, pelvis: [0, -0.5, 0], spine: [-0.18, -0.3, 0], head: [0.1, 0.8, 0], leftLeg: [0.8, 0, -0.35], lKnee: [-1.1, 0, 0], rightLeg: [-0.4, 0, 0.3], rKnee: [-1.0, 0, 0], leftArm: [1.45, 0.2, -0.35], lElbow: [1.1, 0, 0], rightArm: [1.7, -0.2, 0.2], rElbow: [0.9, 0, 0] };
    add("gs_kf_form", "Crane to Tiger Form", 3.3, [
      [0, gk()],
      [0.18, gk(crane)],
      [0.3, gk({ ...crane, leftArm: [0.75, 0, -1.4], rightArm: [0.75, 0, 1.4], pelvisY: 0.85 })],
      [0.42, gk(crane)],
      [0.58, gk({ pelvisY: 0.7, pelvis: [0, -0.4, 0], leftLeg: [0.5, 0, -0.2], lKnee: [-0.7, 0, 0], rightLeg: [0.3, 0, 0.1], rKnee: [-1.2, 0, 0], leftArm: [1.0, 0.1, -0.7], lElbow: [0.8, 0, 0], rightArm: [1.0, -0.1, 0.7], rElbow: [0.8, 0, 0] })],
      [0.7, gk(tiger)],
      [0.84, gk({ ...tiger, leftArm: [1.2, 0.2, -0.3], rightArm: [1.85, -0.25, 0.25], lElbow: [0.9, 0, 0], rElbow: [0.7, 0, 0], spine: [-0.2, -0.2, 0] })],
      [0.94, gk({ pelvisY: 0.7 })],
      [1, gk()],
    ]);
  }

  // ================================================================== MUAY THAI
  {
    const WAI = { leftArm: [1.38, -0.64, -0.02], lElbow: [2.05, 0, 0], rightArm: [1.37, 0.64, 0.02], rElbow: [2.05, 0, 0], leftLeg: [0.04, 0, -0.04], rightLeg: [0.04, 0, 0.04] };
    const sink = { pelvisY: 0.66, leftLeg: [0.9, 0, -0.3], lKnee: [-1.6, 0, 0], rightLeg: [0.9, 0, 0.3], rKnee: [-1.6, 0, 0] };
    add("gs_mt_wai", "Wai Kru (respect to the teacher)", 3.1, [
      [0, gm()],
      [0.16, u({ ...WAI, head: [0.02, 0.1, 0] })],
      [0.3, u({ ...WAI, spine: [-0.34, 0, 0], head: [-0.05, 0, 0] })],
      [0.42, u(WAI)],
      [0.56, u({ ...WAI, ...sink, spine: [-0.5, 0, 0], head: [-0.05, 0, 0] })],
      [0.72, u({ ...WAI, ...sink, spine: [-0.46, 0, 0], head: [-0.05, 0, 0] })],
      [0.84, u(WAI)],
      [0.94, gm()],
      [1, gm()],
    ]);
    const wide = { pelvisY: 0.72, leftLeg: [0.35, 0, -0.4], lKnee: [-0.7, 0, 0], rightLeg: [0.1, 0, 0.4], rKnee: [-0.7, 0, 0] };
    // flowing arms with bent elbows (never a straight T): open guard -> sweep left -> sweep right -> sweep left
    const openG = { leftArm: [0.24, -0.25, -0.74], lElbow: [1.88, 0, 0], rightArm: [0.24, 0.26, 0.74], rElbow: [1.88, 0, 0] };
    const swL = { leftArm: [1.25, -0.3, -0.6], lElbow: [0.7, 0, 0], rightArm: [0.8, 0.3, 1.0], rElbow: [2.0, 0, 0] };
    const swR = { leftArm: [0.8, -0.3, -1.0], lElbow: [2.0, 0, 0], rightArm: [1.25, 0.3, 0.6], rElbow: [0.7, 0, 0] };
    add("gs_mt_ram", "Ram Muay (ritual dance)", 3.5, [
      [0, gm()],
      [0.14, gm({ ...wide, ...openG, head: [0.2, 0, 0], spine: [0.02, 0, 0] })],
      [0.3, gm({ ...wide, ...swL, pelvis: [0, 0.45, 0.08], spine: [0, -0.3, 0.2], head: [0.1, -0.4, -0.15] })],
      [0.46, gm({ ...wide, ...swR, pelvis: [0, -0.45, -0.08], spine: [0, 0.3, -0.2], head: [0.1, 0.4, 0.15] })],
      [0.62, gm({ ...wide, ...swL, pelvis: [0, 0.3, 0.05], spine: [0, -0.2, 0.12], head: [0.1, -0.3, -0.1] })],
      [0.78, gm({ pelvisY: 0.76, leftLeg: [1.2, 0, -0.1], lKnee: [-1.8, 0, 0], leftArm: [1.0, 0.3, -0.05], lElbow: [2.2, 0, 0], rightArm: [1.0, -0.3, 0.05], rElbow: [2.2, 0, 0] })],
      [0.9, gm({ pelvisY: 0.8 })],
      [1, gm()],
    ]);
    const open = { pelvisY: 0.82, spine: [0.06, 0, 0], head: [0.22, 0.2, 0.1], leftArm: [0.45, 0.1, -0.75], lElbow: [1.25, 0, 0], rightArm: [0.45, -0.1, 0.75], rElbow: [1.25, 0, 0], leftLeg: [0.5, 0, -0.05], lKnee: [-0.5, 0, 0] };
    add("gs_mt_taunt", "Open Palms (chin up)", 2.1, [
      [0, gm()],
      [0.2, gm(open)],
      [0.42, gm({ ...open, leftLeg: [0.95, 0, -0.05], lKnee: [-1.2, 0, 0], head: [0.24, 0.2, -0.12] })],
      [0.58, gm({ ...open, head: [0.24, 0.2, -0.12] })],
      [0.8, gm({ ...open, head: [0.18, 0.25, 0.1], leftArm: [0.55, 0.15, -0.6], rightArm: [0.55, -0.15, 0.6] })],
      [0.92, gm({ pelvisY: 0.82 })],
      [1, gm()],
    ]);
  }

  // ================================================================== BOXING
  {
    const A = { leftArm: [0.24, -0.25, -0.74], lElbow: [1.88, 0, 0], rightArm: [0.24, 0.26, 0.74], rElbow: [1.88, 0, 0] };
    const T = { leftArm: [0.5, -0.83, -0.49], lElbow: [1.64, 0, 0], rightArm: [0.48, 0.83, 0.51], rElbow: [1.65, 0, 0] };
    add("gs_bx_tap", "Glove Touch (respect)", 2.0, [
      [0, gb()],
      [0.2, gb({ ...A, pelvisY: 0.78 })],
      [0.3, gb({ ...T, pelvisY: 0.78 })], [0.4, gb({ ...A, pelvisY: 0.78 })],
      [0.5, gb({ ...T, pelvisY: 0.78 })], [0.6, gb({ ...A, pelvisY: 0.78 })],
      [0.74, gb({ ...A, head: [-0.1, 0.3, 0], spine: [-0.3, -0.2, 0] })],
      [0.88, gb({ pelvisY: 0.76 })],
      [1, gb()],
    ]);
    // Ali shuffle: hands low, chin out, quick alternating feet, shoulders shaking
    const H = { pelvisY: 0.78, leftArm: [0.15, 0.1, -0.25], lElbow: [0.7, 0, 0], rightArm: [0.15, -0.1, 0.25], rElbow: [0.7, 0, 0], head: [0.3, 0.2, 0], spine: [0.05, -0.1, 0] };
    const sh = (s, a, b) => gb({ ...H, spine: [0.05, -0.1, 0.14 * s], pelvis: [0, -0.2, -0.1 * s], leftLeg: [a, 0, -0.05], lKnee: [-0.3, 0, 0], rightLeg: [b, 0, 0.05], rKnee: [-0.3, 0, 0], head: [0.3, 0.2, -0.1 * s] });
    add("gs_bx_shimmy", "Shoulder Shimmy (Ali shuffle)", 2.4, [
      [0, gb()],
      [0.14, gb(H)],
      [0.22, sh(1, 0.5, -0.2)], [0.3, sh(-1, -0.2, 0.5)], [0.38, sh(1, 0.5, -0.2)], [0.46, sh(-1, -0.2, 0.5)],
      [0.54, sh(1, 0.5, -0.2)], [0.62, sh(-1, -0.2, 0.5)], [0.7, sh(1, 0.5, -0.2)],
      [0.82, gb(H)],
      [0.92, gb({ pelvisY: 0.76 })],
      [1, gb()],
    ]);
    const V = { pelvisY: 0.84, spine: [0.1, 0, 0], head: [0.3, 0, 0], leftArm: [2.65, 0, -0.45], lElbow: [0.3, 0, 0], rightArm: [2.65, 0, 0.45], rElbow: [0.3, 0, 0], leftLeg: [0.1, 0, -0.14], lKnee: [-0.15, 0, 0], rightLeg: [0.05, 0, 0.14], rKnee: [-0.15, 0, 0], pelvis: [0, 0, 0] };
    add("gs_bx_victory", "Victory (arms raised)", 3.0, [
      [0, gb()],
      [0.18, gb({ pelvisY: 0.8, leftArm: [1.6, 0.1, -0.3], lElbow: [1.2, 0, 0], rightArm: [1.6, -0.1, 0.3], rElbow: [1.2, 0, 0] })],
      [0.3, gb(V)],
      [0.42, gb({ ...V, pelvisY: 0.8, head: [0.3, 0.4, 0] })],
      [0.54, gb({ ...V, head: [0.3, -0.4, 0] })],
      [0.66, gb({ ...V, pelvisY: 0.8 })],
      [0.8, gb({ pelvisY: 0.82, leftArm: [1.4, 0.2, -0.3], lElbow: [1.4, 0, 0], rightArm: [1.4, -0.2, 0.3], rElbow: [1.4, 0, 0] })],
      [0.93, gb({ pelvisY: 0.76 })],
      [1, gb()],
    ]);
  }

  // ================================================================== KARATE
  {
    const ATT = { leftArm: [0.1, 0.05, -0.05], lElbow: [0.15, 0, 0], rightArm: [0.1, -0.05, 0.05], rElbow: [0.15, 0, 0], leftLeg: [0.01, 0, -0.01], lKnee: [-0.03, 0, 0], rightLeg: [0.01, 0, 0.01], rKnee: [-0.03, 0, 0], spine: [0, 0, 0], head: [0, 0, 0] };
    add("gs_kr_rei", "Rei (standing bow)", 3.0, [
      [0, gr()],
      [0.2, u(ATT)],
      [0.36, u(ATT)],
      [0.52, u({ ...ATT, spine: [-0.52, 0, 0], head: [-0.05, 0, 0] })],
      [0.68, u({ ...ATT, spine: [-0.52, 0, 0], head: [-0.05, 0, 0] })],
      [0.82, u(ATT)],
      [0.92, gr({ pelvisY: 0.78 })],
      [1, gr()],
    ]);
    const HORSE = { pelvisY: 0.55, pelvis: [0, 0, 0], spine: [0, 0, 0], head: [0, 0, 0], leftLeg: [0.25, 0, -0.55], lKnee: [-0.95, 0, 0], rightLeg: [0.25, 0, 0.55], rKnee: [-0.95, 0, 0], leftArm: [-0.2, 0.1, -0.2], lElbow: [2.0, 0, 0], rightArm: [-0.2, -0.1, 0.2], rElbow: [2.0, 0, 0] };
    add("gs_kr_kiai", "Kiai (kiba-dachi and two punches)", 2.3, [
      [0, gr()],
      [0.2, gr(HORSE)],
      [0.3, gr(HORSE)],
      [0.38, gr({ ...HORSE, leftArm: [1.55, 0.1, 0], lElbow: [0.05, 0, 0], pelvis: [0, -0.12, 0], spine: [0, -0.1, 0], head: [0, 0.1, 0] })],
      [0.5, gr(HORSE)],
      [0.58, gr({ ...HORSE, rightArm: [1.55, -0.1, 0], rElbow: [0.05, 0, 0], pelvis: [0, 0.12, 0], spine: [0, 0.1, 0], head: [0, -0.1, 0] })],
      [0.7, gr(HORSE)],
      [0.82, gr({ ...HORSE, pelvisY: 0.6, head: [0.05, 0, 0] })],
      [0.93, gr({ pelvisY: 0.74 })],
      [1, gr()],
    ]);
    const ZEN = { pelvisY: 0.67, pelvis: [0, 0.1, 0], spine: [-0.05, 0.1, 0], head: [0, -0.1, 0], leftLeg: [0.8, 0, -0.06], lKnee: [-0.9, 0, 0], rightLeg: [-0.6, 0, 0.1], rKnee: [-0.04, 0, 0], leftArm: [0.15, 0.35, 0.35], lElbow: [0.15, 0, 0], rightArm: [-0.2, -0.1, 0.2], rElbow: [2.0, 0, 0] };
    add("gs_kr_zanshin", "Zanshin (gedan-barai, ready)", 2.7, [
      [0, gr()],
      [0.18, gr({ ...ZEN, leftArm: [1.4, 0.2, -0.1], lElbow: [1.1, 0, 0] })],
      [0.32, gr(ZEN)],
      [0.7, gr(ZEN)],
      [0.86, gr({ pelvisY: 0.72, leftArm: [0.9, 0.2, -0.1], lElbow: [1.4, 0, 0] })],
      [1, gr()],
    ]);
  }
  return clips;
}
