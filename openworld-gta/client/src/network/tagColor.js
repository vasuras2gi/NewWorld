import * as THREE from 'three';

// one colour per gang tag, shared by avatars, the map and the HUD
export function tagColor(tag) {
  if (!tag) return 0x9ca3af;
  let h = 0;
  for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) >>> 0;
  return new THREE.Color().setHSL((h % 360) / 360, 0.65, 0.5).getHex();
}
export const tagCss = (tag) => '#' + tagColor(tag).toString(16).padStart(6, '0');
