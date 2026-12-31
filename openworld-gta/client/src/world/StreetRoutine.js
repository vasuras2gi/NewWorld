// All opening hours use the city's clock. The overnight food truck closes at 02:00.
const services = {
  coffee: { name: "Masala chai", price: 12, health: 12, opens: 6, closes: 21 },
  lunch: { name: "Kathi roll", price: 32, health: 30, opens: 11, closes: 2 },
  corner: { name: "Cold drink", price: 8, health: 8, opens: 0, closes: 24 },
};

export function isServing(shop, hour) {
  return shop.opens < shop.closes ? hour >= shop.opens && hour < shop.closes
    : hour >= shop.opens || hour < shop.closes;
}

// Spots use the same local frame as the props. A customer faces the counter (+Z).
export function streetSpots(name, x, y, z, yaw, spots, counters) {
  const c = Math.round(Math.cos(yaw)), s = Math.round(Math.sin(yaw));
  const point = (u,v) => ({ x:x+u*c+v*s, y, z:z+v*c-u*s });
  const add = (u,v,angle,type,anim) => spots.push({
    ...point(u,v), yaw:yaw+angle, type, anim, street:name, originX:x, originZ:z,
    buildingType:"outdoor", occupiedBy:null,
  });
  const shop = services[name];
  if (shop) {
    const offset = name === "lunch" ? -0.75 : 0;
    const depth = name === "lunch" ? -1.95 : name === "coffee" ? -2.35 : -1.2;
    counters.push({ ...point(offset,depth), ...shop, kind:name, s, c, originX:x, originZ:z });
  }
  switch (name) {
    case "lunch":
      add(-1.32,-1.95,Math.PI,"market_buy","vend_buy");
      add(-1.28,-3.05,Math.PI,"street_phone","phone");
      break;
    case "corner": add(.48,-1.06,Math.PI,"market_buy","vend_buy"); break;
    case "news": add(.15,-1.26,Math.PI,"shop_browse","vend_buy"); break;
    case "transit":
      add(-.9,-1.23,0,"bus_wait","bus_wait");
      add(.68,-1.23,0,"bus_wait","phone");
      break;
    case "coffee":
    case "garden":
    case "rest": {
      const v = name === "coffee" ? -2.52 : name === "rest" ? -1.15 : -1.82;
      add(-.78,v,-Math.PI/2,"social_chat","social_talk");
      add(.78,v,Math.PI/2,"social_chat","social_talk");
      break;
    }
    case "freight": add(.55,-1.42,Math.PI,"street_sweep","sweep"); break;
    case "bikes": add(-1.15,-1.6,Math.PI,"street_phone","phone"); break;
  }
}

export function routineWeight(name, hour, rain) {
  if (!name) return 0;
  if (services[name] && !isServing(services[name],hour)) return -Infinity;
  const morning = hour >= 6 && hour < 10;
  const evening = hour >= 17 && hour < 21;
  switch (name) {
    case "transit": return morning || evening ? 53 : 15;
    case "coffee": return rain > .45 ? -Infinity : morning || evening ? 50 : 25;
    case "lunch": return (hour >= 12 && hour < 15) || (hour >= 19 && hour < 23) ? 55 : 22;
    case "corner": return 19;
    case "news": return hour < 6 || hour >= 21 ? -Infinity : morning ? 47 : 20;
    case "freight": return hour >= 7 && hour < 17 && rain < .4 ? 32 : -Infinity;
    default: return hour >= 6 && hour < 22 && rain < .42 ? 19 : -Infinity;
  }
}

export function nearbyCounter(cm, pos) {
  const cx = Math.floor(pos.x/cm.chunkSize), cz = Math.floor(pos.z/cm.chunkSize);
  let closest = null, limit = 2.35 ** 2;
  for (let i=cx-1; i<=cx+1; i++) for (let j=cz-1; j<=cz+1; j++) {
    const list = cm.chunkMeta.get(i+","+j)?.counters;
    if (!list) continue;
    for (const spot of list) {
      const dx = pos.x-spot.x, dz = pos.z-spot.z;
      const dist = dx*dx+dz*dz;
      if (dist >= limit || Math.abs(pos.y-spot.y)>1.3) continue;
      if ((pos.x-spot.originX)*spot.s + (pos.z-spot.originZ)*spot.c > 0) continue;
      if (cm.cleared({x:spot.originX,z:spot.originZ})) continue;
      closest = spot;
      limit = dist;
    }
  }
  return closest;
}

export function orderAt(e, shop, pressed) {
  if (!isServing(shop,e.dayNight.time*24)) {
    return shop.name+" · Opens at "+String(shop.opens).padStart(2,"0")+":00";
  }
  const amount = Math.min(shop.health, 100-e.playerHealth);
  if (amount <= 0) return shop.name+" · Health full";
  if (pressed) {
    e.biz.spend(shop.price, () => {
      e.playerHealth += amount;
      e.syncCombatHUD();
      e.showToast(shop.name+" · +"+Math.ceil(amount)+" HP · -$"+shop.price);
    });
  }
  return "[E] Buy "+shop.name+" · $"+shop.price+" · +"+Math.ceil(amount)+" HP";
}
