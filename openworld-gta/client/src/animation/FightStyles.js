// =====================================================================================
//  FightStyles — which strikes each martial-art style chains together.
//  light: LMB chain, heavy: RMB chain, finisher: every 5th landed hit, sprint: running attack,
//  npc: what an NPC of that style throws. Freestyle keeps the original mixed combo system.
// =====================================================================================
export const FIGHT_STYLES = {
  freestyle: { name: "Freestyle", idle: "idle_fight", gestures: { respect: "gs_fs_respect", taunt: "gs_fs_comeon", flourish: "gs_fs_warmup" } },
  kungfu: {
    name: "Kung Fu",
    idle: "idle_kungfu",
    gestures: { respect: "gs_kf_salute", taunt: "gs_kf_beckon", flourish: "gs_kf_form" },
    light: ["kf_chain_punch", "kf_tiger_claw", "palm_strike", "kf_chain_punch", "kf_tiger_claw"],
    heavy: ["kf_crane_kick", "kick_sweep", "kf_crane_kick", "kf_dragon_palm"],
    finisher: "kf_tornado",
    sprint: "kf_crane_kick",
    npc: ["kf_chain_punch", "kf_tiger_claw", "kf_crane_kick", "palm_strike", "kf_dragon_palm", "kf_tornado"],
  },
  muaythai: {
    name: "Muay Thai",
    idle: "idle_muaythai",
    gestures: { respect: "gs_mt_wai", taunt: "gs_mt_taunt", flourish: "gs_mt_ram" },
    light: ["punch_jab", "punch_cross", "mt_elbow", "punch_jab", "mt_elbow"],
    heavy: ["mt_teep", "mt_round_kick", "mt_clinch_knee", "mt_round_kick"],
    finisher: "mt_spin_elbow",
    sprint: "knee_flying",
    npc: ["punch_jab", "punch_cross", "mt_elbow", "mt_teep", "mt_round_kick", "mt_clinch_knee", "mt_spin_elbow"],
  },
  boxing: {
    name: "Boxing",
    idle: "idle_boxing",
    gestures: { respect: "gs_bx_tap", taunt: "gs_bx_shimmy", flourish: "gs_bx_victory" },
    light: ["punch_jab", "bx_one_two", "punch_hook", "bx_body_hook", "punch_jab", "punch_cross"],
    heavy: ["punch_uppercut", "bx_body_hook", "punch_overhand", "punch_hook"],
    finisher: "punch_overhand",
    sprint: "punch_overhand",
    npc: ["punch_jab", "bx_one_two", "punch_hook", "bx_body_hook", "punch_uppercut", "punch_overhand"],
  },
  karate: {
    name: "Karate",
    idle: "idle_karate",
    gestures: { respect: "gs_kr_rei", taunt: "gs_kr_kiai", flourish: "gs_kr_zanshin" },
    light: ["punch_jab", "kr_gyaku", "kr_shuto", "kr_gyaku"],
    heavy: ["kick_front", "kr_mawashi", "kick_side", "kr_ushiro"],
    finisher: "kr_ushiro",
    sprint: "kr_mawashi",
    npc: ["punch_jab", "kr_gyaku", "kr_shuto", "kick_front", "kr_mawashi", "kr_ushiro"],
  },
};

export const STYLE_IDS = ["freestyle", "kungfu", "muaythai", "boxing", "karate"];
export const NPC_STYLES = ["kungfu", "muaythai", "boxing", "karate"];
