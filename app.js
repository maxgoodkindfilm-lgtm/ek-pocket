// Calc + AI logic shared by the app and the Node tests. Needs a global `calc` (Lynn's gen3-calc engine).
(function (root) {
  const C = root.calc;
  const gen = C.Generations.get(3);
  const toID = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const ALIAS = {faintattack: 'Feint Attack', hijumpkick: 'High Jump Kick', smellingsalt: 'Smelling Salts', xscissors: 'X-Scissor',
    xscissor: 'X-Scissor', sandattack: 'Sand Attack', vicegrip: 'Vise Grip'};
  function fixMove(n) { n = String(n).replace(/[*?]$/, ''); return ALIAS[toID(n)] || n; }
  const FIXED = ['Seismic Toss', 'Night Shade', 'Super Fang', 'Psywave', 'Sonic Boom', 'Dragon Rage', 'Endeavor', 'Flail', 'Reversal', 'Low Kick'];
  const BADGE_KEYS = ['isStoneBadge', 'isDynamoBadge', 'isBalanceBadge', 'isMindBadge'];
  const ZERO_EV = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};

  // o: {species, level, nature, ivs:{hp,atk,def,spa,spd,spe}, ability, item, boosts, status, curHP | hpPct, moves}
  function mkMon(o) {
    const mon = new C.Pokemon(gen, o.species, {
      level: o.level, nature: o.nature || 'Hardy', ivs: o.ivs, evs: ZERO_EV,
      ability: o.ability || undefined, item: o.item || undefined, boosts: o.boosts || {}, status: o.status || '',
    });
    if (o.curHP != null) mon.originalCurHP = Math.max(0, Math.min(mon.maxHP(), o.curHP));
    else if (o.hpPct != null) mon.originalCurHP = Math.max(1, Math.floor(mon.maxHP() * o.hpPct / 100));
    mon._moves = (o.moves || []).filter(Boolean).map(fixMove);
    return mon;
  }
  function speedOf(mon, badgeSpeed, weather) {
    let sp = mon.stats.spe;
    const b = (mon.boosts && mon.boosts.spe) || 0;
    sp = Math.floor(sp * (b >= 0 ? (2 + b) / 2 : 2 / (2 - b)));
    if (badgeSpeed) sp = Math.floor(sp * 1.1);
    if (mon.status === 'par') sp = Math.floor(sp / 4);
    if (mon.hasAbility('Swift Swim') && weather === 'Rain') sp *= 2;
    if (mon.hasAbility('Chlorophyll') && weather === 'Sun') sp *= 2;
    if (mon.hasItem('Macho Brace')) sp = Math.floor(sp / 2);
    return sp;
  }
  function fields(f) {
    const badges = f.badges || 0;
    const mySide = {isReflect: !!f.myReflect, isLightScreen: !!f.myLightScreen};
    BADGE_KEYS.forEach((k, i) => mySide[k] = badges > i);
    const foeSide = {isReflect: !!f.foeReflect, isLightScreen: !!f.foeLightScreen};
    const base = {weather: f.weather || undefined, gameType: f.doubles ? 'Doubles' : 'Singles', game: 'Emerald Kaizo'};
    return {
      me: new C.Field(Object.assign({}, base, {attackerSide: mySide, defenderSide: foeSide})),
      foe: new C.Field(Object.assign({}, base, {attackerSide: foeSide, defenderSide: mySide})),
    };
  }
  function flat(d) { return Array.isArray(d) ? d.flat() : [d]; }
  function moveLine(att, def, moveName, field) {
    let mv;
    try { mv = new C.Move(gen, moveName); } catch (e) { return {name: moveName, err: true}; }
    if (!mv || !mv.name) return {name: moveName, err: true};
    const base = {name: moveName, type: mv.type, bp: mv.bp};
    if (mv.category === 'Status' || (!mv.bp && !FIXED.includes(mv.name))) return Object.assign(base, {status: true});
    let r, rc;
    try {
      r = C.calculate(gen, att, def, mv, field);
      rc = C.calculate(gen, att, def, new C.Move(gen, moveName, {isCrit: true}), field);
    } catch (e) { return Object.assign(base, {err: true}); }
    const rolls = flat(r.damage), crolls = flat(rc.damage);
    const hp = def.curHP(), mx = def.maxHP();
    let ko = '';
    try { ko = r.kochance().text || ''; } catch (e) { ko = ''; }
    const bp = (r.rawDesc && r.rawDesc.moveBP) || mv.bp;
    return Object.assign(base, {
      bp, lo: Math.min(...rolls), hi: Math.max(...rolls), clo: Math.min(...crolls), chi: Math.max(...crolls),
      mx, hp, kills: rolls.filter(x => x >= hp).length, critKills: crolls.filter(x => x >= hp).length, n: rolls.length, ko,
      immune: Math.max(...rolls) === 0, rolls, crolls, prio: mv.priority || 0, cat: mv.category,
    });
  }
  // full calc both ways
  function run(meO, foeO, f) {
    const me = mkMon(meO), foe = mkMon(foeO);
    const F = fields(f);
    const sMe = speedOf(me, (f.badges || 0) >= 2, f.weather), sFoe = speedOf(foe, false, f.weather);
    return {
      me, foe, sMe, sFoe,
      mine: me._moves.map(m => moveLine(me, foe, m, F.me)),
      theirs: foe._moves.map(m => moveLine(foe, me, m, F.foe)),
    };
  }

  // ---- Next-mon prediction: port of Lynn's gen3-calc predictSwitchOrderEmerald (simple mode)
  const P1 = {"Normal-Rock":.5,"Normal-Steel":.5,"Fire-Fire":.5,"Fire-Water":.5,"Fire-Grass":2,"Fire-Ice":2,"Fire-Bug":2,"Fire-Rock":.5,"Fire-Dragon":.5,"Fire-Steel":2,"Water-Fire":2,"Water-Water":.5,"Water-Grass":.5,"Water-Ground":2,"Water-Rock":2,"Water-Dragon":.5,"Electric-Water":2,"Electric-Electric":.5,"Electric-Grass":.5,"Electric-Ground":0,"Electric-Flying":2,"Electric-Dragon":.5,"Grass-Fire":.5,"Grass-Water":2,"Grass-Grass":.5,"Grass-Poison":.5,"Grass-Ground":2,"Grass-Flying":.5,"Grass-Bug":.5,"Grass-Rock":2,"Grass-Dragon":.5,"Grass-Steel":.5,"Ice-Water":.5,"Ice-Grass":2,"Ice-Ice":.5,"Ice-Ground":2,"Ice-Flying":2,"Ice-Dragon":2,"Ice-Steel":.5,"Ice-Fire":.5,"Fighting-Normal":2,"Fighting-Ice":2,"Fighting-Poison":.5,"Fighting-Flying":.5,"Fighting-Psychic":.5,"Fighting-Bug":.5,"Fighting-Rock":2,"Fighting-Dark":2,"Fighting-Steel":2,"Poison-Grass":2,"Poison-Poison":.5,"Poison-Ground":.5,"Poison-Rock":.5,"Poison-Ghost":.5,"Poison-Steel":0,"Ground-Fire":2,"Ground-Electric":2,"Ground-Grass":.5,"Ground-Poison":2,"Ground-Flying":0,"Ground-Bug":.5,"Ground-Rock":2,"Ground-Steel":2,"Flying-Electric":.5,"Flying-Grass":2,"Flying-Fighting":2,"Flying-Bug":2,"Flying-Rock":.5,"Flying-Steel":.5,"Psychic-Fighting":2,"Psychic-Poison":2,"Psychic-Psychic":.5,"Psychic-Dark":0,"Psychic-Steel":.5,"Bug-Fire":.5,"Bug-Grass":2,"Bug-Fighting":.5,"Bug-Poison":.5,"Bug-Flying":.5,"Bug-Psychic":2,"Bug-Ghost":.5,"Bug-Dark":2,"Bug-Steel":.5,"Rock-Fire":2,"Rock-Ice":2,"Rock-Fighting":.5,"Rock-Ground":.5,"Rock-Flying":2,"Rock-Bug":2,"Rock-Steel":.5,"Ghost-Normal":0,"Ghost-Psychic":2,"Ghost-Dark":.5,"Ghost-Steel":.5,"Ghost-Ghost":2,"Dragon-Dragon":2,"Dragon-Steel":.5,"Dark-Fighting":.5,"Dark-Psychic":2,"Dark-Ghost":2,"Dark-Dark":.5,"Dark-Steel":.5,"Steel-Fire":.5,"Steel-Water":.5,"Steel-Electric":.5,"Steel-Ice":2,"Steel-Rock":2,"Steel-Steel":.5,"Normal-Ghost":0,"Fighting-Ghost":0};
  const SKIP2 = ['Fissure', 'Horn Drill', 'Guillotine', 'Sheer Cold', 'Flail', 'Frustration', 'Low Kick', 'Magnitude', 'Present', 'Return', 'Reversal',
    'Counter', 'Mirror Coat', 'Dragon Rage', 'Endeavor', 'Night Shade', 'Psywave', 'Seismic Toss', 'Sonic Boom', 'Super Fang', 'Bide', 'Hidden Power'];
  function typesOf(species) { const s = gen.species.get(toID(species.startsWith('Castform') ? 'Castform' : species)); return s ? s.types.slice() : ['Normal']; }
  function eff(moveType, defTypes) {
    const t = gen.types.get(toID(moveType)); if (!t) return 1;
    let e = t.effectiveness[defTypes[0]];
    if (defTypes[1] && defTypes[1] !== defTypes[0]) e *= t.effectiveness[defTypes[1]];
    return e;
  }
  function moveType(name, weather) {
    let mv; try { mv = new C.Move(gen, fixMove(name)); } catch (e) { return null; }
    let type = mv.type;
    if (mv.name === 'Weather Ball') type = weather === 'Sun' ? 'Fire' : weather === 'Rain' ? 'Water' : weather === 'Hail' ? 'Ice' : type;
    return {mv, type};
  }
  // party: [{s, m:[moves]}...] in party order; deadIdx: Set of fainted indexes; faint: index fainting now
  // player: {species, ability, types?}; returns {idx, phase} or null
  function nextMon(party, deadIdx, faint, player, weather) {
    let ptypes = player.types || typesOf(player.species);
    if (player.species === 'Castform') ptypes = [weather === 'Sun' ? 'Fire' : weather === 'Rain' ? 'Water' : weather === 'Hail' ? 'Ice' : 'Normal'];
    const pt = [ptypes[0], ptypes[1] || ptypes[0]];
    const lev = player.ability === 'Levitate';
    // phase 1
    const scores = party.map((p, j) => {
      let sc = 10;
      if (deadIdx.has(j)) return sc;
      const et = typesOf(p.s);
      for (const ty of pt) for (const k in P1) {
        const [a, d] = k.split('-');
        if (a === ty && (d === et[0] || d === et[1])) sc = Math.floor(sc * P1[k]);
      }
      return sc;
    });
    const order = party.map((_, j) => j).sort((a, b) => scores[b] - scores[a]);
    for (const j of order) {
      if (scores[j] === 0 || j === faint || deadIdx.has(j)) continue;
      for (const m of party[j].m) {
        const r = moveType(m, weather); if (!r) continue;
        if (r.mv.category === 'Status') continue;
        let e = eff(r.type, pt);
        if (lev && r.type === 'Ground') e = 0;
        if (e > 1) return {idx: j, phase: 1, move: r.mv.name};
      }
    }
    // phase 2 (simple): STAB from the fainted mon's typing x effectiveness of each candidate move
    const deadTypes = typesOf(party[faint].s);
    let best = {idx: -1, score: 0};
    party.forEach((p, j) => {
      if (deadIdx.has(j) || j === faint) return;
      for (const m of p.m) {
        const r = moveType(m, weather); if (!r) continue;
        if (SKIP2.includes(r.mv.name)) continue;
        let score = 1;
        if (deadTypes.includes(r.mv.type)) score *= 1.5;
        if (!(r.mv.type === 'Ground' && lev)) score *= eff(r.mv.type, pt);
        if (score > best.score) best = {idx: j, score, move: r.mv.name};
      }
    });
    return best.idx >= 0 ? {idx: best.idx, phase: 2, move: best.move} : null;
  }

  root.EKLogic = {gen, toID, fixMove, mkMon, speedOf, fields, moveLine, run, nextMon, typesOf, eff};
  if (typeof module !== 'undefined') module.exports = root.EKLogic;
})(typeof window !== 'undefined' ? window : globalThis);
// Browser port of eksav.py (+ badge read from eksav_edit.py). parseSave(ArrayBuffer, T) -> {trainer, save_index, badges, party, boxes}
(function (root) {
  const NATURES = ['Hardy', 'Lonely', 'Brave', 'Adamant', 'Naughty', 'Bold', 'Docile', 'Relaxed', 'Impish', 'Lax',
    'Timid', 'Hasty', 'Serious', 'Jolly', 'Naive', 'Modest', 'Mild', 'Quiet', 'Bashful', 'Rash',
    'Calm', 'Gentle', 'Sassy', 'Careful', 'Quirky'];
  const ST = ['atk', 'def', 'spe', 'spa', 'spd'];
  const NAT_MOD = {};
  NATURES.forEach((n, i) => { const p = ST[Math.floor(i / 5)], m = ST[i % 5]; NAT_MOD[n] = p !== m ? [p, m] : [null, null]; });
  const ORDERS = ['GAEM', 'GAME', 'GEAM', 'GEMA', 'GMAE', 'GMEA', 'AGEM', 'AGME', 'AEGM', 'AEMG', 'AMGE', 'AMEG',
    'EGAM', 'EGMA', 'EAGM', 'EAMG', 'EMGA', 'EMAG', 'MGAE', 'MGEA', 'MAGE', 'MAEG', 'MEGA', 'MEAG'];
  const GROWTHS = ['FAST', 'MEDIUM_FAST', 'MEDIUM_SLOW', 'SLOW', 'ERRATIC', 'FLUCTUATING'];
  const key = n => String(n).toLowerCase().replace('nidoran f', 'nidoranf').replace('nidoran m', 'nidoranm').replace(/[^a-z0-9]/g, '');
  const fdiv = (a, b) => Math.floor(a / b);

  function expFor(n, g) {
    const c = n * n * n;
    if (g === 'FAST') return fdiv(4 * c, 5);
    if (g === 'MEDIUM_FAST') return c;
    if (g === 'MEDIUM_SLOW') return Math.max(0, fdiv(6 * c, 5) - 15 * n * n + 100 * n - 140);
    if (g === 'SLOW') return fdiv(5 * c, 4);
    if (g === 'ERRATIC') {
      if (n <= 50) return fdiv(c * (100 - n), 50);
      if (n <= 68) return fdiv(c * (150 - n), 100);
      if (n <= 98) return fdiv(c * fdiv(1911 - 10 * n, 3), 500);
      return fdiv(c * (160 - n), 100);
    }
    if (g === 'FLUCTUATING') {
      if (n <= 15) return fdiv(c * (fdiv(n + 1, 3) + 24), 50);
      if (n <= 36) return fdiv(c * (n + 14), 50);
      return fdiv(c * (fdiv(n, 2) + 32), 50);
    }
    return c;
  }
  function levelFromExp(exp, g) { let lv = 1; while (lv < 100 && expFor(lv + 1, g) <= exp) lv++; return lv; }

  function calcStats(base, ivs, lv, nature) {
    const [p, m] = NAT_MOD[nature];
    const out = {hp: fdiv((2 * base.hp + ivs.hp) * lv, 100) + lv + 10};
    for (const s of ['atk', 'def', 'spa', 'spd', 'spe']) {
      const v = fdiv((2 * base[s] + ivs[s]) * lv, 100) + 5;
      out[s] = s === p ? fdiv(v * 11, 10) : s === m ? fdiv(v * 9, 10) : v;
    }
    if (base.hp === 1) out.hp = 1;
    return out;
  }

  function make(T) {
    const CH = T.chars;
    const text = (u8, a, b) => { let s = ''; for (let i = a; i < b; i++) { const c = u8[i]; if (c === 0xFF) break; s += CH[c] !== undefined ? CH[c] : '?'; } return s.trim(); };
    function moveName(id, spKey, others) {
      const v = T.mv[id];
      if (v === undefined) return '#' + id;
      if (typeof v === 'string') return v;
      const van = v.del;
      if (T.confirmed[van]) return T.confirmed[van];
      const cand = (T.lineNew[spKey] || []).filter(n => !others.includes(n));
      return cand.length === 1 ? cand[0] + '*' : van + '?';
    }
    function parseMon(u8, off, party) {
      const dv = new DataView(u8.buffer, u8.byteOffset + off, party ? 100 : 80);
      const pid = dv.getUint32(0, true), otid = dv.getUint32(4, true);
      if (pid === 0 && otid === 0) return null;
      const k = (pid ^ otid) >>> 0;
      const data = new DataView(new ArrayBuffer(48));
      for (let i = 0; i < 48; i += 4) data.setUint32(i, (dv.getUint32(32 + i, true) ^ k) >>> 0, true);
      const order = ORDERS[pid % 24];
      const sub = {}; for (let i = 0; i < 4; i++) sub[order[i]] = i * 12;
      const G = sub.G, Aa = sub.A, Ee = sub.E, M = sub.M;
      const speciesId = data.getUint16(G, true), item = data.getUint16(G + 2, true), exp = data.getUint32(G + 4, true), friend = data.getUint8(G + 9);
      if (speciesId === 0) return null;
      const moves = [0, 1, 2, 3].map(i => data.getUint16(Aa + i * 2, true));
      const evs = {hp: data.getUint8(Ee), atk: data.getUint8(Ee + 1), def: data.getUint8(Ee + 2), spe: data.getUint8(Ee + 3), spa: data.getUint8(Ee + 4), spd: data.getUint8(Ee + 5)};
      const w = data.getUint32(M + 4, true);
      const ivs = {hp: w & 31, atk: w >>> 5 & 31, def: w >>> 10 & 31, spe: w >>> 15 & 31, spa: w >>> 20 & 31, spd: w >>> 25 & 31};
      const egg = (w >>> 30) & 1, abilSlot = (w >>> 31) & 1;
      const metLoc = data.getUint8(M + 1), origin = data.getUint16(M + 2, true);
      const sp = T.sp[speciesId] || ['#' + speciesId, 'MEDIUM_FAST'];
      const name = sp[0];
      const nk = key(name);
      const ek = T.ek[nk];
      const nature = NATURES[pid % 25];
      let growth = T.growth[nk] || sp[1];
      let lv, lvNote = '';
      if (party) lv = dv.getUint8(84);
      else {
        lv = levelFromExp(exp, growth);
        if (!T.growth[nk]) {
          const hits = [];
          for (const g of GROWTHS) for (let l = 2; l <= 100; l++) if (expFor(l, g) === exp) hits.push([l, g]);
          const ls = new Set(hits.map(h => h[0]));
          if (ls.size === 1) { lv = hits[0][0]; if (hits.length === 1) growth = hits[0][1]; }
          else lvNote = '~';
        }
      }
      const abil = ek ? ek.ab[Math.min(abilSlot, ek.ab.length - 1)] : 'slot' + abilSlot;
      const mv = [];
      for (const m of moves) { if (!m) continue; mv.push(moveName(m, nk, mv)); }
      const mon = {species: name, nickname: text(u8, off + 8, off + 18), level: lv, nature, ability: abil,
        item: item ? (T.it[item] || '') : '', ivs, evs, moves: mv, exp, friendship: friend, egg: !!egg, move_ids: moves.filter(Boolean),
        met: metLoc, metLv: origin & 0x7F, ball: (origin >> 11) & 0xF};
      if (ek) {
        const b = ek.b; mon.stats = calcStats({hp: b[0], atk: b[1], def: b[2], spa: b[3], spd: b[4], spe: b[5]}, ivs, lv, nature);
      }
      if (party) {
        const status = dv.getUint32(80, true);
        const r = i => dv.getUint16(86 + i * 2, true);
        mon.stats = {hp: r(1), atk: r(2), def: r(3), spa: r(5), spd: r(6), spe: r(4)};
        mon.curHP = r(0);
        let st = '';
        if (status & 7) st = 'slp'; else if (status & 8) st = 'psn'; else if (status & 16) st = 'brn'; else if (status & 32) st = 'frz'; else if (status & 64) st = 'par'; else if (status & 128) st = 'tox';
        mon.status = st;
      }
      mon.level_note = lvNote;
      if (!(expFor(lv, growth) <= exp && exp < expFor(lv + 1, growth))) {
        const ok = GROWTHS.filter(g => expFor(lv, g) <= exp && exp < expFor(lv + 1, g));
        growth = ok.length === 1 ? ok[0] : null;
      }
      mon.growth = growth;
      mon.exp_to_next = growth && lv < 100 ? expFor(lv + 1, growth) - exp : null;
      return mon;
    }
    function parse(buf) {
      const u8 = new Uint8Array(buf);
      if (u8.length < 0x1C000) throw new Error('That file is too small to be a Gen 3 save (' + u8.length + ' bytes).');
      const dv = new DataView(buf);
      let best = null;
      for (const slot of [0, 1]) {
        if (dv.getUint32(slot * 0xE000 + 0xFF8, true) !== 0x08012025) continue;
        const idx = dv.getUint32(slot * 0xE000 + 0xFFC, true);
        if (!best || idx > best[1]) best = [slot, idx];
      }
      if (!best) throw new Error("This doesn't look like an Emerald save. Export it from Delta: long-press the game, Manage Save File, Export.");
      const sec = {};
      for (let s = 0; s < 14; s++) {
        const off = best[0] * 0xE000 + s * 0x1000;
        sec[dv.getUint16(off + 0xFF4, true)] = off;
      }
      const trainer = text(u8, sec[0], sec[0] + 7);
      const s1 = sec[1];
      const n = dv.getUint32(s1 + 0x234, true);
      const party = [];
      for (let i = 0; i < Math.min(n, 6); i++) { const m = parseMon(u8, s1 + 0x238 + i * 100, true); if (m) party.push(m); }
      const pc = new Uint8Array(0xF80 * 9);
      for (let i = 0; i < 9; i++) pc.set(u8.subarray(sec[5 + i], sec[5 + i] + 0xF80), i * 0xF80);
      const boxes = [];
      const names = []; for (let i = 0; i < 14; i++) names.push(text(pc, 4 + 420 * 80 + i * 9, 4 + 420 * 80 + (i + 1) * 9));
      for (let bx = 0; bx < 14; bx++) {
        const mons = [];
        for (let s = 0; s < 30; s++) { const m = parseMon(pc, 4 + (bx * 30 + s) * 80, false); if (m) { m.slot = s + 1; mons.push(m); } }
        if (mons.length) boxes.push({box: bx + 1, name: names[bx], mons});
      }
      // badges: flags at SaveBlock1 + 0x1270, FLAG_BADGE01_GET = 0x867
      const badges = [];
      for (let i = 0; i < 8; i++) {
        const f = 0x867 + i, o = 0x1270 + (f >> 3);
        const a = sec[1 + Math.floor(o / 0xF80)] + o % 0xF80;
        badges.push(!!((u8[a] >> (f & 7)) & 1));
      }
      // trainer "beaten" flags: FLAG 0x500 + trainer id, same flag array as the badges
      const beaten = [];
      for (let id = 1; id < 864; id++) {
        const f = 0x500 + id, o = 0x1270 + (f >> 3);
        const a = sec[1 + Math.floor(o / 0xF80)] + o % 0xF80;
        if ((u8[a] >> (f & 7)) & 1) beaten.push(id);
      }
      return {trainer, save_index: best[1], badges, party, boxes, beaten};
    }
    return {parse};
  }
  root.EKSav = {make, NATURES, NAT_MOD, calcStats, expFor};
  if (typeof module !== 'undefined') module.exports = root.EKSav;
})(typeof window !== 'undefined' ? window : globalThis);
{
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const key = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const TYPE_C = {Normal: '#9a9b8f', Fire: '#e8673a', Water: '#3c8be0', Electric: '#e9b520', Grass: '#46a84b', Ice: '#4cc3d6', Fighting: '#c2413b', Poison: '#9450b8',
  Ground: '#c2924a', Flying: '#7b9fe3', Psychic: '#e85d8a', Bug: '#93a524', Rock: '#b09b5e', Ghost: '#6b5a9e', Dragon: '#5a5fd6', Dark: '#5b4e47', Steel: '#7f98a6', '???': '#888'};
const AI_TXT = {1: 'Basic AI', 5: 'Basic AI', 7: 'Tries to KO', 11: 'Sets up turn 1', 15: 'Sets up turn 1', 23: 'Risky AI'};
const BADGE_TXT = ['No badge boosts', 'Badge: Atk', 'Badges: Atk Spe', 'Badges: Atk Spe Def', 'Badges: all boosts'];
const RIVAL_FOR = {Treecko: ['Torchic', 'Combusken', 'Blaziken'], Torchic: ['Mudkip', 'Marshtomp', 'Swampert'], Mudkip: ['Treecko', 'Grovyle', 'Sceptile']};
const STARTER_LINE = {Treecko: ['Treecko', 'Grovyle', 'Sceptile'], Torchic: ['Torchic', 'Combusken', 'Blaziken'], Mudkip: ['Mudkip', 'Marshtomp', 'Swampert']};
const STATN = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'], STATK = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const LKEY = 'ekpocket.v1', GKEY = 'ekpocket.gist';
const clone = o => JSON.parse(JSON.stringify(o));
const pick = (o, ks) => { const r = {}; for (const k of ks) r[k] = o[k]; return r; };

let D, L, SAVP, G = null, toastT;
const mem = {calc: null, needRender: false, afterClose: null, showTrainer: false, encOpen: null, guideQ: '', compare: false};

// ================= storage: on this device first; Claude account copy (Claude app) or GitHub Gist (home-screen app) on top
const STATE_F = ['ti', 'tab', 'active', 'starter', 'deadBox', 'placed', 'lvOver', 'fainted', 'battle', 'dexQ', 'dexF', 'calcOpen', 'run', 'runs', 'guideKey'];
const DEFAULTS = {v: 3, upd: 0, ti: 0, tab: 'battle', active: null, starter: 'auto', deadBox: 14, placed: false, lvOver: {}, fainted: {}, battle: {}, dexQ: '', dexF: 'all', calcOpen: null,
  run: null, runs: [], guideKey: '', save: null, saveUpd: 0, plans: {}, planDel: {}, synced: false};
let localOK = true;
function loadLocal() { try { const o = JSON.parse(localStorage.getItem(LKEY)); return o && typeof o === 'object' ? o : {}; } catch (e) { localOK = false; return {}; } }
const st = Object.assign(clone(DEFAULTS), loadLocal());
function fixShape() {
  for (const k of ['lvOver', 'fainted', 'battle', 'plans', 'planDel']) if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
  if (!Array.isArray(st.runs)) st.runs = [];
  if (!st.run || typeof st.run !== 'object') st.run = newRun();
  for (const k of ['enc', 'beat', 'deaths']) if (!st.run[k] || typeof st.run[k] !== 'object') st.run[k] = {};
  if (!Array.isArray(st.run.snaps)) st.run.snaps = [];
}
function newRun() { const t = Date.now(); return {id: t.toString(36), start: t, enc: {}, beat: {}, deaths: {}, snaps: [], upd: t}; }
fixShape();
let localT;
function writeLocalNow() { clearTimeout(localT); try { localStorage.setItem(LKEY, JSON.stringify(st)); localOK = true; } catch (e) { localOK = false; } }
function saveLocal() { clearTimeout(localT); localT = setTimeout(writeLocalNow, 120); }
function touchState() { st.upd = Date.now(); saveLocal(); Sync.mark('state'); Gist.changed(); }
function touchRun() { st.run.upd = Date.now(); touchState(); }
function touchSave() { st.saveUpd = Date.now(); saveLocal(); Sync.mark('save'); Gist.changed(); }
function touchPlan(n) { saveLocal(); Sync.mark('plan', n); Gist.changed(); }

const SYNC_TXT = {loading: 'Loading', saving: 'Saving', synced: 'Saved', local: 'On device', offline: 'Offline', error: 'Not saved', syncing: 'Syncing', setup: 'Set up sync', pending: 'Saved'};
function setSync(s) {
  Sync.status = s;
  const b = $('#syncBtn'); if (!b) return;
  const shown = s === 'local' && !localOK ? 'error' : s;
  b.className = 'pill sync s-' + shown; $('#syncLbl').textContent = shown === 'synced' && typeof Gist !== 'undefined' && Gist.on() ? 'Synced' : SYNC_TXT[shown] || '';
}
function syncHelp() {
  if (Gist.on()) { Gist.syncNow(true); return; }
  const s = Sync.status;
  const m = s === 'synced' ? 'Everything is saved on this device and backed up to your Claude account.'
    : s === 'saving' ? 'Saving your latest change…'
    : s === 'loading' ? 'Fetching your saved progress from your Claude account. Your changes are kept on this device meanwhile.'
    : s === 'offline' ? "No connection. Changes are saved on this device and will back up when you're online."
    : s === 'error' ? 'Your changes could not be saved here. Use Run → Copy backup to keep them.'
    : 'Saved on this device. To sync your iPhone and iPad, set up GitHub sync on the Run tab.';
  toast(m);
  if (!Sync.refs && Gist.available()) { setTab('run', true); setTimeout(() => { const el = $('#syncCard'); if (el) el.scrollIntoView({block: 'start'}); }, 50); }
}

// ---- Claude account copy (only inside the Claude app, where window.claude exists)
const Sync = {
  refs: null, seen: {}, dirty: {state: false, save: false}, dirtyPlans: new Set(), busy: {}, t: null, status: 'local', retry: 0, loadT: null,
  mark(kind, n) { if (!this.refs) return; if (kind === 'plan') this.dirtyPlans.add(n); else this.dirty[kind] = true; if (this.status !== 'offline') setSync('saving'); this.schedule(900); },
  schedule(ms) { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), ms); },
  flush() {
    if (!this.refs) return;
    if (this.dirty.state && this.seen.state && !this.busy.state) this.write('state', this.refs.state, () => Object.assign({v: 3, upd: st.upd}, pick(st, STATE_F)));
    if (this.dirty.save && this.seen.save && !this.busy.save && st.save) this.write('save', this.refs.save, () => ({upd: st.saveUpd, save: st.save}));
    if (this.seen.plans) for (const n of [...this.dirtyPlans]) { const id = 'p-' + key(n); if (!this.busy[id]) { this.dirtyPlans.delete(n); this.writePlan(n, id); } }
  },
  async write(k, ref, body) {
    this.busy[k] = true; this.dirty[k] = false;
    try { await ref.set(clone(body())); this.retry = 0; } catch (e) { this.dirty[k] = true; this.fail(e); }
    this.busy[k] = false; this.after();
  },
  async writePlan(n, id) {
    this.busy[id] = true;
    const p = st.plans[n];
    const body = p ? Object.assign(clone(p), {name: n}) : {name: n, del: true, upd: st.planDel[n] || Date.now()};
    try { await this.refs.plans.doc(id).set(body); this.retry = 0; } catch (e) { this.dirtyPlans.add(n); this.fail(e); }
    this.busy[id] = false; this.after();
  },
  after() {
    if (!this.refs) return;
    const pending = this.dirty.state || this.dirty.save || this.dirtyPlans.size;
    if (pending) this.schedule(this.retry ? Math.min(30000, 2000 * this.retry) : 300);
    else if (!Object.values(this.busy).some(Boolean) && this.seen.state && this.seen.save && this.seen.plans) setSync('synced');
  },
  fail(e) {
    const c = e && e.code;
    if (['invalid_argument', 'revoked', 'not_granted', 'capability_disabled', 'capability_removed'].includes(c)) { this.refs = null; setSync(c === 'invalid_argument' ? 'error' : 'local'); return; }
    if (c === 'quota_exceeded') { setSync('error'); this.retry = 15; return; }
    this.retry++; setSync('offline');
  },
};
function remoteChanged() {
  fixShape();
  if (!G && st.guideKey && D) unlockGuides(st.guideKey, true).then(ok => { if (ok && !$('#sheet').classList.contains('on')) rerender(); });
  if ($('#sheet').classList.contains('on')) mem.needRender = true; else if (D) rerender();
}
function seenAll() {
  if (Sync.seen.state && Sync.seen.save && Sync.seen.plans) {
    clearTimeout(Sync.loadT);
    if (!st.synced) { st.synced = true; writeLocalNow(); }
    const pending = Sync.dirty.state || Sync.dirty.save || Sync.dirtyPlans.size;
    setSync(pending ? 'saving' : 'synced'); Sync.flush();
  }
}
function onRemoteState(s) {
  const fresh = !s.metadata.fromCache;
  if (!s.exists && !fresh) return;
  if (s.exists) {
    const r = s.data();
    if ((!st.synced && !Sync.seen.state) || (r.upd || 0) > st.upd) {
      for (const k of STATE_F) if (r[k] !== undefined) st[k] = clone(r[k]);
      st.upd = r.upd || 0; fixShape(); saveLocal(); remoteChanged();
    } else if ((r.upd || 0) < st.upd && fresh) Sync.dirty.state = true;
  } else if (st.upd) Sync.dirty.state = true;
  if (fresh && !Sync.seen.state) { Sync.seen.state = true; seenAll(); }
}
function onRemoteSave(s) {
  const fresh = !s.metadata.fromCache;
  if (!s.exists && !fresh) return;
  if (s.exists) {
    const r = s.data();
    if (r.save && (r.upd || 0) > (st.saveUpd || 0)) { st.save = clone(r.save); st.saveUpd = r.upd; saveLocal(); remoteChanged(); }
    else if ((r.upd || 0) < (st.saveUpd || 0) && fresh) Sync.dirty.save = true;
  } else if (st.save) Sync.dirty.save = true;
  if (fresh && !Sync.seen.save) { Sync.seen.save = true; seenAll(); }
}
function onRemotePlans(q) {
  const fresh = !q.metadata.fromCache;
  if (q.empty && !fresh) return;
  let changed = false; const names = new Set();
  for (const d of q.docs) {
    const r = d.data(); if (!r || !r.name) continue;
    const n = r.name; names.add(n);
    const lu = Math.max((st.plans[n] || {}).upd || 0, st.planDel[n] || 0);
    if ((r.upd || 0) > lu) {
      if (r.del) { delete st.plans[n]; st.planDel[n] = r.upd; }
      else { const c = clone(r); delete c.name; delete c.del; st.plans[n] = c; delete st.planDel[n]; }
      changed = true;
    } else if ((r.upd || 0) < lu && fresh) Sync.dirtyPlans.add(n);
  }
  if (fresh) for (const n of Object.keys(st.plans)) if (!names.has(n)) Sync.dirtyPlans.add(n);
  if (changed) { saveLocal(); remoteChanged(); }
  if (fresh && !Sync.seen.plans) { Sync.seen.plans = true; seenAll(); }
  else if (fresh) Sync.schedule(300);
}
async function connectCloud() {
  for (let i = 0; i < 12 && !(window.claude && typeof window.claude.use === 'function'); i++) await new Promise(r => setTimeout(r, 250));
  if (!window.claude || typeof window.claude.use !== 'function') { if (!Gist.on()) setSync(Gist.available() ? 'local' : 'local'); return; }
  setSync('loading');
  Sync.loadT = setTimeout(() => { if (!(Sync.seen.state && Sync.seen.save && Sync.seen.plans)) setSync(Sync.refs ? 'offline' : 'local'); }, 10000);
  let db = null, user = null, uid = null;
  try { [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]); if (db && user) uid = await user.id(); } catch (e) {}
  if (!db || !uid) { clearTimeout(Sync.loadT); setSync('local'); return; }
  try {
    const base = 'data/users/' + uid;
    const sref = db.doc(base + '/state');
    Sync.refs = {state: sref, save: db.doc(base + '/save'), plans: sref.collection('plans')};
  } catch (e) { clearTimeout(Sync.loadT); setSync('local'); return; }
  const err = e => { Sync.fail(e); };
  Sync.refs.state.onSnapshot(onRemoteState, err);
  Sync.refs.save.onSnapshot(onRemoteSave, err);
  Sync.refs.plans.onSnapshot(onRemotePlans, err);
}
addEventListener('pagehide', () => { writeLocalNow(); Sync.flush(); Gist.flushSoon(true); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { writeLocalNow(); Sync.flush(); Gist.flushSoon(true); }
  else Gist.onVisible();
});
addEventListener('online', () => { Sync.retry = 0; Sync.schedule(200); Gist.onVisible(); });

function toast(t, ms) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms || 3200); }
// ================= iPhone <-> iPad sync for the home-screen copy: one secret GitHub Gist holds everything
// per-device view bits (tab, search box, open calc) never sync
const STATE_G = STATE_F.filter(k => !['run', 'runs', 'tab', 'dexQ', 'dexF', 'calcOpen'].includes(k));
const isBeat = v => typeof v === 'number' && v > 0;
// stable JSON (sorted keys) so two devices never disagree just on key order
const canon = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((a, x) => (a[x] = v[x], a), {}) : v);
function runHasContent(r) { return r && (Object.keys(r.enc || {}).length || Object.values(r.beat || {}).some(isBeat) || (r.snaps || []).length); }
function mergeRun(a, b) {
  if (!a) return clone(b); if (!b) return clone(a);
  const r = clone(a);
  for (const k of ['enc', 'beat', 'deaths']) r[k] = r[k] || {};
  for (const [k, v] of Object.entries(b.enc || {})) if (!r.enc[k] || (v.upd || 0) > (r.enc[k].upd || 0)) r.enc[k] = clone(v);
  for (const [k, v] of Object.entries(b.beat || {})) if (!(k in r.beat) || Math.abs(v) > Math.abs(r.beat[k])) r.beat[k] = v;
  for (const [k, v] of Object.entries(b.deaths || {})) if (!r.deaths[k]) r.deaths[k] = clone(v);
  const ts = new Set((r.snaps || []).map(s => s.ts));
  r.snaps = (r.snaps || []).concat((b.snaps || []).filter(s => !ts.has(s.ts)).map(clone)).sort((x, y) => x.ts - y.ts);
  if (b.ended && !r.ended) r.ended = clone(b.ended);
  if ((b.upd || 0) > (a.upd || 0)) for (const k of ['starter', 'name', 'ended']) if (b[k] !== undefined) r[k] = clone(b[k]);
  r.upd = Math.max(a.upd || 0, b.upd || 0);
  return r;
}
function payload() {
  return {v: 3, state: Object.assign({upd: st.upd}, pick(st, STATE_G)), save: {upd: st.saveUpd || 0, save: st.save},
    plans: st.plans, planDel: st.planDel, run: st.run, runs: st.runs};
}
function mergePayload(L, R) {
  if (!R || !R.state) return clone(L);
  const M = {v: 3};
  const empty = P => !((P.save || {}).save) && !runHasContent(P.run) && !(P.runs || []).length && !Object.keys(P.plans || {}).length && !(P.state || {}).placed;
  const lE = empty(L), rE = empty(R);
  // a device with nothing on it yet always takes the other device's progress, however recently it was opened
  const useR = lE !== rE ? lE : (R.state.upd || 0) > (L.state.upd || 0);
  M.state = clone(useR ? R.state : L.state);
  const other = useR ? L.state : R.state;
  if (!M.state.guideKey && other.guideKey) M.state.guideKey = other.guideKey;
  M.save = ((R.save || {}).upd || 0) > ((L.save || {}).upd || 0) ? clone(R.save) : clone(L.save);
  M.plans = {}; M.planDel = {};
  const names = new Set([L.plans, R.plans, L.planDel, R.planDel].flatMap(o => Object.keys(o || {})));
  for (const n of names) {
    const c = [[((L.plans || {})[n] || {}).upd || 0, (L.plans || {})[n]], [((R.plans || {})[n] || {}).upd || 0, (R.plans || {})[n]],
      [(L.planDel || {})[n] || 0, null], [(R.planDel || {})[n] || 0, null]].sort((a, b) => b[0] - a[0])[0];
    if (c[1]) M.plans[n] = clone(c[1]); else M.planDel[n] = c[0];
  }
  const runs = {};
  for (const r of [...(L.runs || []), ...(R.runs || [])]) runs[r.id] = runs[r.id] ? mergeRun(runs[r.id], r) : clone(r);
  // a run that either device has ended can't be the current one
  const live = [L.run, R.run].filter(r => r && !runs[r.id]);
  for (const r of [L.run, R.run]) if (r && runs[r.id]) runs[r.id] = mergeRun(runs[r.id], Object.assign(clone(r), {ended: runs[r.id].ended}));
  let cur;
  if (!live.length) cur = newRun();
  else if (live.length === 1 || live[0].id === live[1].id) cur = live.length === 1 ? clone(live[0]) : mergeRun(live[0], live[1]);
  else {
    const [a, b] = live, ca = runHasContent(a), cb = runHasContent(b);
    if (ca && cb) { // same nuzlocke tracked on both devices before they were linked: combine, keep the older id
      const [o, y] = a.start <= b.start ? [a, b] : [b, a];
      cur = mergeRun(o, y); cur.id = o.id; cur.start = o.start;
    } else cur = clone(cb && !ca ? b : ca && !cb ? a : (a.start <= b.start ? a : b));
  }
  if (runs[cur.id]) delete runs[cur.id];
  M.run = cur; M.runs = Object.values(runs).sort((x, y) => x.start - y.start);
  return M;
}
function applyPayload(M) {
  st.upd = M.state.upd || 0;
  for (const k of STATE_G) if (M.state[k] !== undefined) st[k] = clone(M.state[k]);
  st.save = M.save ? clone(M.save.save) : st.save; st.saveUpd = M.save ? M.save.upd : st.saveUpd;
  st.plans = clone(M.plans); st.planDel = clone(M.planDel); st.run = clone(M.run); st.runs = clone(M.runs);
  fixShape(); writeLocalNow();
}

const Gist = {
  cfg: (() => { try { return JSON.parse(localStorage.getItem(GKEY)) || {}; } catch (e) { return {}; } })(),
  busy: false, pend: false, last: 0, dt: null, iv: null, err: '',
  available() { return /github\.io$|^localhost$|^127\./.test(location.hostname) && typeof fetch === 'function'; },
  on() { return !!(this.cfg.token && this.available()); },
  store() { try { localStorage.setItem(GKEY, JSON.stringify(this.cfg)); } catch (e) {} },
  async api(path, opts = {}) {
    const h = {Authorization: 'Bearer ' + this.cfg.token, Accept: 'application/vnd.github+json'};
    if (opts.body) h['Content-Type'] = 'application/json';
    const r = await fetch('https://api.github.com' + path, Object.assign({}, opts, {headers: h, cache: 'no-store'}));
    if (!r.ok) { const e = new Error('GitHub said ' + r.status); e.status = r.status; throw e; }
    return r.json();
  },
  async read() {
    const g = await this.api('/gists/' + this.cfg.id);
    const f = g.files && g.files['ekpocket.json']; if (!f) return null;
    let txt = f.content;
    if (f.truncated && f.raw_url) txt = await (await fetch(f.raw_url, {cache: 'no-store'})).text();
    try { return JSON.parse(txt); } catch (e) { return null; }
  },
  async connect(token) {
    this.cfg = {token: token.trim()}; this.err = '';
    try {
      const list = await this.api('/gists?per_page=100');
      const g = list.find(x => (x.description || '').startsWith('EK Pocket sync'));
      if (g) this.cfg.id = g.id;
      else {
        const made = await this.api('/gists', {method: 'POST', body: JSON.stringify({description: 'EK Pocket sync (used by the EK Pocket app, do not edit)', public: false, files: {'ekpocket.json': {content: JSON.stringify(payload())}}})});
        this.cfg.id = made.id;
      }
      this.store(); this.start(); await this.syncNow(true);
      return true;
    } catch (e) {
      this.err = e.status === 401 ? 'GitHub rejected that token. Check it was copied in full and has the gist box ticked.' : e.status === 403 ? 'GitHub refused (the token needs the gist permission).' : "Couldn't reach GitHub. Check your connection and try again.";
      this.cfg = {}; this.store(); return false;
    }
  },
  disconnect() { this.cfg = {}; this.store(); clearInterval(this.iv); setSync('local'); },
  async syncNow(manual) {
    if (!this.on()) return;
    if (this.busy) { this.again = true; return; }
    if (navigator.onLine === false) { setSync('offline'); if (manual) toast("You're offline. Everything is saved on this device and will sync when you're back online."); return; }
    this.busy = true; this.pend = false; setSync('syncing');
    try {
      const R = await this.read();
      const L = payload();
      const M = mergePayload(L, R);
      const mj = canon(M);
      const localChanged = mj !== canon(L);
      if (localChanged) { applyPayload(M); remoteChanged(); }
      if (!R || mj !== canon(R)) await this.api('/gists/' + this.cfg.id, {method: 'PATCH', body: JSON.stringify({files: {'ekpocket.json': {content: mj}}})});
      this.last = Date.now(); this.cfg.last = this.last; this.store(); this.err = '';
      setSync('synced');
      if (manual) toast(localChanged ? 'Synced: pulled changes from your other device.' : 'Synced. Your other device gets these changes next time it syncs.');
    } catch (e) {
      this.err = e.status === 401 ? 'Your GitHub token stopped working. Reconnect sync on the Run tab.' : e.status === 404 ? 'The sync gist was deleted. Reconnect sync on the Run tab.' : 'Sync failed. It will try again shortly.';
      setSync(e.status ? 'error' : 'offline');
      if (manual) toast(this.err);
    }
    this.busy = false;
    if (this.again) { this.again = false; setTimeout(() => this.syncNow(), 500); }
    if ($('#syncCard') && st.tab === 'run') drawSyncCard();
  },
  changed() { if (!this.on()) return; this.pend = true; if (!this.busy && navigator.onLine !== false) setSync('pending'); clearTimeout(this.dt); this.dt = setTimeout(() => this.syncNow(), 20000); },
  flushSoon() { if (this.on() && this.pend) this.syncNow(); },
  onVisible() { if (this.on() && Date.now() - this.last > 45000) this.syncNow(); },
  start() {
    if (!this.on()) return;
    clearInterval(this.iv);
    this.iv = setInterval(() => { if (document.visibilityState === 'visible') this.syncNow(); }, 180000);
  },
};
// ================= data helpers
let NUM = {}, CALCN = {}, MOVEN = {}, FAM = {}, LEADERS = [], DEXKEY = {}, TIDX = {}, EVO = {};
let TPOS = {}, TL = [], FIRST_POS = {}, AREA_ENC = {}, MET_NAME = {}, MET_SPECIES = {}, AREA_TR = {};
function indexData() {
  for (const [n, s] of Object.entries(D.species)) { if (s.n) NUM[key(n)] = s.n; CALCN[key(n)] = n; }
  for (const n of D.dexOrder) { NUM[key(n)] = D.dex[n].num; DEXKEY[key(n)] = n; }
  NUM.deoxysattack = NUM.deoxysdefense = NUM.deoxysspeed = 386;
  for (const n of Object.keys(D.moves)) MOVEN[key(n)] = n;
  Object.assign(MOVEN, {faintattack: 'Feint Attack', hijumpkick: 'High Jump Kick', smellingsalt: 'Smelling Salts', xscissors: 'X-Scissor', vicegrip: 'Vise Grip'});
  const parent = {};
  const find = k => parent[k] && parent[k] !== k ? (parent[k] = find(parent[k])) : k;
  for (const n of D.dexOrder) for (const e of D.dex[n].evo) {
    const m = e.match(/volves? into (\S+(?: \S+)?) (?:at|via|if|with|when|by)/i) || e.match(/volves? into ([A-Z][\w.'’-]+)/);
    if (m) {
      const to = DEXKEY[key(m[1])] || DEXKEY[key(m[1].split(' ')[0])];
      if (to) { (EVO[n] = EVO[n] || []).push({to, txt: e, lv: +((e.match(/level (\d+)/i) || [])[1] || 0)}); const a = find(key(n)), b = find(key(to)); if (a !== b) parent[b] = a; }
    }
  }
  for (const n of D.dexOrder) FAM[key(n)] = find(key(n));
  D.trainers.forEach((t, i) => { TIDX[t.n] = i; if (/^Leaders? /.test(t.n) && !/#1 /.test(t.n)) LEADERS.push(i); });
  TL = D.tl;
  TL.forEach((e, p) => { if (e.k === 't') { TPOS[e.i] = p; (AREA_TR[e.a] = AREA_TR[e.a] || []).push(e.i); } if (e.k === 'e' && FIRST_POS[e.m] == null) FIRST_POS[e.m] = p; });
  D.splits.forEach(s => s.pos = TPOS[s.leader]);
  D.areas.forEach((a, i) => {
    if (!a.enc && !a.gifts) return;
    (AREA_ENC[a.met] = AREA_ENC[a.met] || []).push(i);
    if (!MET_NAME[a.met]) MET_NAME[a.met] = a.n.replace(/\s*\((South|North|Optional)\)/, '');
  });
  for (const m in AREA_ENC) {
    const sp = [];
    for (const ai of AREA_ENC[m]) { for (const [, , list] of D.areas[ai].enc || []) for (const [, s] of list) sp.push(normSp(s)); for (const [, s] of D.areas[ai].gifts || []) sp.push(normSp(s)); }
    MET_SPECIES[m] = [...new Set(sp)];
  }
}
const titleCase = s => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])\w/g, c => c.toUpperCase()) : s;
function normSp(s) { const t = titleCase(String(s).trim()); return DEXKEY[key(t.replace(/\((m|f)\)/i, (x, g) => g))] || DEXKEY[key(t)] || t; }
const numOf = n => NUM[key(n)] || NUM[key(String(n).replace(/\(.*?\)/, ''))] || 0;
const calcName = n => CALCN[key(n)] || n;
const mvName = n => MOVEN[key(String(n).replace(/[*?]$/, ''))] || String(n).replace(/[*?]$/, '');
const mvInfo = n => D.moves[mvName(n)] || null;
const typesOf = n => (D.species[calcName(n)] || {}).t || ['???'];
const famOf = sp => FAM[key(normSp(sp))] || key(sp);

function spr(name, px = 64, cls = '') {
  const n = typeof name === 'number' ? name : numOf(name);
  if (!n) return `<i class="spr ${cls}" style="width:${px}px;height:${px}px;background:none"></i>`;
  const i = n - 1, c = i % 20, r = Math.floor(i / 20), k = px / 64;
  return `<i class="spr ${cls}" style="width:${px}px;height:${px}px;background-size:${1280 * k}px auto;background-position:${-c * px}px ${-r * px}px"></i>`;
}
const tyb = t => `<span class="ty" style="background:${TYPE_C[t] || '#888'}">${esc(t)}</span>`;
function mchip(m, extra = '') {
  const i = mvInfo(m); const t = i ? i.t : '???';
  const bp = i && i.bp ? `<small>${i.bp}</small>` : '';
  return `<span class="tc" style="background:${TYPE_C[t] || '#888'}" ${extra}><span>${esc(String(m).replace(/[*?]$/, ''))}</span>${bp}</span>`;
}

// ================= my mons
const monKey = m => [m.species, m.nickname, m.nature, STATK.map(k => m.ivs[k]).join('.')].join('|');
function curSave() { return st.save || D.lastSave; }
function myMons() {
  const s = curSave(); if (!s) return [];
  const out = s.party.map((m, i) => ({id: 'p' + i, k: monKey(m), m, loc: 'Party', party: true}));
  for (const b of s.boxes) for (const m of b.mons) out.push({id: `b${b.box}-${m.slot}`, k: monKey(m), m, loc: `Box ${b.box}`, dead: b.box === st.deadBox});
  return out;
}
const alive = () => myMons().filter(x => !x.dead && !x.m.egg);
function activeMon() { const a = alive(); return a.find(x => x.k === st.active) || a[0] || null; }
const label = m => m.nickname && key(m.nickname) !== key(m.species) ? `${m.nickname}` : m.species;
const lvOf = x => st.lvOver[x.k] || x.m.level;
function statsOf(x) {
  const lv = lvOf(x), m = x.m;
  if (lv === m.level && m.stats) return m.stats;
  const e = D.sav.ek[key(m.species)]; if (!e) return m.stats;
  const b = e.b; return window.EKSav.calcStats({hp: b[0], atk: b[1], def: b[2], spa: b[3], spd: b[4], spe: b[5]}, m.ivs, lv, m.nature);
}
function bat(t, create) {
  let b = st.battle[t.n];
  if (!b && create) b = st.battle[t.n] = {me: {}, foe: {}, f: {}};
  return b || {me: {}, foe: {}, f: {}};
}
function sideState(t, side, id) { const b = bat(t, true); return b[side][id] || (b[side][id] = {}); }
function meInput(x, t, over = {}) {
  const m = x.m, lv = lvOf(x);
  const o = {species: calcName(m.species), level: lv, nature: m.nature, ivs: m.ivs, ability: m.ability, item: m.item, moves: m.moves.map(mvName), status: m.status || ''};
  if (x.party && m.curHP != null && lv === m.level) o.curHP = m.curHP;
  const s = t && bat(t).me[x.k];
  if (s) { if (s.hp != null) o.curHP = s.hp; if (s.st != null) o.status = s.st; if (s.b) o.boosts = s.b; }
  return Object.assign(o, over);
}
function foeInput(m, t, j, over = {}) {
  const o = {species: m.s, level: m.l, nature: m.n, ability: m.a, item: m.i, moves: m.m, hpPct: 100};
  if (m.iv) o.ivs = {hp: m.iv[0], atk: m.iv[1], def: m.iv[2], spa: m.iv[3], spd: m.iv[4], spe: m.iv[5]};
  const s = t && bat(t).foe[j];
  if (s) { if (s.hp != null) { o.curHP = s.hp; delete o.hpPct; } if (s.st) o.status = s.st; if (s.b) o.boosts = s.b; }
  return Object.assign(o, over);
}
function fieldOf(t) {
  const f = bat(t).f;
  return {weather: f.weather != null ? (f.weather || undefined) : t.w, badges: t.b, doubles: !!t.d, myReflect: !!f.myRef, myLightScreen: !!f.myLS, foeReflect: !!f.foeRef, foeLightScreen: !!f.foeLS};
}
function hpFrac(x, t) {
  const o = meInput(x, t); const s0 = statsOf(x); const mx = s0 ? s0.hp : 1;
  return o.curHP != null ? Math.max(0, Math.min(1, o.curHP / mx)) : 1;
}

// ================= trainers, splits, progress
function starterPick() {
  if (st.starter !== 'auto') return st.starter;
  const all = myMons().map(x => x.m.species);
  for (const [s, line] of Object.entries(STARTER_LINE)) if (all.some(n => line.includes(n))) return s;
  return null;
}
function visible(i) {
  const t = D.trainers[i]; const m = t.n.match(/\[(\w+)\]$/);
  const sp = starterPick();
  if (!m || !sp || m[1] === 'Tag') return true;
  return RIVAL_FOR[sp].includes(m[1]);
}
// trainers in game (timeline) order
let ORDER = null;
const order = () => ORDER || (ORDER = TL.filter(e => e.k === 't').map(e => e.i));
function nextVisible(i, dir) {
  const o = order(); let p = o.indexOf(i);
  do { p += dir; } while (p >= 0 && p < o.length && !visible(o[p]));
  return p >= 0 && p < o.length ? o[p] : null;
}
function splitIdx(i) { const p = TPOS[i]; const k = D.splits.findIndex(s => s.pos >= p); return k < 0 ? D.splits.length - 1 : k; }
function splitTrainers(k) {
  const lo = k ? D.splits[k - 1].pos : -1, hi = D.splits[k].pos;
  return order().filter(i => TPOS[i] > lo && TPOS[i] <= hi && visible(i));
}
const beaten = n => isBeat(st.run.beat[n]);
function capFor(i) {
  const li = LEADERS.find(x => TPOS[x] >= TPOS[i]); if (li == null) return null;
  const n = key(D.trainers[li].n.replace(/^Leaders? (#\d )?/, ''));
  const c = D.caps.find(([nm]) => n.includes(key(nm)) || key(nm).includes(n));
  return c ? {cap: c[1], who: c[0]} : {cap: null, who: D.trainers[li].n.replace(/^Leaders? (#\d )?/, '')};
}
function badgesOf(s) { return s && s.badges ? s.badges.filter(Boolean).length : null; }
function placeAtProgress() {
  // first unbeaten trainer after the furthest one you've beaten, but never past the next gym your badges allow
  const nb = badgesOf(st.save);
  const o = order();
  let far = -1;
  o.forEach((i, j) => { if (beaten(D.trainers[i].n)) far = j; });
  if (nb != null) {
    const prevLeader = nb > 0 && LEADERS[nb - 1] != null ? o.indexOf(LEADERS[nb - 1]) : -1;
    far = Math.max(far, prevLeader);
    const nextLeader = LEADERS[nb] != null ? o.indexOf(LEADERS[nb]) : o.length - 1;
    far = Math.min(far, nextLeader - 1);
  }
  let j = far + 1;
  while (j < o.length - 1 && (!visible(o[j]) || beaten(D.trainers[o[j]].n))) j++;
  st.ti = o[Math.min(j, o.length - 1)];
}

// ================= encounters (one per met location; delayed ones come back when you revisit)
const encOf = m => st.run.enc[m];
function lastBeatenPosBefore(p) {
  let best = -1;
  for (const [n, v] of Object.entries(st.run.beat)) if (isBeat(v)) { const i = TIDX[n]; if (i != null && TPOS[i] < p && TPOS[i] > best) best = TPOS[i]; }
  return best;
}
function pendingEnc(ti) {
  const p = TPOS[ti];
  let prevT = -1; for (let q = p - 1; q >= 0; q--) if (TL[q].k === 't') { prevT = q; break; }
  // only what opened up since the trainer before this one is "new"; anything older is an unlogged earlier encounter
  const from = Math.max(lastBeatenPosBefore(p), prevT);
  const list = [], seen = new Set();
  for (let q = from + 1; q < p; q++) {
    const e = TL[q]; if (e.k !== 'e' || seen.has(e.m)) continue;
    const r = encOf(e.m);
    if (!r && FIRST_POS[e.m] === q) { list.push({m: e.m, q, again: false}); seen.add(e.m); }
    else if (r && r.s === 'delayed' && FIRST_POS[e.m] !== q) { list.push({m: e.m, q, again: true}); seen.add(e.m); }
  }
  const earlier = Object.keys(FIRST_POS).filter(m => FIRST_POS[m] <= from && !encOf(m));
  return {list, earlier};
}
function ownedFams() {
  const f = new Set();
  for (const x of myMons()) f.add(famOf(x.m.species));
  for (const r of Object.values(st.run.enc)) if (r.mon) f.add(famOf(r.mon));
  return f;
}
function setEnc(m, s, mon, extra) {
  st.run.enc[m] = Object.assign({s, upd: Date.now(), at: D.trainers[st.ti].n}, mon ? {mon} : {}, extra || {});
  touchRun();
}

// ================= tips written from the data (always available, even when guides are locked)
const ITEM_TIP = {'Quick Claw': '~20% to move first', 'BrightPowder': '~10% more misses', 'Lax Incense': '~10% more misses',
  'Focus Band': '~10% to live at 1 HP', "King's Rock": 'can flinch', 'Scope Lens': 'high crit rate', 'Choice Band': '1.5x Atk, locked in',
  'Leftovers': 'heals 1/16 a turn', 'Shell Bell': 'heals off its hits', 'Sitrus Berry': '+30 HP below half', 'Lum Berry': 'cures first status',
  'Chesto Berry': 'wakes up once', 'Liechi Berry': '+1 Atk at 1/4 HP: OHKO it', 'Salac Berry': '+1 Spe at 1/4 HP', 'Petaya Berry': '+1 SpA at 1/4 HP',
  'Ganlon Berry': '+1 Def at 1/4 HP', 'Apicot Berry': '+1 SpD at 1/4 HP', 'White Herb': 'undoes first stat drop', 'Thick Club': '2x Atk', 'Light Ball': '2x SpA',
  'Macho Brace': 'half Speed', 'Soul Dew': '1.5x SpA and SpD', 'DeepSeaTooth': '2x SpA', 'DeepSeaScale': '2x SpD'};
const MOVE_TIP = {
  boom: [['Explosion', 'Self-Destruct'], "can boom; can't if it's out last"],
  prio: [['Quick Attack', 'Extreme Speed', 'ExtremeSpeed', 'Mach Punch', 'Shadow Sneak', 'Ice Shard', 'Fake Out'], 'priority, always used for a kill'],
  slow: [['Thunder Wave', 'Rock Tomb', 'Icy Wind', 'Glare', 'Stun Spore', 'Mud Shot', 'Scary Face', 'String Shot', 'Cotton Spore'], "used first if you're faster"],
  sleep: [['Hypnosis', 'Sleep Powder', 'Spore', 'Sing', 'Lovely Kiss', 'GrassWhistle', 'Grasswhistle', 'Yawn'], 'sleep: Chesto/Lum'],
  burn: [['Will-O-Wisp'], 'burn: Rawst/Lum'],
  setup: [['Swords Dance', 'Dragon Dance', 'Calm Mind', 'Bulk Up', 'Belly Drum', 'Curse', 'Agility', 'Growth', 'Tail Glow', 'Cosmic Power'], 'sets up: no free turns'],
  bounce: [['Counter', 'Mirror Coat'], 'reflects damage'],
  trap: [['Mean Look', 'Block', 'Spider Web'], 'traps you'],
  perish: [['Perish Song', 'Destiny Bond'], 'takes you with it'],
  heal: [['Recover', 'Softboiled', 'Slack Off', 'Milk Drink', 'Rest', 'Moonlight', 'Morning Sun', 'Synthesis'], '~50% heals if slower'],
  fixed: [['Endeavor', 'Super Fang', 'Seismic Toss', 'Night Shade', 'Dragon Rage', 'SonicBoom'], 'fixed damage'],
  ohko: [['Sheer Cold', 'Guillotine', 'Horn Drill'], 'OHKO move'],
  swap: [['Skill Swap', 'Trick', 'Encore', 'Baton Pass'], 'disruptive support'],
};
const ABIL_TIP = {'Arena Trap': 'traps grounded mons', 'Shadow Tag': 'you can\'t switch out', 'Magnet Pull': 'traps Steel types', 'Intimidate': '-1 Atk when it comes in',
  'Wonder Guard': 'only super-effective hits land', 'Speed Boost': '+1 Spe every turn', 'Huge Power': 'double Attack', 'Pure Power': 'double Attack', 'Guts': 'stronger if statused',
  'Truant': 'acts every other turn', 'Static': 'contact can paralyse', 'Flame Body': 'contact can burn', 'Effect Spore': 'contact can status', 'Rough Skin': 'contact hurts you',
  'Volt Absorb': 'Electric moves heal it', 'Water Absorb': 'Water moves heal it', 'Flash Fire': 'immune to Fire', 'Levitate': 'immune to Ground', 'Synchronize': 'passes status back',
  'Drizzle': 'sets rain', 'Drought': 'sets sun', 'Sand Stream': 'sets sand', 'Shell Armor': 'no crits', 'Battle Armor': 'no crits', 'Thick Fat': 'halves Fire/Ice'};
const ALL_TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel'];
function weakTo(sp) { const ty = typesOf(sp); return ALL_TYPES.filter(a => L.eff(a, ty) > 1).map(a => L.eff(a, ty) > 2 ? a + ' x4' : a); }
function tipsFor(t) {
  const out = [];
  const lead = t.m[0], f = fieldOf(t);
  out.push({k: 'lead', x: `Leads ${lead.s} Lv${lead.l}${t.d && t.m[1] ? ` + ${t.m[1].s}` : ''}. Weak to ${weakTo(lead.s).join(', ') || 'nothing'}.`});
  if (f.weather === 'Sun') out.push({k: 'field', x: 'Permanent sun: Fire up, Water down, Chlorophyll fast. Solar Beam AI quirk.'});
  if (f.weather === 'Rain') out.push({k: 'field', x: 'Permanent rain: Water up, Fire down, Swift Swim fast.'});
  if (f.weather === 'Sand') out.push({k: 'field', x: 'Sandstorm chips anything not Rock, Ground or Steel.'});
  if (t.d) {
    out.push({k: 'field', x: 'Double battle: watch partner combos.'});
    const air = t.m.some(m => typesOf(m.s).includes('Flying') || m.a === 'Levitate');
    const eq = t.m.filter(m => m.m.some(x => ['Earthquake', 'Magnitude', 'Surf', 'Explosion', 'Self-Destruct'].includes(x)));
    if (air && eq.length) out.push({k: 'field', x: `${eq.map(m => m.s).join(', ')}: spread moves weighted up next to a Flying/Levitate partner.`});
  }
  if (t.ai === 11 || t.ai === 15) out.push({k: 'ai', x: 'Set-up AI: boosts or status turn 1.'});
  if (t.ai === 23) out.push({k: 'ai', x: 'Risky AI: booms and gambles far more.'});
  for (const m of t.m) {
    const bits = [];
    if (m.i && ITEM_TIP[m.i]) bits.push(`@${m.i}: ${ITEM_TIP[m.i]}`);
    if (m.a && ABIL_TIP[m.a]) bits.push(`${m.a}: ${ABIL_TIP[m.a]}`);
    for (const [moves, tip] of Object.values(MOVE_TIP)) { const hit = m.m.filter(x => moves.includes(x)); if (hit.length) bits.push(`${hit.join('/')}: ${tip}`); }
    if (f.weather === 'Sun' && m.m.includes('Solar Beam')) bits.push('one-turn Solar Beam');
    if (bits.length) out.push({k: 'mon', s: m.s, x: bits.join(' · ')});
  }
  const me = activeMon();
  if (me) {
    try {
      const sMe = L.speedOf(L.mkMon(meInput(me, t)), t.b >= 2, f.weather);
      const faster = t.m.filter((m, j) => L.speedOf(L.mkMon(foeInput(m, t, j)), false, f.weather) > sMe).map(m => m.s);
      out.push({k: 'speed', x: faster.length ? `Faster than your ${label(me.m)} (${sMe}): ${faster.join(', ')}.` : `Your ${label(me.m)} (${sMe}) outspeeds them all.`});
    } catch (e) {}
  }
  if (out.filter(o => o.k === 'mon').length === 0) out.splice(1, 0, {k: 'note', x: 'No hax items, priority, booms or traps.'});
  return out;
}
// ================= battle tab: a checklist of encounters and trainers in game order
function koShort(t) { return String(t || '').replace('guaranteed ', '').replace(' chance to ', ' ').replace('possible ', '').replace(' after Sitrus Berry recovery', ' (Sitrus)').replace(' after Leftovers recovery', ' (Lefties)'); }
function step(dir) {
  const n = nextVisible(st.ti, dir); if (n == null) return;
  st.ti = n; mem.showTrainer = false; mem.encOpen = null; touchState(); renderBattle(); window.scrollTo({top: 0});
}
function beatToggle() {
  const t = D.trainers[st.ti]; const was = beaten(t.n);
  st.run.beat[t.n] = was ? -Date.now() : Date.now(); touchRun();
  if (!was) {
    const n = nextVisible(st.ti, 1);
    toast(`Beat ${t.n}` + (n != null ? '' : ' · that was the last trainer!'));
    if (n != null) { st.ti = n; mem.showTrainer = false; touchState(); }
  }
  renderBattle(); window.scrollTo({top: 0});
}
function splitBar() {
  const k = splitIdx(st.ti), tr = splitTrainers(k), done = tr.filter(i => beaten(D.trainers[i].n)).length;
  const cap = capFor(st.ti);
  return `<button class="split" data-act="pick" aria-label="All trainers by split"><span class="sl"><b>${esc(D.splits[k].n)} split</b> · ${tr.length - done} of ${tr.length} left${cap && cap.cap ? ` · cap ${cap.cap}` : ''}</span><span class="sbar"><i style="width:${tr.length ? Math.round(100 * done / tr.length) : 0}%"></i></span></button>`;
}
function guidePicks(m) {
  const s = new Set(); if (!G || !G.enc || !G.enc[m]) return s;
  const want = new Set(G.enc[m].pick.map(x => x.toLowerCase()));
  for (const sp of MET_SPECIES[m] || []) if (want.has(sp.toLowerCase())) s.add(sp);
  return s;
}
function encChip(s, p, own, picks, m) {
  const sp = normSp(s), dupe = own.has(famOf(sp)), pk = !dupe && picks.has(sp);
  return `<button class="ec${dupe ? ' dupe' : ''}${pk ? ' pick' : ''}" data-encpick="${esc(sp)}" data-m="${esc(m)}">${spr(sp, 40)}<span>${esc(sp)}</span><span class="p">${esc(p)}</span>${dupe ? '<span class="dt">dupe</span>' : pk ? '<span class="dt g">pick</span>' : ''}</button>`;
}
function encNotes(m) {
  const out = [];
  for (const ai of AREA_ENC[m]) {
    for (const n of D.areas[ai].no || []) out.push(n);
    for (const e of TL) if (e.k === 'n' && e.a === ai && /encounter|delay|fish|rod/i.test(e.t)) out.push(e.t);
  }
  return [...new Set(out)];
}
function encCard(e) {
  const m = e.m, own = ownedFams(), picks = guidePicks(m);
  let rows = ''; const sigs = new Set();
  for (const ai of AREA_ENC[m]) {
    const a = D.areas[ai];
    for (const [mth, lv, list] of a.enc || []) {
      const sig = mth + lv + JSON.stringify(list); if (sigs.has(sig)) continue; sigs.add(sig);
      rows += `<div class="em"><div class="emh">${esc(mth)} <span class="mut">Lv ${esc(lv)}${a.n.replace(/\s*\((South|North)\)/, '') !== MET_NAME[m] ? ' · ' + esc(a.n) : ''}</span></div><div class="encg">${list.map(([p, s]) => encChip(s, p + '%', own, picks, m)).join('')}</div></div>`;
    }
    for (const [lv, s] of a.gifts || []) rows += `<div class="em"><div class="emh">Gift <span class="mut">${esc(/^\d+$/.test(lv) ? 'Lv ' + lv : lv)}</span></div><div class="encg">${encChip(s, 'gift', own, picks, m)}</div></div>`;
  }
  const notes = encNotes(m);
  const gs = G && G.enc && G.enc[m] ? forMe(G.enc[m].tips) : [];
  const r = encOf(m);
  let act;
  if (mem.encOpen === m) {
    const opts = (MET_SPECIES[m] || []).concat(D.dexOrder.filter(x => !(MET_SPECIES[m] || []).includes(x)));
    act = `<div class="ein"><input type="text" id="encIn" list="encDl" placeholder="Which Pokémon did you get?" value="${esc(mem.encVal || '')}" autocomplete="off" autocapitalize="words"><datalist id="encDl">${opts.map(o => `<option value="${esc(o)}">`).join('')}</datalist>
      <div class="row"><button class="btn pri grow" data-act="enc-save" data-m="${esc(m)}">Log catch</button><button class="btn" data-act="enc-cancel">Cancel</button></div></div>`;
  } else {
    act = `<div class="eact"><button class="btn pri" data-act="enc-caught" data-m="${esc(m)}">Caught…</button><button class="btn" data-act="enc-delay" data-m="${esc(m)}">${r && r.s === 'delayed' ? 'Still delaying' : 'Delay'}</button><button class="btn" data-act="enc-missed" data-m="${esc(m)}">Missed</button></div>`;
  }
  return `<section class="enc-card" id="enc-${esc(m)}">
    <div class="ech"><span class="tag${e.again ? ' again' : ''}">${e.again ? 'Delayed encounter' : 'New encounter'}</span><b>${esc(MET_NAME[m])}</b></div>
    ${e.again ? `<p class="mut sm">You delayed this one and you're back here now.</p>` : ''}
    ${rows}
    ${notes.length || gs.length ? `<ul class="gl enote">${gs.map(gl).join('')}${notes.map(gl).join('')}</ul>` : ''}
    ${G ? '' : `<p class="mut sm">Unlock the guides (Guides tab) for tips here.</p>`}
    <p class="mut sm">Tap a Pokémon to log it. Gold = recommended, grey = dupe.</p>
    ${act}</section>`;
}
function delayedChip() {
  const d = Object.entries(st.run.enc).filter(([, r]) => r.s === 'delayed');
  if (!d.length) return '';
  return `<button class="dchip" data-act="delayed">Delayed: ${d.map(([m]) => esc(MET_NAME[m] || m)).join(', ')} ›</button>`;
}
function levelRow(me) {
  if (!me) return '';
  const lv = lvOf(me), cap = capFor(st.ti);
  return `<div class="lvrow"><span class="nm">${esc(label(me.m))}</span><div class="stp" data-lvq="${esc(me.k)}"><button data-d="-1" aria-label="Level down">−</button><b>Lv ${lv}</b><button data-d="1" aria-label="Level up">+</button></div>${lv !== me.m.level ? `<span class="mut sm">save ${me.m.level}</span>` : ''}<span class="grow"></span>${cap && cap.cap ? `<button class="btn sm" data-act="tocap">Party → ${cap.cap}</button>` : ''}</div>`;
}
function renderBattle() {
  const t = D.trainers[st.ti];
  const pend = pendingEnc(st.ti);
  let h = splitBar() + delayedChip();
  h += pend.list.map(encCard).join('');
  if (pend.earlier.length) h += `<button class="encmore" data-act="earlier">${pend.earlier.length} earlier encounter${pend.earlier.length > 1 ? 's' : ''} not logged ›</button>`;
  if (pend.list.length && !mem.showTrainer) {
    h += `<button class="nextup" data-act="showtr"><span class="mut">Then</span>${spr(t.m[0].s, 32)}<b>${esc(t.n)}</b><span class="mut grow">${esc(t.a)}</span><span>▾</span></button>`;
    $('#v-battle').innerHTML = h;
    return;
  }
  const cap = capFor(st.ti);
  const totalXp = t.m.reduce((a, m) => a + m.x, 0);
  const dead = new Set(st.fainted[t.n] || []);
  const me = activeMon();
  const plan = st.plans[t.n];
  const b = bat(t); const f = fieldOf(t);
  const touched = dead.size || Object.keys(b.me).length || Object.keys(b.foe).length || Object.keys(b.f).length;
  const isB = beaten(t.n);
  const chips = [];
  if (f.weather) chips.push(`<span class="chip w-${f.weather}">${f.weather === 'Sun' ? '☀' : f.weather === 'Rain' ? '☂' : f.weather === 'Hail' ? '❄' : '≋'} ${f.weather}</span>`);
  if (t.d) chips.push(`<span class="chip dbl">Doubles</span>`);
  chips.push(`<span class="chip">${AI_TXT[t.ai] || 'AI ' + t.ai}</span>`);
  chips.push(`<span class="chip">${BADGE_TXT[t.b] || ''}</span>`);
  if (cap && cap.cap) chips.push(`<span class="chip cap">Cap ${cap.cap} · ${esc(cap.who)}</span>`);
  const mine = alive();
  h += `<div class="th${isB ? ' done' : ''}">
    <div class="thnav"><button class="navb" data-act="prev" aria-label="Previous trainer">‹</button>
      <button class="tname" data-act="pick"><span class="n">${esc(t.n)}</span><span class="a">${esc(t.a)} ▾</span></button>
      <button class="navb" data-act="next" aria-label="Next trainer">›</button></div>
    <div class="tchips">${chips.join('')}</div>
    ${t.no ? `<div class="tnote">${t.no.map(esc).join('<br>')}</div>` : ''}
    <button class="beat${isB ? ' on' : ''}" data-act="beat">${isB ? '✓ Beaten · tap to undo' : 'Beat · next trainer ›'}</button></div>`;
  if (plan) h += planCard(t, plan);
  else h += `<button class="planbtn" data-act="plan">＋ Plan this fight</button>`;
  h += `<div class="mine"><div class="hd"><span>Your mons <span class="ptyk"><i></i>party</span></span><span>${st.save ? 'from your save' : curSave() ? 'from your last save' : ''}</span></div><div class="strip${mine.length > 4 ? ' two' : ''}" id="mstrip">`;
  if (!curSave()) h += `<button class="mm more" data-act="load" style="width:auto;padding:10px 14px">Load your .sav to see calcs vs your team</button>`;
  for (const x of mine) h += monTile(x, me && x.k === me.k, t, mine.length > 4 ? 40 : 48);
  h += `</div>${levelRow(me)}</div>`;
  h += `<div class="foes">`;
  t.m.forEach((m, j) => {
    const nx = me && !dead.has(j) ? L.nextMon(t.m, dead, j, {species: calcName(me.m.species), ability: me.m.ability}, f.weather) : null;
    const fs = b.foe[j] || {};
    const mods = [];
    if (fs.hp != null) { try { const mx = L.mkMon(foeInput(m)).maxHP(); mods.push(`HP ${Math.round(100 * fs.hp / mx)}%`); } catch (e) {} }
    if (fs.st) mods.push(fs.st.toUpperCase());
    if (fs.b) for (const [k, v] of Object.entries(fs.b)) mods.push(`${STATN[STATK.indexOf(k)]} ${v > 0 ? '+' : ''}${v}`);
    h += `<article class="foe${dead.has(j) ? ' dead' : ''}" data-j="${j}">
      ${j === 0 || (t.d && j === 1) ? '<span class="lead">LEAD</span>' : ''}
      <div class="ft">${spr(m.s, 64)}
        <div><div class="nm">${esc(m.s)}<span class="lv">Lv${m.l}</span></div>
          <div class="meta">${m.i ? `<b>${esc(m.i)}</b> · ` : ''}${esc(m.a)} · ${esc(m.n)}${m.iv ? ` · IVs ${m.iv.every(v => v === m.iv[0]) ? m.iv[0] : m.iv.join('/')}` : ''}</div>
          <div class="meta">${typesOf(m.s).map(tyb).join(' ')}${mods.length ? ` <span class="modc">${mods.map(esc).join(' · ')}</span>` : ''}</div></div>
        <div class="side"><span class="xp">+${m.x}</span><button class="kobtn" data-act="ko" aria-label="Mark fainted">${dead.has(j) ? '✕' : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a7 7 0 0 0-7 7v3l2 2v3h3v-2h4v2h3v-3l2-2v-3a7 7 0 0 0-7-7z"/><circle cx="9" cy="11" r="1.5" fill="currentColor"/><circle cx="15" cy="11" r="1.5" fill="currentColor"/></svg>'}</button></div></div>
      <div class="mvs">${m.m.map(x => mchip(x)).join('')}</div>
      ${m.dz ? `<div class="dz">${m.dz.map(d => `<span>${esc(d)}</span>`).join('')}</div>` : ''}
      <div class="sum" data-sum="${j}">${me ? '<span class="mut">Calculating…</span>' : ''}</div>
      ${nx ? `<div class="nx"><span class="ar">If KO'd →</span>${spr(t.m[nx.idx].s, 32)}<b>${esc(t.m[nx.idx].s)}</b><span class="ph" title="Phase ${nx.phase}">P${nx.phase}</span><span class="mut" style="font-size:12px">${esc(nx.move || '')}</span></div>` : ''}
    </article>`;
  });
  if (t.d) h += `<p class="mut" style="font-size:12.5px;margin:8px 4px 0">Doubles: the next-mon guesses use your selected mon as the one on the field.</p>`;
  h += `</div><div class="tot"><span>Total EXP <b>+${totalXp.toLocaleString()}</b></span>${touched ? '<button class="resetk" data-act="resetko">Reset fight</button>' : ''}</div>`;
  $('#v-battle').innerHTML = h;
  const ms = $('#mstrip'), on = ms && ms.querySelector('.mm.on');
  if (on) ms.scrollLeft = Math.max(0, on.offsetLeft - ms.clientWidth / 2 + on.offsetWidth / 2);
  if (me) setTimeout(() => fillSums(t, me), 0);
}
function partyToCap() {
  const cap = capFor(st.ti); if (!cap || !cap.cap) return;
  const warn = []; let n = 0;
  for (const x of alive().filter(y => y.party)) {
    const from = lvOf(x); if (from >= cap.cap) continue;
    st.lvOver[x.k] = cap.cap; n++;
    const sp = normSp(x.m.species);
    for (const ev of EVO[sp] || []) if (ev.lv && ev.lv > x.m.level && ev.lv <= cap.cap) warn.push(`${label(x.m)} evolves at Lv ${ev.lv} into ${ev.to}: load a new save once it has, so calcs use the new form.`);
    const ls = (D.dex[sp] || {ls: []}).ls.filter(([l]) => l > from && l <= cap.cap);
    if (ls.length) warn.push(`${label(x.m)} learns ${ls.map(([l, mv]) => `${mv} (${l})`).join(', ')} on the way: its calc keeps its current moves until you load a new save.`);
  }
  touchState(); renderBattle();
  if (warn.length) openSheet(`Party set to Lv ${cap.cap}`, `<div class="card"><p style="margin-top:0">${n} mon${n === 1 ? '' : 's'} now calc at Lv ${cap.cap}. Heads-up:</p>${warn.map(w => `<p class="sm">• ${esc(w)}</p>`).join('')}</div>`);
  else toast(n ? `${n} mon${n === 1 ? '' : 's'} now calc at Lv ${cap.cap}` : `Party is already at Lv ${cap.cap}`);
}
function openDelayed() {
  const d = Object.entries(st.run.enc).filter(([, r]) => r.s === 'delayed');
  openSheet('Delayed encounters', `<p class="mut sm">They pop up again on the Battle tab when you reach a place you can take them. You can also log them here now.</p><div id="dlist">${d.map(([m]) => encCard({m, again: true})).join('') || '<div class="empty">Nothing delayed</div>'}</div>`);
}
function openEarlier() {
  const p = pendingEnc(st.ti);
  openSheet('Earlier encounters', `<p class="mut sm">These come before your last beaten trainer but aren't logged yet. Loading a .sav fills in any you caught.</p>${p.earlier.map(m => encCard({m, again: false})).join('')}`);
}
function encAction(act, m) {
  if (act === 'enc-caught') { mem.encOpen = m; mem.encVal = ''; redrawEnc(m); return; }
  if (act === 'enc-cancel') { mem.encOpen = null; redrawEnc(m); return; }
  if (act === 'enc-delay') { setEnc(m, 'delayed'); toast(`Delayed ${MET_NAME[m]}. It comes back when you return there.`); }
  else if (act === 'enc-missed') { setEnc(m, 'missed'); toast(`${MET_NAME[m]} marked missed`); }
  else if (act === 'enc-save') {
    const v = ($('#encIn') || {}).value || ''; const sp = normSp(v.trim());
    if (!v.trim()) { toast('Type or tap the Pokémon you got'); return; }
    setEnc(m, 'caught', D.dex[sp] ? sp : v.trim()); toast(`Logged ${MET_NAME[m]}: ${D.dex[sp] ? sp : v.trim()}`);
  }
  mem.encOpen = null;
  if ($('#sheet').classList.contains('on')) { const pn = $('#sheetBody'); const card = pn && pn.querySelector('#enc-' + CSS.escape(m)); if (card) card.remove(); mem.needRender = true; }
  else renderBattle();
}
function redrawEnc(m) {
  const el = document.getElementById('enc-' + m); if (!el) { renderBattle(); return; }
  const again = !!el.querySelector('.tag.again');
  el.outerHTML = encCard({m, again});
  const inp = $('#encIn'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
}

// ================= sheet
function openSheet(title, body, onMount) {
  $('#sheetPn').innerHTML = `<div class="grab"><h2>${title}</h2><button class="xbtn" data-close aria-label="Close">×</button></div><div id="sheetBody">${body}</div>`;
  $('#sheet').classList.add('on'); document.body.style.overflow = 'hidden';
  $('#sheetPn').scrollTop = 0;
  if (onMount) onMount($('#sheetBody'));
}
function closeSheet() {
  $('#sheet').classList.remove('on'); document.body.style.overflow = '';
  if (mem.calc) { mem.calc = null; if (st.calcOpen) { st.calcOpen = null; touchState(); } if (st.tab === 'battle') renderBattle(); }
  if (mem.afterClose) { const f = mem.afterClose; mem.afterClose = null; f(); }
  if (mem.needRender) { mem.needRender = false; rerender(); }
}
// trainer picker, grouped by gym-leader split
function openPicker() {
  const body = `<div class="srch" style="top:0"><input type="search" id="tq" placeholder="Search trainers or areas" autocomplete="off"></div><div id="tl"></div>`;
  openSheet('Trainers', body, () => {
    const cur = splitIdx(st.ti);
    const draw = q => {
      q = key(q); let h = '';
      D.splits.forEach((s, k) => {
        const tr = splitTrainers(k).filter(i => !q || key(D.trainers[i].n + D.trainers[i].a).includes(q));
        if (!tr.length) return;
        const all = splitTrainers(k), done = all.filter(i => beaten(D.trainers[i].n)).length;
        let rows = '', area = null;
        for (const i of tr) {
          const t = D.trainers[i];
          if (t.a !== area) { area = t.a; rows += `<h3>${esc(area)}</h3>`; }
          rows += `<button class="li${beaten(t.n) ? ' bt' : ''}" data-ti="${i}" ${i === st.ti ? 'style="box-shadow:0 0 0 2px var(--em)"' : ''}><span class="ck">${beaten(t.n) ? '✓' : ''}</span><div class="grow"><div class="nm">${esc(t.n)}${st.plans[t.n] ? ' <span class="ptag">Plan</span>' : ''}</div><div class="sub">${t.m.map(m => esc(m.s)).join(', ')}</div></div><span class="nn mut">Lv${Math.max(...t.m.map(m => m.l))}</span></button>`;
        }
        h += `<details class="spl" ${k === cur || q ? 'open' : ''}><summary><b>${esc(s.n)}</b><span class="mut">${done}/${all.length} beaten</span><span class="sbar"><i style="width:${Math.round(100 * done / all.length)}%"></i></span></summary><div class="in">${rows}</div></details>`;
      });
      $('#tl').innerHTML = h || '<div class="empty">No trainer matches</div>';
      if (!q) { const c = $(`#tl [data-ti="${st.ti}"]`); if (c) c.scrollIntoView({block: 'center'}); }
    };
    draw('');
    $('#tq').addEventListener('input', e => draw(e.target.value));
  });
}
function gotoTrainer(i) { st.ti = i; mem.showTrainer = false; touchState(); closeSheet(); setTab('battle', true); window.scrollTo({top: 0}); }
// ================= small mon tiles, quick sums, plan card
function monTile(x, on, t, px = 48) {
  const m = x.m, hp = hpFrac(x, t), lv = lvOf(x);
  return `<button class="mm${on ? ' on' : ''}${x.party ? ' pty' : ''}" data-me="${esc(x.k)}">${spr(m.species, px)}<span class="nm">${esc(label(m))}</span><span class="lv">Lv${lv}${lv !== m.level ? '<b class="up">↑</b>' : ''}</span><span class="hpb"><i class="${hp < .2 ? 'r' : hp < .5 ? 'y' : ''}" style="width:${Math.round(hp * 100)}%"></i></span></button>`;
}
function fillSums(t, me) {
  if (D.trainers[st.ti] !== t) return;
  const f = fieldOf(t);
  t.m.forEach((m, j) => {
    const el = $(`[data-sum="${j}"]`); if (!el) return;
    try {
      const r = L.run(meInput(me, t), foeInput(m, t, j), f);
      const best = arr => arr.filter(x => !x.status && !x.err).sort((a, b) => b.hi - a.hi || b.lo - a.lo)[0];
      const bm = best(r.mine), bt = best(r.theirs);
      const pct = (x, mx) => Math.round(100 * x / mx);
      const spd = r.sMe > r.sFoe ? `<span class="good">You first</span> ${r.sMe} vs ${r.sFoe}` : r.sMe < r.sFoe ? `<span class="bad">They're first</span> ${r.sFoe} vs ${r.sMe}` : `<span class="bad">Speed tie</span> ${r.sMe}`;
      let h = `<div class="l"><span class="k">Speed</span><span>${spd}</span></div>`;
      h += bm ? `<div class="l"><span class="k">You</span><span><b>${esc(bm.name)}</b> ${pct(bm.lo, bm.mx)}–${pct(bm.hi, bm.mx)}% · <span class="${bm.kills === bm.n ? 'good' : ''}">${esc(koShort(bm.ko) || '—')}</span></span></div>` : `<div class="l"><span class="k">You</span><span class="mut">No damaging moves</span></div>`;
      if (bt) {
        const ohko = bt.kills > 0, ck = bt.critKills > 0;
        h += `<div class="l"><span class="k">Them</span><span><b>${esc(bt.name)}</b> ${pct(bt.lo, bt.mx)}–${pct(bt.hi, bt.mx)}% · <span class="${ohko ? 'bad' : ''}">${esc(koShort(bt.ko) || '—')}</span>${!ohko && ck ? ' · <span class="bad">crit kills</span>' : ''}</span></div>`;
      }
      el.innerHTML = h;
    } catch (e) { el.innerHTML = `<span class="mut">Calc unavailable for this matchup</span>`; }
  });
}
function planCard(t, p) {
  const steps = (p.steps || []).filter(s => s.kind || s.txt || s.foe != null || s.me);
  return `<div class="card plan"><div class="hd"><b>Battle plan</b><button class="btn sm" data-act="plan">Edit</button></div>
    ${p.lead || (p.team && p.team.length) ? `<div class="meta2">${p.lead ? `<span>Lead: <b style="color:var(--ink)">${esc(p.lead)}</b></span>` : ''}${p.team && p.team.length ? `<span>Team: ${p.team.map(esc).join(', ')}</span>` : ''}</div>` : ''}
    ${steps.length ? `<ol class="steps">${steps.map(s => s.kind ? `<li><div class="skb">${stepBody(t, s)}</div></li>` : `<li><div>${s.foe != null && t.m[s.foe] ? `<span class="vs">vs ${esc(t.m[s.foe].s)}</span>` : ''}${s.me ? ` → <b>${esc(s.me)}</b>` : ''}${s.txt ? `${s.foe != null || s.me ? ': ' : ''}${esc(s.txt)}` : ''}</div></li>`).join('')}</ol>` : ''}
    ${p.notes ? `<div class="notes">${esc(p.notes)}</div>` : ''}</div>`;
}


function openMePicker() {
  const xs = alive();
  const body = `<div class="lst">${xs.map(x => `<button class="li" data-pickme="${esc(x.k)}">${spr(x.m.species, 48)}<div class="grow"><div class="nm">${esc(label(x.m))} <span class="nn mut">Lv${lvOf(x)}</span></div><div class="sub">${esc(x.loc)} · ${esc(x.m.nature)} · ${x.m.moves.map(esc).join(', ')}</div></div></button>`).join('')}</div>`;
  openSheet('Pick your mon', body);
}

// ================= calc sheet (every change is stored per fight)
function openCalc(j, mk) {
  const t = D.trainers[st.ti]; const me = activeMon();
  if (!me || !t.m[j]) { if (!me) toast('Load a save to calc with your team'); return; }
  mem.calc = {t, j, k: (mk && alive().some(x => x.k === mk)) ? mk : me.k};
  if (!st.calcOpen || st.calcOpen.n !== t.n || st.calcOpen.j !== j) { st.calcOpen = {n: t.n, j}; touchState(); }
  openSheet('Damage calc', '<div id="cb"></div>', () => drawCalc());
}
const shortMv = n => String(n).replace(/^Hidden Power /, 'HP ');
function calcMe() { const c = mem.calc; return myMons().find(y => y.k === c.k) || activeMon(); }
function drawCalc(resultsOnly) {
  const c = mem.calc; if (!c) return;
  const t = c.t, foeSet = t.m[c.j], x = calcMe();
  const b = bat(t), ms = b.me[x.k] || {}, fs = b.foe[c.j] || {}, ff = b.f;
  const meO = meInput(x, t);
  const meMax = L.mkMon(Object.assign({}, meO, {curHP: undefined})).maxHP();
  const meHP = Math.min(meMax, meO.curHP != null ? meO.curHP : meMax);
  const foeMax = L.mkMon(foeInput(foeSet)).maxHP();
  const foeHP = Math.min(foeMax, fs.hp != null ? fs.hp : foeMax);
  const f = fieldOf(t);
  let r;
  try { r = L.run(meO, foeInput(foeSet, t, c.j), f); } catch (e) { $('#cb').innerHTML = `<div class="empty">Calc error: ${esc(e.message)}</div>`; return; }
  const rows = (arr, mine) => arr.map(z => {
    const add = mine && !z.err ? `<button class="addp" data-addmv="${esc(z.name)}" aria-label="Add ${esc(z.name)} to the battle plan">＋</button>` : '';
    if (z.err || z.status) return `<div class="rl c st${mine ? ' mine' : ''}"><div class="rs">${mchip(shortMv(z.name))}<span class="pc mut">${z.err ? '?' : 'status'}</span><span class="kot"></span>${add}</div></div>`;
    const lo = 100 * z.lo / z.mx, hi = 100 * z.hi / z.mx, hpP = 100 * z.hp / z.mx;
    const kill = z.kills > 0, ck = !kill && z.critKills > 0;
    const cls = mine ? (kill ? ' kill' : '') : (kill ? ' ohko' : ck ? ' critko' : '');
    const tag = mine ? (esc(koShort(z.ko)) || '—') : kill ? (z.kills === z.n ? 'KILLS' : `kills ${z.kills}/${z.n}`) : ck ? 'crit kills' : (esc(koShort(z.ko)) || '—');
    const rollTxt = z.kills === z.n ? 'kills every roll' : z.kills ? `kills ${z.kills}/${z.n} rolls` : z.critKills ? `crit kills ${z.critKills}/${z.n}` : '';
    return `<details class="rl c${mine ? ' mine' : ''}${cls}"><summary class="rs">${mchip(shortMv(z.name))}<span class="pc">${lo.toFixed(0)}–${hi.toFixed(0)}%</span><span class="kot">${tag}</span>${add}
      <span class="dbar"><i class="rng" style="left:${Math.min(lo, 100)}%;width:${Math.max(1.5, Math.min(hi, 100) - Math.min(lo, 100))}%"></i><span class="hpm" style="left:calc(${Math.min(hpP, 100)}% - 1px)"></span></span></summary>
      <div class="rd"><div><b>Normal</b> ${z.lo}–${z.hi} HP <span>(${lo.toFixed(1)}–${hi.toFixed(1)}%)</span></div><div><b>Crit</b> ${z.clo}–${z.chi} HP <span>(${(100 * z.clo / z.mx).toFixed(1)}–${(100 * z.chi / z.mx).toFixed(1)}%)</span></div><div>${rollTxt ? rollTxt + ' · ' : ''}${esc(koShort(z.ko)) || 'no KO'} · target has ${z.hp}/${z.mx} HP</div></div></details>`;
  }).join('');
  const sp = r.sMe > r.sFoe ? ['f', 'You move first'] : r.sMe < r.sFoe ? ['s', 'They move first'] : ['t', 'Speed tie'];
  const results = `<div class="spd c ${sp[0]}"><span>${sp[1]}</span><small>${r.sMe} vs ${r.sFoe}</small></div>
    <div class="rh">You → ${esc(foeSet.s)}</div><div class="res c">${rows(r.mine, true)}</div>
    <div class="rh">${esc(foeSet.s)} → you <span class="lg"><i class="r"></i>kills you <i class="y"></i>crit kills</span></div><div class="res c">${rows(r.theirs, false)}</div>`;
  if (resultsOnly) { $('#cres').innerHTML = results; drawCalcPlan(); return; }
  const lv = lvOf(x);
  const opts = alive().map(y => `<option value="${esc(y.k)}" ${y.k === x.k ? 'selected' : ''}>${esc(label(y.m))} (${lvOf(y)})</option>`).join('');
  const fopts = t.m.map((m, i) => `<option value="${i}" ${i === c.j ? 'selected' : ''}>${esc(m.s)} (${m.l})</option>`).join('');
  const meSt = ms.st != null ? ms.st : (x.m.status || '');
  const stat = (side, cur) => `<div class="seg" data-st="${side}">${['', 'par', 'brn', 'psn', 'tox', 'slp'].map(s => `<button class="${s === cur ? 'on' : ''}" data-v="${s}">${s ? s.toUpperCase() : 'OK'}</button>`).join('')}</div>`;
  const bv = (o, k) => o.b && o.b[k] ? (o.b[k] > 0 ? '+' : '') + o.b[k] : 0;
  const boosts = ['atk', 'def', 'spa', 'spd', 'spe'].map(k => `<span>${STATN[STATK.indexOf(k)]}</span>
    <div class="stp" data-b="me:${k}"><button data-d="-1">−</button><b>${bv(ms, k)}</b><button data-d="1">+</button></div>
    <div class="stp" data-b="foe:${k}"><button data-d="-1">−</button><b>${bv(fs, k)}</b><button data-d="1">+</button></div>`).join('');
  const wNow = ff.weather != null ? ff.weather : (t.w || '');
  const anyMods = (ms.b && Object.keys(ms.b).length) || (fs.b && Object.keys(fs.b).length) || ms.st != null || fs.st || ff.myRef || ff.myLS || ff.foeRef || ff.foeLS || ff.weather != null;
  $('#cb').innerHTML = `<div class="vs2 c">
    <div class="side2"><div class="who">${spr(x.m.species, 32)}<select id="cMe" aria-label="Your mon">${opts}</select></div>
      <div class="lvr"><span class="mut">Lv</span><button class="sb" data-lvd="-1" aria-label="Level down">−</button><input class="lvin" id="cLv" type="number" inputmode="numeric" min="1" max="100" value="${lv}" aria-label="Level"><button class="sb" data-lvd="1" aria-label="Level up">+</button></div>
      ${lv !== x.m.level ? `<div class="mut sm2">save Lv ${x.m.level}</div>` : ''}
      <div class="hpr"><span class="mut">HP</span><input class="hpin" id="cMeHP" type="number" inputmode="numeric" min="1" max="${meMax}" value="${meHP}" aria-label="Your HP"><span class="mut">/ ${meMax}</span><button class="sb w" data-full="me">Full</button></div></div>
    <div class="side2"><div class="who">${spr(foeSet.s, 32)}<select id="cFoe" aria-label="Their mon">${fopts}</select></div>
      <div class="itm">${esc(foeSet.i || 'No item')} · ${esc(foeSet.a)}</div>
      <div class="hpr"><span class="mut">HP</span><input class="hpin" id="cFoeHP" type="number" inputmode="numeric" min="1" max="${foeMax}" value="${foeHP}" aria-label="Their HP"><span class="mut">/ ${foeMax}</span><button class="sb w" data-full="foe">Full</button></div></div></div>
    <div id="cres">${results}</div>
    <div class="cplan" id="cplan"></div>
    <details class="mods" ${anyMods ? 'open' : ''}><summary>Boosts, status & field <span class="mut">▾</span></summary>
      <div class="bst"><span></span><b style="font-size:13px">You</b><b style="font-size:13px">Them</b>${boosts}</div>
      <label class="f">Your status</label>${stat('me', meSt)}
      <label class="f">Their status</label>${stat('foe', fs.st || '')}
      <label class="f">Weather</label><div class="seg" data-w>${['', 'Sun', 'Rain', 'Sand', 'Hail'].map(w => `<button class="${w === wNow ? 'on' : ''}" data-v="${w}">${w || 'Clear'}</button>`).join('')}</div>
      <label class="f">Screens</label><div class="seg" data-scr>${[['myRef', 'Your Reflect'], ['myLS', 'Your Light Screen'], ['foeRef', 'Their Reflect'], ['foeLS', 'Their Light Screen']].map(([k, n]) => `<button class="${ff[k] ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
      <p class="mut" style="font-size:12.5px">Badge boosts for this point in the game are applied automatically (${esc(BADGE_TXT[t.b])}). HP, boosts and status are remembered for this fight; “Reset fight” on the trainer page clears them.</p>
    </details>`;
  drawCalcPlan();
}
function calcEvents(e) {
  const c = mem.calc; if (!c) return false;
  const tg = e.target, t = c.t;
  const ad = tg.closest('[data-addmv]');
  if (ad) {
    e.preventDefault();
    const x = calcMe();
    addStep(t, {kind: 'move', foe: c.j, me: label(x.m), mk: x.k, mv: ad.dataset.addmv, txt: ''});
    toast(`Added to plan: ${label(x.m)} · ${shortMv(ad.dataset.addmv)}`, 1600); drawCalcPlan(); return true;
  }
  const sw = tg.closest('[data-addsw]');
  if (sw) {
    const y = alive().find(z => z.k === sw.dataset.addsw); if (!y) return true;
    addStep(t, {kind: 'switch', foe: c.j, me: label(y.m), mk: y.k, txt: ''});
    c.k = y.k; st.active = y.k; touchState(); drawCalc();
    toast(`Added to plan: switch to ${label(y.m)}. The calc now shows ${label(y.m)}.`, 2200); return true;
  }
  const pd = tg.closest('[data-pdel]');
  if (pd) { const p = st.plans[t.n]; if (p) { p.steps.splice(+pd.dataset.pdel, 1); savePlanObj(t, p); } drawCalcPlan(); return true; }
  const pg = tg.closest('[data-pgo]');
  if (pg) {
    const s = (st.plans[t.n] || {steps: []}).steps[+pg.dataset.pgo]; if (!s) return true;
    const y = stepMon(s); if (y) { c.k = y.k; st.active = y.k; }
    if (s.foe != null && t.m[s.foe]) { c.j = s.foe; st.calcOpen = {n: t.n, j: c.j}; }
    touchState(); drawCalc(); $('#sheetPn').scrollTop = 0; return true;
  }
  if (tg.closest('[data-openplan]')) { closeSheet(); openPlan(); return true; }
  const lvb = tg.closest('[data-lvd]');
  if (lvb) {
    const y = calcMe(); const v = Math.max(1, Math.min(100, lvOf(y) + +lvb.dataset.lvd));
    if (v === y.m.level) delete st.lvOver[y.k]; else st.lvOver[y.k] = v;
    touchState(); drawCalc(); return true;
  }
  const fu = tg.closest('[data-full]');
  if (fu) {
    if (fu.dataset.full === 'me') { const y = calcMe(); sideState(t, 'me', y.k).hp = L.mkMon(meInput(y, null, {curHP: undefined})).maxHP(); }
    else delete sideState(t, 'foe', c.j).hp;
    touchState(); drawCalc(); return true;
  }
  const b = tg.closest('.stp button');
  if (b && b.parentElement.dataset.b) {
    const [side, k] = b.parentElement.dataset.b.split(':');
    const s = sideState(t, side, side === 'me' ? calcMe().k : c.j);
    const o = s.b || (s.b = {});
    o[k] = Math.max(-6, Math.min(6, (o[k] || 0) + +b.dataset.d)); if (!o[k]) delete o[k];
    if (!Object.keys(o).length) delete s.b;
    b.parentElement.querySelector('b').textContent = o[k] ? (o[k] > 0 ? '+' : '') + o[k] : 0;
    touchState(); drawCalc(true); return true;
  }
  const sg = tg.closest('.seg button');
  if (sg) {
    const seg = sg.parentElement, bf = bat(t, true).f;
    if (seg.dataset.st === 'me') sideState(t, 'me', calcMe().k).st = sg.dataset.v;
    else if (seg.dataset.st === 'foe') { const s = sideState(t, 'foe', c.j); if (sg.dataset.v) s.st = sg.dataset.v; else delete s.st; }
    else if (seg.hasAttribute('data-w')) { if (sg.dataset.v === (t.w || '')) delete bf.weather; else bf.weather = sg.dataset.v; }
    else if (seg.hasAttribute('data-scr')) { const k = sg.dataset.v; if (bf[k]) delete bf[k]; else bf[k] = true; }
    if (seg.hasAttribute('data-scr')) sg.classList.toggle('on'); else $$('button', seg).forEach(x => x.classList.toggle('on', x === sg));
    touchState(); drawCalc(true); return true;
  }
  return false;
}


// ================= plan steps built from the calc (move or switch), shown with live damage both ways
function savePlanObj(t, p) {
  if (!p.lead && !(p.team || []).length && !p.steps.length && !p.notes) { delete st.plans[t.n]; st.planDel[t.n] = Date.now(); }
  else { p.upd = Date.now(); p.area = t.a; st.plans[t.n] = p; delete st.planDel[t.n]; }
  touchPlan(t.n);
}
function addStep(t, step) {
  const p = st.plans[t.n] ? clone(st.plans[t.n]) : {lead: '', team: [], steps: [], notes: ''};
  p.steps = (p.steps || []).filter(s => s.kind || s.txt || s.me || s.foe != null);
  if (!p.lead && !p.steps.length) p.lead = step.me;
  if (!(p.team || []).includes(step.me)) p.team = (p.team || []).concat(step.me);
  p.steps.push(step);
  savePlanObj(t, p);
}
function stepMon(s) { const a = alive(); return (s.mk && a.find(x => x.k === s.mk)) || a.find(x => label(x.m) === s.me) || null; }
function stepInfo(t, s) {
  const x = stepMon(s), m = s.foe != null ? t.m[s.foe] : null; if (!x || !m) return null;
  try {
    const r = L.run(meInput(x, t), foeInput(m, t, s.foe), fieldOf(t));
    const mine = s.kind === 'move' ? r.mine.find(z => z.name === s.mv || z.name === L.fixMove(s.mv)) : null;
    const theirs = r.theirs.filter(z => !z.status && !z.err).sort((a, b) => b.hi - a.hi);
    return {x, m, mine, theirs, r};
  } catch (e) { return null; }
}
const pctR = z => `${Math.round(100 * z.lo / z.mx)}–${Math.round(100 * z.hi / z.mx)}%`;
function theirTxt(z) { const k = z.kills > 0 ? 'k' : z.critKills > 0 ? 'c' : ''; return `<span class="tho ${k}">${esc(shortMv(z.name))} ${pctR(z)}${k === 'k' ? ' · kills' : k === 'c' ? ' · crit kills' : ''}</span>`; }
function stepBody(t, s) {
  const inf = stepInfo(t, s), m = s.foe != null ? t.m[s.foe] : null;
  const who = inf ? label(inf.x.m) : (s.me || '?');
  let h = `<div class="sh1">${inf ? spr(inf.x.m.species, 26) : ''}<span>${s.kind === 'switch' ? `⇄ Switch to <strong>${esc(who)}</strong>` : `<strong>${esc(who)}</strong> · ${esc(shortMv(s.mv))}`}${m ? ` <span class="mut">vs ${esc(m.s)}</span>` : ''}</span></div>`;
  if (inf) {
    let d = '';
    if (s.kind === 'move' && inf.mine) {
      const z = inf.mine;
      d += z.status ? `<span class="you">status move</span>` : `<span class="you">${pctR(z)}${z.kills === z.n ? ' · KOs' : z.kills ? ` · KOs ${z.kills}/${z.n}` : koShort(z.ko) ? ' · ' + esc(koShort(z.ko)) : ''}</span>`;
      d += `<span class="sp">${inf.r.sMe > inf.r.sFoe ? 'you move first' : inf.r.sMe < inf.r.sFoe ? 'they move first' : 'speed tie'}</span>`;
    }
    d += `<span class="lbl">${s.kind === 'switch' ? 'Takes coming in:' : 'Their options:'}</span>${inf.theirs.slice(0, 3).map(theirTxt).join('') || '<span class="mut">no damaging moves</span>'}`;
    h += `<div class="sd">${d}</div>`;
  }
  if (s.txt) h += `<div class="nt">${esc(s.txt)}</div>`;
  return h;
}
function drawCalcPlan() {
  const c = mem.calc, el = $('#cplan'); if (!c || !el) return;
  const t = c.t, p = st.plans[t.n], x = calcMe();
  const steps = p ? p.steps.filter(s => s.kind || s.txt || s.me || s.foe != null) : [];
  const others = alive().filter(y => y.k !== x.k);
  el.innerHTML = `<div class="cph"><b>Battle plan</b><span class="mut">${steps.length ? `${steps.length} step${steps.length > 1 ? 's' : ''}` : 'tap ＋ on a move'}</span><button class="btn sm" data-openplan>Edit plan</button></div>
    <div class="swr"><span class="mut">⇄ Add a switch to</span><div class="swl">${others.map(y => `<button data-addsw="${esc(y.k)}">${spr(y.m.species, 26)}${esc(label(y.m))}</button>`).join('')}</div></div>
    ${steps.length ? `<div class="psl">${steps.map((s, i) => `<div class="pst"><span class="pnum">${i + 1}</span><button class="pgo" data-pgo="${i}" aria-label="Open this step in the calc">${s.kind ? stepBody(t, s) : `<div class="sh1"><span>${s.foe != null && t.m[s.foe] ? `vs ${esc(t.m[s.foe].s)}` : ''}${s.me ? ` → <b>${esc(s.me)}</b>` : ''}</span></div>${s.txt ? `<div class="nt">${esc(s.txt)}</div>` : ''}`}</button><button class="pdx" data-pdel="${i}" aria-label="Remove step">×</button></div>`).join('')}</div>` : ''}`;
}

// ================= plan editor
function openPlan() {
  const t = D.trainers[st.ti];
  const p = clone(st.plans[t.n] || {lead: '', team: [], steps: [], notes: ''});
  if (!p.steps.length) p.steps = [{foe: 0, me: '', txt: ''}];
  const names = [...new Set(alive().map(x => label(x.m)))];
  const save = () => {
    const clean = Object.assign({}, p, {steps: p.steps.filter(s => s.kind || s.txt || s.me || s.foe != null), upd: Date.now(), area: t.a});
    if (!clean.lead && !clean.team.length && !clean.steps.length && !clean.notes) { if (st.plans[t.n]) { delete st.plans[t.n]; st.planDel[t.n] = Date.now(); } }
    else { st.plans[t.n] = clean; delete st.planDel[t.n]; }
    touchPlan(t.n); const el = $('#psaved'); if (el) el.textContent = 'Saved ✓';
  };
  const draw = () => {
    const team = new Set(p.team);
    $('#pe').innerHTML = `
      <label class="f">Lead</label><select id="pLead"><option value="">—</option>${names.map(n => `<option ${n === p.lead ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <label class="f">Team for this fight</label><div class="chips">${alive().map(x => `<button class="${team.has(label(x.m)) ? 'on' : ''}" data-team="${esc(label(x.m))}">${spr(x.m.species, 36)}${esc(label(x.m))}</button>`).join('')}</div>
      <label class="f">Order & switches</label>
      ${p.steps.map((s, i) => s.kind ? `<div class="stp2 k" data-i="${i}"><div class="r1"><b>${i + 1}</b><div class="grow skb">${stepBody(t, s)}</div><div class="ctl"><button data-mv="-1" aria-label="Move up">↑</button><button data-mv="1" aria-label="Move down">↓</button><button data-del aria-label="Delete">✕</button></div></div>
        <div class="r2"><input type="text" data-k="txt" value="${esc(s.txt)}" placeholder="Note (optional)"><button class="btn sm" data-calc>Calc</button></div></div>` : `<div class="stp2" data-i="${i}"><div class="r1"><b>${i + 1}</b>
        <select data-k="foe" aria-label="Their mon"><option value="">their mon —</option>${t.m.map((m, j) => `<option value="${j}" ${s.foe === j ? 'selected' : ''}>vs ${esc(m.s)}</option>`).join('')}</select>
        <select data-k="me" aria-label="Your mon"><option value="">your mon —</option>${names.map(n => `<option ${n === s.me ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
        <div class="r2"><input type="text" data-k="txt" value="${esc(s.txt)}" placeholder="e.g. Brick Break x2, switch to Horsea on Sludge Bomb"><div class="ctl"><button data-mv="-1" aria-label="Move up">↑</button><button data-mv="1" aria-label="Move down">↓</button><button data-del aria-label="Delete">✕</button></div></div></div>`).join('')}
      <div class="row wrap"><button class="btn sm pri" data-fromcalc>＋ Add from calc</button><button class="btn sm" data-add>＋ Note step</button><button class="btn sm" data-fill>One step per enemy</button></div>
      <p class="mut" style="font-size:12.5px;margin:6px 2px 0">In the calc, tap ＋ on a move or pick “Add a switch to”. Steps show the damage both ways for your current HP and levels.</p>
      <label class="f">Notes</label><textarea id="pNotes" placeholder="Items to buy, Rare Candy timing, what to do if they crit…">${esc(p.notes)}</textarea>
      <div class="row" style="margin-top:12px"><span class="saved grow" id="psaved">Changes save automatically</span>${st.plans[t.n] ? '<button class="btn sm" data-clear>Delete plan</button>' : ''}<button class="btn pri" data-close>Done</button></div>`;
  };
  openSheet(`Plan · ${esc(t.n)}`, '<div class="pe" id="pe"></div>', () => {
    draw();
    const pe = $('#pe');
    pe.addEventListener('input', e => {
      const tg = e.target;
      if (tg.id === 'pNotes') p.notes = tg.value;
      else if (tg.id === 'pLead') p.lead = tg.value;
      else if (tg.dataset.k) { const s = p.steps[+tg.closest('[data-i]').dataset.i]; s[tg.dataset.k] = tg.dataset.k === 'foe' ? (tg.value === '' ? null : +tg.value) : tg.value; }
      save();
    });
    pe.addEventListener('click', e => {
      const tg = e.target.closest('button'); if (!tg) return;
      const row = tg.closest('[data-i]'); const i = row ? +row.dataset.i : -1;
      if (tg.dataset.team != null) { const n = tg.dataset.team; p.team = p.team.includes(n) ? p.team.filter(x => x !== n) : p.team.concat(n); }
      else if (tg.dataset.mv) { const k = i + +tg.dataset.mv; if (k < 0 || k >= p.steps.length) return; [p.steps[i], p.steps[k]] = [p.steps[k], p.steps[i]]; }
      else if (tg.hasAttribute('data-del')) p.steps.splice(i, 1);
      else if (tg.hasAttribute('data-add')) p.steps.push({foe: null, me: '', txt: ''});
      else if (tg.hasAttribute('data-fill')) { const have = new Set(p.steps.map(s => s.foe)); t.m.forEach((_, j) => { if (!have.has(j)) p.steps.push({foe: j, me: '', txt: ''}); }); p.steps = p.steps.filter(s => s.foe != null || s.me || s.txt); }
      else if (tg.hasAttribute('data-calc') || tg.hasAttribute('data-fromcalc')) {
        save();
        const s = i >= 0 ? p.steps[i] : null;
        let j = s && s.foe != null ? s.foe : null;
        if (j == null) { const have = new Set(p.steps.map(x => x.foe)); j = t.m.findIndex((_, k) => !have.has(k)); if (j < 0) j = 0; }
        const y = s ? stepMon(s) : null;
        mem.afterClose = null; closeSheet(); openCalc(j, y ? y.k : null); return;
      }
      else if (tg.hasAttribute('data-clear')) { delete st.plans[t.n]; st.planDel[t.n] = Date.now(); touchPlan(t.n); closeSheet(); renderBattle(); toast('Plan deleted'); return; }
      else return;
      save(); draw();
    });
  });
  mem.afterClose = () => { if (st.tab === 'battle') renderBattle(); if (st.tab === 'run') renderRun(); };
}

// ================= team tab
function renderTeam() {
  const s = curSave(); const nb = badgesOf(s);
  if (!s) {
    $('#v-team').innerHTML = `<div class="card"><b style="font-size:17px">No save loaded yet</b>
      <p class="mut" style="font-size:14px">In Delta: save in-game, long-press the game → Manage Save File → Export Save File, then tap below and pick the file. Your party, boxes and badges show up here and every calc uses your team.</p>
      <button class="btn gold" data-act="load">Load .sav</button></div>`;
    return;
  }
  let h = `<div class="card"><div class="row"><div class="grow"><b style="font-size:17px">${st.save ? 'Your save' : 'Last save from chat'}</b>
    <div class="meta2"><span>Trainer ${esc(s.trainer)}</span><span>Save #${s.save_index}</span>${nb != null ? `<span>${nb} badge${nb === 1 ? '' : 's'}</span>` : ''}</div>
    ${s.badges ? `<div class="badges">${s.badges.map(b => `<i class="${b ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>
    <button class="btn gold" data-act="load">Load .sav</button></div>
    <p class="mut" style="font-size:13px;margin:10px 0 0">In Delta: save in-game, long-press the game → Manage Save File → Export Save File, then load it here. Your boxes, levels and moves are kept until you load a newer save.</p>
    ${st.save ? `<div class="row" style="margin-top:8px"><button class="btn sm" data-act="jump">Jump to my progress</button></div>` : ''}</div>`;
  h += `<h2>Party</h2><div class="party">${myMons().filter(x => x.party).map(x => partyCard(x)).join('')}</div>`;
  for (const b of s.boxes) {
    const dead = b.box === st.deadBox;
    h += `<h2>${dead ? 'Graveyard' : esc(b.name || 'Box ' + b.box)} <span class="mut" style="font-size:14px;font-family:inherit">${dead ? `Box ${b.box}` : ''}</span></h2><div class="boxg">`;
    for (const m of b.mons) { const x = {k: monKey(m), m}; const lv = lvOf(x); h += `<button class="bm${dead ? ' dead' : ''}" data-mon="b${b.box}-${m.slot}">${spr(m.species, 48)}<span>${esc(label(m))}</span><span class="lv">Lv${lv === m.level ? (m.level_note || '') : ''}${lv}${lv !== m.level ? '<b class="up">↑</b>' : ''}</span></button>`; }
    h += `</div>`;
  }
  h += `<h2>Settings</h2><div class="card"><label class="f" style="margin-top:0">Your starter (hides the other rival teams)</label>
    <div class="seg" data-starter>${['auto', 'Treecko', 'Torchic', 'Mudkip'].map(x => `<button class="${st.starter === x ? 'on' : ''}" data-v="${x}">${x === 'auto' ? 'Auto' + (st.starter === 'auto' && starterPick() ? ` (${starterPick()})` : '') : x}</button>`).join('')}</div>
    <label class="f">Graveyard box</label><div class="seg" data-dead>${[12, 13, 14].map(x => `<button class="${st.deadBox === x ? 'on' : ''}" data-v="${x}">Box ${x}</button>`).join('')}</div>
    <label class="f">Saving</label><p class="mut" style="font-size:13.5px;margin:0">Everything you change is kept: your trainer, KOs, HP and boosts per fight, levels, your save and plans. ${Sync.refs ? 'It is stored on this device and backed up to your Claude account.' : 'It is stored on this device.'}</p></div>`;
  $('#v-team').innerHTML = h;
}
function partyCard(x) {
  const m = x.m, lv = lvOf(x); const hp = lv === m.level && m.curHP != null && m.stats ? m.curHP / m.stats.hp : 1;
  return `<button class="pm" data-mon="${x.id}">${spr(m.species, 56)}<div><div class="nm">${esc(label(m))}</div><div class="sub"><span class="nn">Lv${lv}</span>${lv !== m.level ? '<b class="up">↑</b>' : ''} · ${esc(m.nature)}</div>
    <div class="hpb" style="width:100%;margin-top:4px"><i class="${hp < .2 ? 'r' : hp < .5 ? 'y' : ''}" style="width:${Math.round(hp * 100)}%"></i></div></div>
    <div class="mvl">${m.moves.map(mv => { const i = mvInfo(mv); return `<span class="ty" style="background:${TYPE_C[i ? i.t : '???']}">${esc(mv)}</span>`; }).join('')}</div></button>`;
}
function openMon(id) {
  const x = myMons().find(y => y.id === id); if (!x) return;
  const m = x.m, dx = D.dex[m.species] || D.dex[(D.species[calcName(m.species)] || {}).d] || null;
  const nat = window.EKSav.NAT_MOD[m.nature] || [null, null];
  const cap = capFor(st.ti);
  const lv = lvOf(x), over = lv !== m.level, S = statsOf(x) || {};
  const stats = STATK.map((k, i) => {
    const mark = nat[0] === k ? ' <span style="color:var(--red)">▲</span>' : nat[1] === k ? ' <span style="color:var(--blue)">▼</span>' : '';
    return `<div class="s"><span>${STATN[i]}${mark}</span><b>${S[k] != null ? S[k] : '?'}</b><span class="mut" style="font-size:12.5px">IV ${m.ivs[k]}</span></div>`;
  }).join('');
  const ls = dx ? dx.ls.filter(([l]) => l > lv).slice(0, 8) : [];
  const body = `<div class="card"><div class="row">${spr(m.species, 72)}<div class="grow"><div style="font-weight:800;font-size:19px">${esc(label(m))}</div>
      <div class="mut">${esc(m.species)} · <span class="nn">Lv${over ? '' : (m.level_note || '')}${lv}</span> · ${esc(m.nature)}</div>
      <div style="margin-top:4px">${typesOf(m.species).map(tyb).join(' ')}</div></div></div>
    <div class="meta2"><span>${esc(m.ability)}</span>${m.item ? `<span>@ ${esc(m.item)}</span>` : ''}${!over && m.exp_to_next != null ? `<span>${m.exp_to_next.toLocaleString()} exp to Lv${m.level + 1}</span>` : ''}${x.party && !over && m.curHP != null ? `<span>HP ${m.curHP}/${m.stats.hp}</span>` : ''}${m.status ? `<span>${m.status.toUpperCase()}</span>` : ''}</div>
    ${x.dead ? '' : `<div class="row" style="margin-top:10px"><span class="mut" style="font-size:14px">Level</span><div class="stp" data-lv="${x.id}" style="width:132px"><button data-d="-1" aria-label="Level down">−</button><b>${lv}</b><button data-d="1" aria-label="Level up">+</button></div>${over ? `<button class="btn sm" data-lvreset="${x.id}">Back to save (${m.level})</button>` : ''}</div>
    ${over && dx && dx.evo.some(e => { const q = e.match(/at level (\d+)/i); return q && lv >= +q[1]; }) ? `<p style="font-size:12.5px;margin:6px 0 0;color:var(--red);font-weight:600">This level is past its evolution level. Load a new save once it evolves so the calc uses the evolved form.</p>` : ''}
    <p class="mut" style="font-size:12.5px;margin:6px 0 0">Levelled up since your last save? Set it here and every calc uses the new level until you load a newer save.</p>`}</div>
    <h3>Moves</h3><div class="mvs">${m.moves.map(mv => mchip(mv)).join('')}</div>
    <h3>Stats${over ? ` at Lv${lv}` : ''}</h3><div class="card stats">${stats}</div>
    ${dx && dx.evo.length ? `<h3>Evolution</h3><div class="card" style="font-size:14px">${dx.evo.map(esc).join('<br>')}</div>` : ''}
    ${ls.length ? `<h3>Next level-up moves</h3><div class="card ls">${ls.map(([l, mv]) => `<div class="r ${cap && cap.cap && l <= cap.cap ? 'up' : ''}"><span class="lvv">${l}</span>${mchip(mv)}</div>`).join('')}</div>${cap && cap.cap ? `<p class="mut" style="font-size:12.5px">Bold = learned by the current cap (${cap.cap}).</p>` : ''}` : ''}
    ${x.dead ? '' : `<div class="row" style="margin-top:14px"><button class="btn pri grow" data-useme="${esc(x.k)}">Use in battle</button><button class="btn" data-dex="${esc(m.species)}">Dex</button></div>`}`;
  const top = $('#sheet').classList.contains('on') ? $('#sheetPn').scrollTop : 0;
  openSheet(esc(label(m)), body);
  if (top) $('#sheetPn').scrollTop = top;
  mem.afterClose = () => { if (st.tab === 'team') renderTeam(); };
}

// ================= guides tab: where you are, tips for this trainer, what to grab before the next one, this split's guide, full library
async function unlockGuides(k, quiet) {
  if (G) return true;
  if (!k) return false;
  try {
    const enc = await (await fetch('guides.enc')).json();
    const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(k.trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
    const aes = await crypto.subtle.deriveKey({name: 'PBKDF2', salt: b64(enc.s), iterations: 120000, hash: 'SHA-256'}, base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: b64(enc.i)}, aes, b64(enc.c));
    G = JSON.parse(new TextDecoder().decode(plain));
    if (st.guideKey !== k.trim().toLowerCase()) { st.guideKey = k.trim().toLowerCase(); touchState(); }
    return true;
  } catch (e) { if (!quiet) toast("That key didn't unlock the guides. Check the spelling."); return false; }
}
// starter-specific lines start with [T] Treecko, [C] Torchic, [M] Mudkip
const ST_TAG = {Treecko: 'T', Torchic: 'C', Mudkip: 'M'};
function forMe(list) {
  const me = ST_TAG[starterPick()];
  return (list || []).filter(x => { const m = /^\[([TCM])\] /.exec(x); return !m || !me || m[1] === me; }).map(x => x.replace(/^\[[TCM]\] /, ''));
}
function gl(x) {
  const c = /^(Video guide|Aubs' guide) conflicts: (.+)$/.exec(x);
  if (c) return `<li class="cf"><b>${esc(c[1])} conflicts:</b> ${esc(c[2])}</li>`;
  const m = /^([^:]{2,24}): (.+)$/.exec(x);
  return `<li>${m ? `<b>${esc(m[1])}:</b> ${esc(m[2])}` : esc(x)}</li>`;
}
const ul = list => list.length ? `<ul class="gl">${list.map(gl).join('')}</ul>` : '';
function betweenHere(ti) {
  // notes, encounters and items between this trainer and the next one you'll fight
  const nx = nextVisible(ti, 1);
  const p0 = TPOS[ti], p1 = nx != null ? TPOS[nx] : TL.length;
  const notes = [], encs = [], areas = new Set();
  const a0 = TL[p0].a, a1 = nx != null ? TL[p1].a : D.areas.length - 1;
  const firstInArea = order().find(i => TL[TPOS[i]].a === a0) === ti;
  for (let a = firstInArea ? a0 : a0 + 1; a <= a1; a++) areas.add(a);
  for (let q = p0 + 1; q < p1; q++) {
    const e = TL[q];
    if (e.k === 'n') notes.push(e.t);
    if (e.k === 'e') encs.push(e.m);
  }
  if (firstInArea) for (let q = p0 - 1; q >= 0 && TL[q].k === 'n' && TL[q].a === a0; q--) notes.unshift(TL[q].t);
  const items = [];
  const seenMet = new Set();
  for (const a of areas) {
    const m = D.areas[a].met; if (seenMet.has(m)) continue; seenMet.add(m);
    const first = D.areas.findIndex(x => x.met === m) === a;
    if (first && D.vitems[m]) for (const [nm, how, ek] of D.vitems[m]) items.push({nm, how, ek, where: MET_NAME[m] || D.areas[a].n});
  }
  return {nx, notes, encs: [...new Set(encs)], items, areas: [...areas]};
}
function renderGuides() {
  const t = D.trainers[st.ti], k = splitIdx(st.ti), sp = D.splits[k];
  let h = `<div class="here"><span class="mut">You're at</span> <b>${esc(t.n)}</b> <span class="mut">· ${esc(t.a)}</span></div>`;
  if (!G) h += `<div class="card lock"><b>Unlock the guides</b><p class="sm mut">Locked on this copy because the site is public. Enter your key once; it syncs to your other devices.</p>
    <div class="row"><input type="text" id="gkey" placeholder="Guide key" autocomplete="off" autocapitalize="off" autocorrect="off"><button class="btn pri" data-act="unlock">Unlock</button></div></div>`;
  // this trainer: plan from the guides, then what the data says about their team
  const plan = G ? forMe(G.tr[st.ti]) : [];
  const tips = tipsFor(t);
  h += `<h2>Beating ${esc(t.n)}</h2><div class="card tips">${plan.length ? `<ul class="gl plan">${plan.map(gl).join('')}</ul>` : ''}
    ${tips.map(x => `<div class="tip k-${x.k}">${x.s ? spr(x.s, 32) : '<i class="tdot"></i>'}<span>${x.s ? `<b>${esc(x.s)}</b> ` : ''}${esc(x.x)}</span></div>`).join('')}
    ${t.no ? `<ul class="gl">${t.no.map(gl).join('')}</ul>` : ''}</div>`;
  // between here and the next trainer
  const bw = betweenHere(st.ti);
  const nxT = bw.nx != null ? D.trainers[bw.nx] : null;
  const lines = [];
  for (const m of bw.encs) { const r = encOf(m); lines.push(`<li class="ge"><b>${esc(MET_NAME[m])}</b> encounter <span class="mut">${r ? `· ${r.s}${r.mon ? ': ' + esc(r.mon) : ''}` : '· not logged'}</span></li>`); }
  for (const it of bw.items) lines.push(`<li class="gi"><b>${esc(it.nm)}</b> <span class="mut">· ${esc(it.where)}: ${esc(it.how)}</span>${it.ek ? '' : ' <span class="vn">vanilla spot</span>'}</li>`);
  for (const n of bw.notes) lines.push(gl(n));
  h += `<h2>Before ${nxT ? esc(nxT.n) : 'the end'}</h2><div class="card">${lines.length ? `<ul class="gl">${lines.join('')}</ul>` : '<p class="mut sm" style="margin:0">Nothing to pick up before the next trainer.</p>'}</div>`;
  // this split at a glance
  h += `<h2>${esc(sp.n)} split</h2>`;
  if (G) {
    const s = G.splits[k] || {};
    const grp = (lbl, list, cls) => { const l = forMe(list); return l.length ? `<div class="sh ${cls}">${lbl}</div>${ul(l)}` : ''; };
    h += `<div class="card glance">${grp('Do', s.do, 'do')}${grp('Plan', s.plan, 'pl')}${grp('Watch out', s.watch, 'wo')}${s.par ? `<p class="par">${esc(s.par)}</p>` : ''}</div>`;
    h += `<details class="card basics"><summary>Run basics</summary><div class="sh">How the AI thinks</div>${ul(G.basics.ai)}<div class="sh">General</div>${ul(G.basics.run)}</details>`;
    h += `<div class="srch" style="position:static"><input type="search" id="gq" placeholder="Search all notes" value="${esc(mem.guideQ)}"></div><div id="glib"></div>`;
  } else h += `<p class="mut sm">Unlock the guides to see this split at a glance.</p>`;
  $('#v-guides').innerHTML = h;
  if (G) drawLibrary();
}
function drawLibrary() {
  const q = mem.guideQ.trim().toLowerCase(); const el = $('#glib'); if (!el) return;
  if (!q) { el.innerHTML = ''; return; }
  const out = [];
  const add = (label, list) => { const hit = forMe(list).filter(x => x.toLowerCase().includes(q) || label.toLowerCase().includes(q)); if (hit.length) out.push(`<div class="card"><div class="sh">${esc(label)}</div><ul class="gl">${hit.map(x => gl(x).replace(/<li([^>]*)>/, '<li$1>')).join('')}</ul></div>`); };
  G.splits.forEach((s, k) => add(D.splits[k].n + ' split', [].concat(s.do || [], s.plan || [], s.watch || [])));
  for (const i of order()) if (G.tr[i] && visible(i)) add(D.trainers[i].n, G.tr[i]);
  for (const [m, v] of Object.entries(G.enc)) add((MET_NAME[m] || m) + ' encounter', v.tips);
  add('Run basics', G.basics.ai.concat(G.basics.run));
  el.innerHTML = out.slice(0, 40).join('') || '<div class="empty">Nothing matches</div>';
}
function hl(p, q) { const i = p.toLowerCase().indexOf(q); if (i < 0) return esc(p); return esc(p.slice(0, i)) + '<mark>' + esc(p.slice(i, i + q.length)) + '</mark>' + esc(p.slice(i + q.length)); }

// ================= dex: Pokémon, moves, trainers, areas (with your run's encounters), evolution learnset compare
function renderDex() {
  $('#v-dex').innerHTML = `<div class="srch"><input type="search" id="dq" placeholder="Pokémon, move, trainer or area" value="${esc(st.dexQ)}" autocomplete="off" autocorrect="off"></div>
    <div class="seg" id="df" style="margin-bottom:10px">${[['all', 'All'], ['mon', 'Pokémon'], ['move', 'Moves'], ['tr', 'Trainers'], ['area', 'Areas']].map(([k, n]) => `<button class="${st.dexF === k ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div><div id="dl" class="lst"></div>`;
  drawDex();
}
function drawDex() {
  const q = key(st.dexQ), F = st.dexF; let h = '', n = 0;
  if (F === 'area') { $('#dl').innerHTML = areasHtml(q); const cur = $('#curArea'); if (cur && !q) setTimeout(() => cur.scrollIntoView({block: 'start'}), 0); return; }
  if (F === 'all' || F === 'mon') {
    const xs = D.dexOrder.filter(s => !q || key(s).includes(q));
    if (xs.length && F === 'all' && q) h += '<h3>Pokémon</h3>';
    for (const s of xs.slice(0, q ? 60 : 400)) { const d = D.dex[s]; n++; h += `<button class="li" data-dex="${esc(s)}"><span class="num">${d.num}</span>${spr(d.num, 48)}<div class="grow"><div class="nm">${esc(s)}</div><div class="sub">${typesOf(s).join(' / ')} · ${d.bs ? d.bs.reduce((a, b) => a + b, 0) : ''} BST</div></div></button>`; }
  }
  if ((F === 'all' && q) || F === 'move') {
    const xs = Object.keys(D.moves).sort().filter(s => !q || key(s).includes(q));
    if (xs.length && F === 'all') h += '<h3>Moves</h3>';
    for (const s of xs.slice(0, q ? 40 : 400)) { const m = D.moves[s]; n++; h += `<button class="li" data-move="${esc(s)}">${tyb(m.t)}<div class="grow"><div class="nm">${esc(s)}</div><div class="sub">${m.bp ? m.bp + ' BP' : 'Status'}${m.ek ? ' · changed in EK' : ''}</div></div></button>`; }
  }
  if ((F === 'all' && q) || F === 'tr') {
    const xs = order().filter(i => visible(i) && (!q || key(D.trainers[i].n).includes(q)));
    if (xs.length && F === 'all') h += '<h3>Trainers</h3>';
    for (const i of xs.slice(0, q ? 30 : 400)) { const t = D.trainers[i]; n++; h += `<button class="li" data-ti="${i}"><div class="grow"><div class="nm">${esc(t.n)}</div><div class="sub">${esc(t.a)} · ${t.m.map(m => esc(m.s)).join(', ')}</div></div></button>`; }
  }
  if (F === 'all' && q) { const a = areasHtml(q); if (a.includes('class="area"')) { h += '<h3>Areas</h3>' + a; n++; } }
  $('#dl').innerHTML = n ? h : '<div class="empty">Nothing matches</div>';
}
function areasHtml(q) {
  const own = ownedFams();
  let h = q ? '' : `<p class="mut" style="font-size:13.5px;margin:4px 2px 10px">Grey = dupe (evolution line already caught). Each area shows your encounter for this run.</p>`;
  D.areas.forEach((a, i) => {
    const at = AREA_TR[i] || [];
    if (!a.enc && !at.length && !a.no && !a.gifts) return;
    if (q && !key(a.n).includes(q)) return;
    const enc = a.enc || [];
    const r = (a.enc || a.gifts) ? encOf(a.met) : null;
    const status = (a.enc || a.gifts) ? (r ? `${r.s === 'caught' ? '✓ ' + esc(r.mon || 'caught') : r.s}` : 'open') : '';
    const cnt = [status, at.length ? `${at.length} trainer${at.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    const cur = at.includes(st.ti);
    h += `<details class="area" ${cur && !q ? 'open id="curArea"' : ''}><summary>${a.sub ? '<span class="mut">↳</span>' : ''}${esc(a.n)}<span class="c">${cnt}</span></summary><div class="in">`;
    for (const [mth, lv, list] of enc) h += `<div class="enc"><div class="mth">${esc(mth)} · Lv${esc(lv)}</div><div class="encg">${list.map(([p, s]) => { const sp = normSp(s); return `<button class="ec${own.has(famOf(sp)) ? ' dupe' : ''}" data-dex="${esc(sp)}">${spr(sp, 48)}<span>${esc(sp)}</span><span class="p">${p}%</span></button>`; }).join('')}</div></div>`;
    for (const [lv, s] of a.gifts || []) h += `<div class="enc"><div class="mth">Gift · ${esc(lv)}</div><div class="encg"><button class="ec" data-dex="${esc(normSp(s))}">${spr(normSp(s), 48)}<span>${esc(s)}</span></button></div></div>`;
    if (a.no) h += `<div class="nt">${a.no.map(n => '• ' + esc(n)).join('<br>')}</div>`;
    if (at.length) h += `<div class="tlink">${at.filter(visible).map(ti => `<button data-ti="${ti}">${beaten(D.trainers[ti].n) ? '✓ ' : ''}${esc(D.trainers[ti].n)}</button>`).join('')}</div>`;
    h += `</div></details>`;
  });
  return h;
}
function whereFound(sp) {
  const k = key(sp), out = [];
  for (const a of D.areas) for (const [mth, lv, list] of a.enc || []) for (const [p, s] of list) if (key(normSp(s)) === k) out.push([a.n, mth, lv, p]);
  return out;
}
function familyChain(sp) {
  const fam = famOf(sp); const members = D.dexOrder.filter(n => famOf(n) === fam);
  const kids = new Set(); for (const n of members) for (const e of EVO[n] || []) kids.add(e.to);
  const out = [], q = members.filter(n => !kids.has(n));
  while (q.length) { const n = q.shift(); if (out.includes(n)) continue; out.push(n); for (const e of EVO[n] || []) q.push(e.to); }
  return out;
}
function evoCompare(sp) {
  const ch = familyChain(sp); if (ch.length < 2) return '';
  const hints = [], hot = new Set();
  for (const a of ch) for (const e of EVO[a] || []) {
    const bl = new Map(D.dex[e.to].ls.map(([l, mv]) => [mvName(mv), l]));
    for (const [l, mv] of D.dex[a].ls) {
      const b = bl.get(mvName(mv));
      if (e.lv && l > e.lv && (b == null || b > l)) { hints.push(`${a} until Lv ${l} for ${mv} (${e.to}: ${b == null ? 'never by level-up' : 'Lv ' + b}; evolves at ${e.lv})`); hot.add(a + '|' + l + '|' + mvName(mv)); }
    }
  }
  const lv = [...new Set(ch.flatMap(n => D.dex[n].ls.map(x => x[0])))].sort((a, b) => a - b);
  const evoAt = n => { for (const a of ch) for (const e of EVO[a] || []) if (e.to === n) return e.lv ? `Lv ${e.lv}` : 'special'; return 'base'; };
  let t = `<div class="scroll"><table class="evt"><thead><tr><th>Lv</th>${ch.map(n => `<th>${spr(n, 32)}<div>${esc(n)}</div><div class="mut sm">${evoAt(n)}</div></th>`).join('')}</tr></thead><tbody>`;
  for (const l of lv) {
    t += `<tr><td class="nn">${l}</td>${ch.map(n => { const ms = D.dex[n].ls.filter(([x]) => x === l).map(([, mv]) => mv); return `<td class="${ms.some(mv => hot.has(n + '|' + l + '|' + mvName(mv))) ? 'hot' : ''}">${ms.map(mv => mchip(mv, `data-move="${esc(mvName(mv))}"`)).join('')}</td>`; }).join('')}</tr>`;
  }
  t += `</tbody></table></div>`;
  return `<h3>Evolution line moves</h3>${hints.length ? `<div class="card delay"><div class="sm mut">Delay evolving to keep these (highlighted below):</div>${hints.map(x => `<div class="sm">⏳ ${esc(x)}</div>`).join('')}</div>` : `<p class="mut sm">No move is lost by evolving on time in this line.</p>`}${t}`;
}
function openDex(sp) {
  const d = D.dex[sp]; if (!d) return;
  const ty = typesOf(sp); const tot = d.bs.reduce((a, b) => a + b, 0);
  const where = whereFound(sp);
  const cols = ['#e2483e', '#f08a32', '#f0c22d', '#4f8fe0', '#58b85c', '#e35d9a'];
  const body = `<div class="card"><div class="row">${spr(d.num, 80)}<div class="grow"><div class="mut nn">#${d.num}</div><div style="font-weight:800;font-size:20px">${esc(sp)}</div><div style="margin-top:4px">${ty.map(tyb).join(' ')}</div></div></div>
      <div class="meta2"><span>${d.ab.map(esc).join(' / ')}</span><span>Catch rate ${d.cr}</span></div></div>
    <h3>Base stats · ${tot}</h3><div class="card stats">${d.bs.map((v, i) => `<div class="s"><span>${STATN[i]}</span><b>${v}</b><i style="background:${cols[i]};width:${Math.min(100, v / 1.6)}%"></i></div>`).join('')}</div>
    ${d.evo.length ? `<h3>Evolution</h3><div class="card" style="font-size:14px">${d.evo.map(esc).join('<br>')}</div>` : ''}
    ${d.other && d.other.length ? `<div class="nt">${d.other.map(esc).join('<br>')}</div>` : ''}
    ${evoCompare(sp) || `<h3>EK level-up learnset</h3><div class="card ls">${d.ls.map(([lv, mv]) => `<div class="r"><span class="lvv">${lv}</span>${mchip(mv, `data-move="${esc(mvName(mv))}"`)}</div>`).join('')}</div>`}
    <h3>Where to find</h3>${where.length ? `<div class="card ls">${where.map(([a, m, lv, p]) => `<div class="r" style="grid-template-columns:44px minmax(0,1fr)"><span class="lvv">${p}%</span><span>${esc(a)} · ${esc(m)} <span class="mut">Lv${esc(lv)}</span></span></div>`).join('')}</div>` : '<div class="card mut" style="font-size:14px">Not in the encounter tables (gift, evolution or trade only).</div>'}`;
  openSheet(esc(sp), body);
}
function openMove(n) {
  const m = D.moves[n]; if (!m) return;
  const who = [];
  for (const s of D.dexOrder) for (const [lv, mv] of D.dex[s].ls) if (mvName(mv) === n) { who.push([s, lv]); break; }
  const body = `<div class="card"><div class="row">${tyb(m.t)}<b style="font-size:18px">${esc(n)}</b></div><div class="meta2"><span>${m.bp ? m.bp + ' BP' : 'Status / fixed'}</span>${m.p ? `<span>Priority ${m.p > 0 ? '+' : ''}${m.p}</span>` : ''}<span>${['Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Psychic', 'Dragon', 'Dark'].includes(m.t) ? 'Special' : 'Physical'} (Gen 3: by type)</span></div></div>
    ${m.ek ? `<h3>EK changes</h3><div class="card" style="font-size:14px">${m.ek.map(esc).join('<br>')}</div>` : '<p class="mut" style="font-size:13.5px">Unchanged from vanilla Emerald.</p>'}
    <h3>Learned by level-up (${who.length})</h3><div class="lst">${who.map(([s, lv]) => `<button class="li" data-dex="${esc(s)}">${spr(s, 40)}<div class="grow"><div class="nm">${esc(s)}</div></div><span class="nn mut">Lv${lv}</span></button>`).join('') || '<div class="empty">No level-up learners</div>'}</div>`;
  openSheet(esc(n), body);
}
// ================= run tab: this run's encounters, deaths and save history; past runs; plans; backup; device sync
const fmtD = ts => new Date(ts).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: '2-digit'});
const fmtDT = ts => new Date(ts).toLocaleString(undefined, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
function runStats(r) {
  const e = Object.values(r.enc || {});
  return {caught: e.filter(x => x.s === 'caught').length, missed: e.filter(x => x.s === 'missed').length, delayed: e.filter(x => x.s === 'delayed').length,
    left: Object.keys(FIRST_POS).length - e.length, deaths: Object.keys(r.deaths || {}).length, beat: Object.values(r.beat || {}).filter(isBeat).length,
    badges: Math.max(0, ...(r.snaps || []).map(s => s.badges || 0))};
}
function furthest(r) {
  let best = null, bp = -1;
  for (const [n, v] of Object.entries(r.beat || {})) if (isBeat(v) && TIDX[n] != null && TPOS[TIDX[n]] > bp) { bp = TPOS[TIDX[n]]; best = n; }
  return best;
}
function renderRun() {
  const r = st.run, s = runStats(r), t = D.trainers[st.ti];
  let h = `<div class="card runc"><div class="row"><div class="grow"><b style="font-size:17px">This run</b><div class="meta2"><span>Started ${fmtD(r.start)}</span><span>${s.beat} trainers beaten</span><span>Now: ${esc(t.n)}</span></div></div><button class="btn sm" data-act="endrun">End run</button></div>
    <div class="stats4"><div><b>${s.caught}</b><span>caught</span></div><div><b>${s.delayed}</b><span>delayed</span></div><div><b>${s.missed}</b><span>missed</span></div><div><b>${s.left}</b><span>left</span></div><div class="red"><b>${s.deaths}</b><span>deaths</span></div></div></div>`;
  // encounters by split
  h += `<h2>Encounters</h2><div class="card encl">`;
  let lastSplit = -1;
  const mets = Object.keys(FIRST_POS).sort((a, b) => FIRST_POS[a] - FIRST_POS[b]);
  for (const m of mets) {
    const p = FIRST_POS[m]; const k = D.splits.findIndex(x => x.pos >= p);
    if (k !== lastSplit) { lastSplit = k; h += `<div class="esp">${esc((D.splits[k] || {n: 'Post-game'}).n)} split</div>`; }
    const e = encOf(m);
    const dead = e && e.mon && Object.values(r.deaths).some(d => famOf(d.species) === famOf(e.mon));
    h += `<button class="erow" data-encedit="${esc(m)}"><span class="es s-${e ? e.s : 'open'}">${e ? (e.s === 'caught' ? '✓' : e.s === 'missed' ? '✕' : '⏸') : '·'}</span><span class="grow">${esc(MET_NAME[m])}</span>${e && e.mon ? `${spr(e.mon, 32)}<span class="${dead ? 'deadm' : ''}">${esc(e.mon)}</span>` : `<span class="mut sm">${e ? e.s : ''}</span>`}${e && e.src === 'save' ? '<span class="src">save</span>' : ''}</button>`;
  }
  h += `</div>`;
  // deaths
  const deaths = Object.values(r.deaths || {}).sort((a, b) => a.ts - b.ts);
  if (deaths.length) h += `<h2>Graveyard</h2><div class="card">${deaths.map(d => `<div class="drow">${spr(d.species, 40)}<div class="grow"><b>${esc(d.nick && key(d.nick) !== key(d.species) ? d.nick : d.species)}</b><div class="mut sm">${esc(d.species)} Lv ${d.lv || '?'} · noticed ${fmtD(d.ts)}${d.at ? ' near ' + esc(d.at) : ''}</div></div></div>`).join('')}</div>`;
  // save history
  if (r.snaps.length) {
    const sn = r.snaps.slice().reverse();
    h += `<h2>Save history</h2><div class="card">${sn.slice(0, mem.allSnaps ? 999 : 4).map(x => snapRow(x)).join('')}${sn.length > 4 && !mem.allSnaps ? `<button class="btn sm" data-act="allsnaps">Show all ${sn.length}</button>` : ''}</div>`;
  }
  // compare (hidden unless toggled)
  h += `<button class="cmpbtn" data-act="compare">${mem.compare ? '▾ Hide run comparison' : '▸ Compare your team with past runs'}</button>`;
  if (mem.compare) h += compareHtml();
  // past runs
  if (st.runs.length) h += `<h2>Past runs</h2><div class="lst">${st.runs.slice().reverse().map(x => { const s2 = runStats(x); const fz = furthest(x); return `<button class="li" data-run="${esc(x.id)}"><div class="grow"><div class="nm">${fmtD(x.start)} · ${esc((x.ended || {}).result || 'Ended')}</div><div class="sub">${fz ? 'Reached ' + esc(fz) + ' · ' : ''}${s2.caught} caught · ${s2.deaths} deaths · ${s2.badges} badges</div></div>${(x.snaps || []).length ? spr(x.snaps[x.snaps.length - 1].party[0][0], 40) : ''}</button>`; }).join('')}</div>`;
  // plans
  const names = Object.keys(st.plans).sort((a, b) => (TPOS[TIDX[a]] || 0) - (TPOS[TIDX[b]] || 0));
  h += `<h2>Battle plans</h2>`;
  h += names.length ? `<div class="lst">${names.map(n => { const p = st.plans[n]; const i = TIDX[n]; const tt = D.trainers[i];
    return `<button class="li" data-ti="${i}"><div class="grow"><div class="nm">${esc(n)}</div><div class="sub">${esc(tt ? tt.a : '')}${p.lead ? ' · lead ' + esc(p.lead) : ''} · ${(p.steps || []).length} step${(p.steps || []).length === 1 ? '' : 's'}</div></div>${tt ? spr(tt.m[0].s, 40) : ''}</button>`; }).join('')}</div>` : `<div class="card empty">No plans yet. Open a trainer and tap “Plan this fight”.</div>`;
  // sync + backup
  h += `<h2>Sync and backup</h2><div class="card" id="syncCard"></div>
    <div class="card" style="margin-top:8px"><p class="sm mut" style="margin:0 0 10px">A backup holds everything: runs, plans, levels, fight notes and your save.</p>
    <div class="row wrap"><button class="btn" data-act="copyb">Copy backup</button><button class="btn" data-act="pasteb">Paste backup</button></div><div id="bk"></div></div>`;
  $('#v-run').innerHTML = h;
  drawSyncCard();
}
function snapRow(x) {
  return `<div class="snap"><div class="sh"><b>${fmtDT(x.ts)}</b><span class="mut sm">${x.badges} badge${x.badges === 1 ? '' : 's'}${x.at ? ' · at ' + esc(x.at) : ''}</span></div><div class="sp">${x.party.map(([sp, lv]) => `<span>${spr(sp, 36)}<i>${lv}</i></span>`).join('')}</div></div>`;
}
function snapFor(run, badges) { const xs = (run.snaps || []).filter(s => s.badges === badges); return xs[xs.length - 1] || null; }
function compareHtml() {
  const runs = [st.run].concat(st.runs.slice().reverse()).filter(x => (x.snaps || []).length);
  if (runs.length < 2) return `<div class="card mut sm">Comparison fills in as you load saves. You need at least one past run with save uploads to compare against.</div>`;
  const NAMES = ['Start', ...D.splits.slice(0, 8).map(s => s.n)];
  let h = `<div class="scroll"><table class="cmp"><thead><tr><th>Badges</th>${runs.map((x, i) => `<th>${i === 0 ? 'This run' : fmtD(x.start)}</th>`).join('')}</tr></thead><tbody>`;
  for (let b = 0; b <= 8; b++) {
    const cells = runs.map(x => snapFor(x, b));
    if (cells.every(c => !c)) continue;
    h += `<tr><td><b>${b}</b><div class="mut sm">${b === 0 ? 'before Roxanne' : 'after ' + esc(NAMES[b])}</div></td>${cells.map(c => c ? `<td><div class="sp">${c.party.map(([sp, lv]) => `<span>${spr(sp, 28)}<i>${lv}</i></span>`).join('')}</div></td>` : '<td class="mut">—</td>').join('')}</tr>`;
  }
  return h + `</tbody></table></div>`;
}
function openRunDetail(id) {
  const r = st.runs.find(x => x.id === id); if (!r) return;
  const s = runStats(r);
  const enc = Object.entries(r.enc || {}).sort((a, b) => (FIRST_POS[a[0]] || 0) - (FIRST_POS[b[0]] || 0));
  openSheet(`Run from ${fmtD(r.start)}`, `<div class="card"><div class="meta2"><span>${esc((r.ended || {}).result || 'Ended')}${r.ended && r.ended.ts ? ' on ' + fmtD(r.ended.ts) : ''}</span><span>${s.beat} trainers</span><span>${s.badges} badges</span><span>${s.deaths} deaths</span></div>${r.ended && r.ended.note ? `<p>${esc(r.ended.note)}</p>` : ''}</div>
    <h3>Encounters</h3><div class="card encl">${enc.map(([m, e]) => `<div class="erow"><span class="es s-${e.s}">${e.s === 'caught' ? '✓' : e.s === 'missed' ? '✕' : '⏸'}</span><span class="grow">${esc(MET_NAME[m] || m)}</span>${e.mon ? spr(e.mon, 28) + esc(e.mon) : ''}</div>`).join('') || '<div class="mut">None logged</div>'}</div>
    ${Object.keys(r.deaths || {}).length ? `<h3>Graveyard</h3><div class="card">${Object.values(r.deaths).map(d => `<div class="drow">${spr(d.species, 32)}<span>${esc(d.species)} Lv ${d.lv || '?'}${d.at ? ' · near ' + esc(d.at) : ''}</span></div>`).join('')}</div>` : ''}
    ${(r.snaps || []).length ? `<h3>Save history</h3><div class="card">${r.snaps.slice().reverse().map(snapRow).join('')}</div>` : ''}
    <div class="row" style="margin-top:12px"><button class="btn" data-act="delrun" data-id="${esc(r.id)}">Delete this run</button></div>`);
}
function openEndRun() {
  openSheet('End this run', `<div class="card"><p style="margin-top:0">This saves the run (encounters, deaths, save history) to Past runs so you can compare later, then starts a fresh run. Plans are kept.</p>
    <label class="f">How did it end?</label><div class="seg" id="endRes">${['Wiped', 'Beat the game', 'Gave up', 'Practice run'].map((x, i) => `<button class="${i === 0 ? 'on' : ''}" data-v="${x}">${x}</button>`).join('')}</div>
    <label class="f">Note (optional)</label><textarea id="endNote" placeholder="What happened? e.g. Flannery's Ninetales crit"></textarea>
    <label class="chk"><input type="checkbox" id="endClear" checked> Clear the loaded save, levels and fight notes</label>
    <div class="row" style="margin-top:12px"><button class="btn gold grow" data-act="endconfirm">End run and start a new one</button></div></div>`);
}
function endRun() {
  const res = ($('#endRes .on') || {}).dataset ? $('#endRes .on').dataset.v : 'Ended';
  const r = st.run;
  r.ended = {ts: Date.now(), result: res, note: ($('#endNote') || {}).value || '', at: D.trainers[st.ti].n, badges: badgesOf(st.save)};
  r.upd = Date.now();
  st.runs.push(clone(r));
  st.run = newRun();
  if (($('#endClear') || {}).checked) { st.save = null; st.saveUpd = Date.now(); st.lvOver = {}; st.fainted = {}; st.battle = {}; st.calcOpen = null; st.active = null; touchSave(); }
  st.ti = order()[0]; st.placed = false;
  touchState(); closeSheet(); setTab('battle', true); toast('Run saved to Past runs. Good luck on the new one!');
}
function openEncEdit(m) {
  const e = encOf(m);
  openSheet(esc(MET_NAME[m]), `${encCard({m, again: e && e.s === 'delayed'})}${e ? `<button class="btn" style="margin-top:10px" data-act="encclear" data-m="${esc(m)}">Clear this entry</button>` : ''}`);
}
function drawSyncCard() {
  const el = $('#syncCard'); if (!el) return;
  if (Sync.refs) { el.innerHTML = `<b>Sync: Claude account</b><p class="sm mut" style="margin:6px 0 0">This copy runs inside the Claude app and saves to your Claude account automatically. Your home-screen app syncs separately through GitHub.</p>`; return; }
  if (!Gist.available()) { el.innerHTML = `<b>Sync</b><p class="sm mut" style="margin:6px 0 0">Saved on this device.</p>`; return; }
  if (!Gist.on()) {
    el.innerHTML = `<b>Sync your iPhone and iPad</b>
      <ol class="sm steps2"><li>Open <a href="https://github.com/settings/tokens/new?scopes=gist&description=EK%20Pocket" target="_blank" rel="noopener">this GitHub page</a> (it opens with the right box ticked). Set Expiration to <b>No expiration</b>, then tap <b>Generate token</b> at the bottom.</li><li>Copy the token (starts with ghp_) and paste it below.</li><li>Do the same on your other device. You can paste the same token there.</li></ol>
      <div class="row"><input type="password" id="gtok" placeholder="ghp_…" autocomplete="off" autocapitalize="off" autocorrect="off"><button class="btn pri" data-act="gconnect">Connect</button></div>
      ${Gist.err ? `<p class="sm" style="color:var(--red)">${esc(Gist.err)}</p>` : ''}
      <p class="sm mut">The token only lets the app read and write your private gists. Everything stays on your devices as well.</p>`;
    return;
  }
  el.innerHTML = `<div class="row"><div class="grow"><b>Synced through GitHub</b><div class="sm mut">${Gist.last ? 'Last synced ' + fmtDT(Gist.last) : 'Not synced yet'} · syncs on open, every 3 minutes and after changes</div>${Gist.err ? `<div class="sm" style="color:var(--red)">${esc(Gist.err)}</div>` : ''}</div><button class="btn pri" data-act="gsync">Sync now</button></div>
    <button class="btn sm" style="margin-top:10px" data-act="gdisc">Disconnect this device</button>`;
}
// ================= tabs, save loading, events, start-up
const RENDER = {battle: () => renderBattle(), team: () => renderTeam(), guides: () => renderGuides(), dex: () => renderDex(), run: () => renderRun()};
function setTab(t, fromUser) {
  if (!RENDER[t]) t = 'battle';
  if (fromUser && st.tab !== t) { st.tab = t; saveLocal(); } else st.tab = t;
  $$('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  RENDER[t]();
}
function rerender() {
  if (!D.trainers[st.ti]) st.ti = order()[0];
  const y = window.scrollY; setTab(st.tab); window.scrollTo({top: y});
  $('#saveLbl').textContent = st.save ? 'Update .sav' : 'Load .sav';
}

async function loadSav(file) {
  try {
    const s = SAVP.parse(await file.arrayBuffer());
    st.save = s;
    const all = s.party.concat(...s.boxes.map(b => b.mons)).filter(m => !m.egg);
    const now = new Map(); for (const m of all) now.set(monKey(m), m.level);
    for (const k of Object.keys(st.lvOver)) if (!now.has(k) || now.get(k) >= st.lvOver[k]) delete st.lvOver[k];
    const r = st.run, ts = Date.now(), at = D.trainers[st.ti].n;
    let nEnc = 0, nBeat = 0, nDead = 0;
    // encounters: each mon remembers where it was met
    for (const m of all) {
      const mk = D.mapsec[m.met];
      if (!mk || FIRST_POS[mk] == null) continue;
      const e = r.enc[mk];
      if (!e || e.s === 'delayed' || (e.s === 'missed' && e.src !== 'manual') || (e.s === 'caught' && !e.mon)) {
        r.enc[mk] = {s: 'caught', mon: normSp(m.species), nick: m.nickname, upd: ts, src: 'save', at}; nEnc++;
      }
    }
    // deaths: whatever sits in the graveyard box
    const gy = (s.boxes.find(b => b.box === st.deadBox) || {mons: []}).mons;
    for (const m of gy) { const k = monKey(m); if (!r.deaths[k]) { r.deaths[k] = {species: m.species, nick: m.nickname, lv: m.level, ts, at}; nDead++; } }
    // trainers: the save's own "beaten" flags, plus leaders from badges
    const bset = new Set(s.beaten || []);
    D.trainers.forEach(t => { if (t.vid != null && bset.has(t.vid) && !isBeat(r.beat[t.n])) { r.beat[t.n] = ts; nBeat++; } });
    (s.badges || []).forEach((b, i) => {
      if (!b || LEADERS[i] == null) return;
      for (const n of [D.trainers[LEADERS[i]].n].concat(i === 7 ? D.trainers.filter(t => /^Leader #1 /.test(t.n)).map(t => t.n) : [])) if (!isBeat(r.beat[n])) { r.beat[n] = ts; nBeat++; }
    });
    // snapshot of the team for run comparisons
    if (!r.snaps.some(x => x.save === s.save_index && x.trainer === s.trainer && x.party.length === s.party.length && x.party.every((p, i) => p[0] === s.party[i].species && p[1] === s.party[i].level)))
      r.snaps.push({ts, save: s.save_index, trainer: s.trainer, badges: badgesOf(s) || 0, at, party: s.party.filter(m => !m.egg).map(m => [m.species, m.level, m.nickname])});
    // progress only moves forward
    const old = st.ti, oldPos = TPOS[old];
    placeAtProgress();
    if (st.placed && TPOS[st.ti] < oldPos) st.ti = old;
    st.placed = true; mem.showTrainer = false;
    r.upd = ts;
    touchSave(); touchState();
    $('#saveLbl').textContent = 'Update .sav';
    const bits = [`${s.party.length} in party, ${s.boxes.reduce((a, b) => a + b.mons.length, 0)} boxed`, `${badgesOf(s)} badges`];
    if (nEnc) bits.push(`${nEnc} encounter${nEnc > 1 ? 's' : ''} logged`); if (nBeat) bits.push(`${nBeat} trainers ticked off`); if (nDead) bits.push(`${nDead} new in the graveyard`);
    toast('Save loaded: ' + bits.join(' · '), 4500);
    rerender();
  } catch (e) { toast(e.message || 'Could not read that file'); }
}

function bind() {
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setTab(b.dataset.tab, true); window.scrollTo({top: 0}); } });
  $('#saveBtn').addEventListener('click', () => $('#savInput').click());
  $('#syncBtn').addEventListener('click', syncHelp);
  $('#savInput').addEventListener('change', e => { const f = e.target.files[0]; if (f) loadSav(f); e.target.value = ''; });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const id = document.activeElement && document.activeElement.id;
      if (id === 'encIn') { const b = document.querySelector('[data-act="enc-save"]'); if (b) encAction('enc-save', b.dataset.m); return; }
      if (id === 'gkey') { doUnlock(); return; }
      if (id === 'gtok') { doConnect(); return; }
    }
    if (e.key === 'Escape' && $('#sheet').classList.contains('on')) closeSheet();
    else if (st.tab === 'battle' && !$('#sheet').classList.contains('on') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }
  });
  document.addEventListener('click', e => {
    const tg = e.target;
    if (tg.closest('[data-close]')) { closeSheet(); return; }
    if (mem.calc && tg.closest('#cb') && calcEvents(e)) return;
    const lq = tg.closest('[data-lvq] button');
    if (lq) {
      const k = lq.parentElement.dataset.lvq, x = myMons().find(y => y.k === k); if (!x) return;
      const v = Math.max(1, Math.min(100, lvOf(x) + +lq.dataset.d));
      if (v === x.m.level) delete st.lvOver[x.k]; else st.lvOver[x.k] = v;
      touchState(); renderBattle(); return;
    }
    const lvb = tg.closest('[data-lv] button');
    if (lvb) {
      const id = lvb.parentElement.dataset.lv, x = myMons().find(y => y.id === id); if (!x) return;
      const v = Math.max(1, Math.min(100, lvOf(x) + +lvb.dataset.d));
      if (v === x.m.level) delete st.lvOver[x.k]; else st.lvOver[x.k] = v;
      touchState(); openMon(id); return;
    }
    const lvr = tg.closest('[data-lvreset]');
    if (lvr) { const x = myMons().find(y => y.id === lvr.dataset.lvreset); if (x) { delete st.lvOver[x.k]; touchState(); openMon(x.id); } return; }
    const ep = tg.closest('[data-encpick]');
    if (ep) { mem.encOpen = ep.dataset.m; mem.encVal = ep.dataset.encpick; redrawEnc(ep.dataset.m); return; }
    const ee = tg.closest('[data-encedit]'); if (ee) { openEncEdit(ee.dataset.encedit); return; }
    const ru = tg.closest('[data-run]'); if (ru) { openRunDetail(ru.dataset.run); return; }
    const a = tg.closest('[data-act]');
    if (a) { onAct(a.dataset.act, a); return; }
    const me = tg.closest('[data-me]'); if (me) { st.active = me.dataset.me; touchState(); renderBattle(); return; }
    const pm = tg.closest('[data-pickme]'); if (pm) { st.active = pm.dataset.pickme; touchState(); closeSheet(); renderBattle(); return; }
    const um = tg.closest('[data-useme]'); if (um) { st.active = um.dataset.useme; touchState(); mem.afterClose = null; closeSheet(); setTab('battle', true); return; }
    const ti = tg.closest('[data-ti]'); if (ti) { gotoTrainer(+ti.dataset.ti); return; }
    const mon = tg.closest('[data-mon]'); if (mon) { openMon(mon.dataset.mon); return; }
    const mv = tg.closest('[data-move]'); if (mv) { openMove(mv.dataset.move); return; }
    const dx = tg.closest('[data-dex]'); if (dx) { const n = dx.dataset.dex; if (D.dex[n]) openDex(n); return; }
    const sg = tg.closest('.seg button');
    if (sg && sg.parentElement.hasAttribute('data-starter')) { st.starter = sg.dataset.v; touchState(); renderTeam(); return; }
    if (sg && sg.parentElement.hasAttribute('data-dead')) { st.deadBox = +sg.dataset.v; touchState(); renderTeam(); return; }
    if (sg && sg.parentElement.id === 'df') { st.dexF = sg.dataset.v; saveLocal(); renderDex(); return; }
    if (sg && sg.parentElement.id === 'endRes') { $$('button', sg.parentElement).forEach(x => x.classList.toggle('on', x === sg)); return; }
    const foe = tg.closest('.foe'); if (foe && !tg.closest('button')) { openCalc(+foe.dataset.j); return; }
  });
  document.addEventListener('input', e => {
    const tg = e.target;
    if (tg.id === 'dq') { st.dexQ = tg.value; saveLocal(); drawDex(); return; }
    if (tg.id === 'gq') { mem.guideQ = tg.value; drawLibrary(); return; }
    if (tg.id === 'encIn') { mem.encVal = tg.value; return; }
    const c = mem.calc; if (!c) return;
    if (tg.id === 'cMeHP' || tg.id === 'cFoeHP') {
      const v = parseInt(tg.value, 10); if (isNaN(v)) return;
      const hp = Math.max(1, Math.min(+tg.max, v));
      if (tg.id === 'cMeHP') sideState(c.t, 'me', calcMe().k).hp = hp; else sideState(c.t, 'foe', c.j).hp = hp;
      touchState(); drawCalc(true);
    }
  });
  document.addEventListener('change', e => {
    const tg = e.target, c = mem.calc; if (!c) return;
    if (tg.id === 'cMe') { c.k = tg.value; st.active = tg.value; touchState(); drawCalc(); }
    else if (tg.id === 'cFoe') { c.j = +tg.value; st.calcOpen = {n: c.t.n, j: c.j}; touchState(); drawCalc(); }
    else if (tg.id === 'cMeHP' || tg.id === 'cFoeHP') { const v = parseInt(tg.value, 10); tg.value = isNaN(v) ? tg.max : Math.max(1, Math.min(+tg.max, v)); }
    else if (tg.id === 'cLv') {
      const x = calcMe(); const v = Math.max(1, Math.min(100, +tg.value || 1));
      if (v === x.m.level) delete st.lvOver[x.k]; else st.lvOver[x.k] = v;
      touchState(); drawCalc();
    }
  });
}
async function doUnlock() { const k = ($('#gkey') || {}).value || ''; if (await unlockGuides(k)) { toast('Guides unlocked'); rerender(); } }
async function doConnect() {
  const tok = ($('#gtok') || {}).value || ''; if (!tok.trim()) { toast('Paste your GitHub token first'); return; }
  const b = document.querySelector('[data-act="gconnect"]'); if (b) { b.disabled = true; b.textContent = 'Connecting…'; }
  const ok = await Gist.connect(tok);
  if (ok) toast('Sync is on. Do the same on your other device.', 4000);
  drawSyncCard();
}
function onAct(act, a) {
  const t = D.trainers[st.ti];
  if (act === 'prev') step(-1); else if (act === 'next') step(1);
  else if (act === 'pick') openPicker();
  else if (act === 'plan') openPlan();
  else if (act === 'pickme') openMePicker();
  else if (act === 'load') $('#savInput').click();
  else if (act === 'beat') beatToggle();
  else if (act === 'showtr') { mem.showTrainer = true; renderBattle(); }
  else if (act === 'delayed') openDelayed();
  else if (act === 'earlier') openEarlier();
  else if (act === 'tocap') partyToCap();
  else if (act.startsWith('enc-')) encAction(act, a.dataset.m);
  else if (act === 'encclear') { delete st.run.enc[a.dataset.m]; touchRun(); closeSheet(); rerender(); }
  else if (act === 'jump') { placeAtProgress(); touchState(); setTab('battle', true); toast('Jumped to your next fight'); }
  else if (act === 'resetko') { delete st.fainted[t.n]; delete st.battle[t.n]; touchState(); renderBattle(); toast('Fight reset'); }
  else if (act === 'ko') {
    const j = +a.closest('[data-j]').dataset.j; const s = new Set(st.fainted[t.n] || []);
    s.has(j) ? s.delete(j) : s.add(j);
    if (s.size) st.fainted[t.n] = [...s].sort((p, q) => p - q); else delete st.fainted[t.n];
    touchState(); renderBattle();
  }
  else if (act === 'endrun') openEndRun();
  else if (act === 'endconfirm') endRun();
  else if (act === 'allsnaps') { mem.allSnaps = true; renderRun(); }
  else if (act === 'compare') { mem.compare = !mem.compare; renderRun(); }
  else if (act === 'delrun') { st.runs = st.runs.filter(x => x.id !== a.dataset.id); touchState(); closeSheet(); renderRun(); toast('Run deleted'); }
  else if (act === 'unlock') doUnlock();
  else if (act === 'gconnect') doConnect();
  else if (act === 'gsync') Gist.syncNow(true);
  else if (act === 'gdisc') { Gist.disconnect(); drawSyncCard(); toast('Sync turned off on this device'); }
  else if (act === 'copyb') {
    const txt = JSON.stringify(Object.assign({ekpocket: 3}, payload()));
    const show = () => { $('#bk').innerHTML = `<label class="f">Backup text (select all and copy)</label><textarea readonly id="bkt">${esc(txt)}</textarea>`; $('#bkt').select(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast('Backup copied'), show); else show();
  } else if (act === 'pasteb') {
    $('#bk').innerHTML = `<label class="f">Paste backup text</label><textarea id="bki"></textarea><button class="btn pri" style="margin-top:8px" data-act="restore">Restore</button>`;
  } else if (act === 'restore') {
    try {
      const o = JSON.parse($('#bki').value);
      if (o.ekpocket >= 3 && o.state) { applyPayload(mergePayload(payload(), o)); }
      else if (o.plans) { // older backups
        for (const [n, p] of Object.entries(o.plans)) { st.plans[n] = Object.assign({}, p, {upd: Date.now()}); delete st.planDel[n]; }
        if (o.state) for (const k of STATE_F) if (o.state[k] !== undefined) st[k] = clone(o.state[k]);
        if (o.save) { st.save = o.save; }
        fixShape();
      } else throw 0;
      st.upd = Date.now(); st.saveUpd = Date.now(); writeLocalNow(); Sync.mark('state'); Sync.mark('save'); for (const n of Object.keys(st.plans)) Sync.mark('plan', n); Gist.changed();
      rerender(); toast('Backup restored');
    } catch (err) { toast("That doesn't look like an EK Pocket backup"); }
  }
}

function migrate() {
  if (st.v >= 3) return;
  if (st.active && /^(p\d|b\d+-\d+)$/.test(st.active)) { const x = myMons().find(y => y.id === st.active); st.active = x ? x.k : null; }
  if (st.save && !st.saveUpd) st.saveUpd = Date.now();
  for (const p of Object.values(st.plans)) if (!p.upd) p.upd = Date.now();
  if (st.placed || st.save || Object.keys(st.plans).length) st.upd = Date.now();
  st.v = 3; writeLocalNow();
}

async function boot() {
  try {
    const res = await fetch('data.json');
    const total = +res.headers.get('Content-Length') || 0;
    let text;
    if (res.body && res.body.getReader) {
      const rd = res.body.getReader(); const chunks = []; let got = 0;
      for (;;) { const {done, value} = await rd.read(); if (done) break; chunks.push(value); got += value.length;
        $('#bootTxt').textContent = `${Math.round(got / 1024)} KB`; if (total) $('#bootBar').style.width = Math.min(100, 100 * got / total) + '%'; }
      const all = new Uint8Array(got); let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
      text = new TextDecoder().decode(all);
    } else text = await res.text();
    D = JSON.parse(text);
  } catch (e) { $('#boot').innerHTML = `<div class="empty">Couldn't load the EK data. If you're offline, open the app once with signal so it can save itself for offline use.</div>`; return; }
  L = window.EKLogic; SAVP = window.EKSav.make(D.sav);
  indexData();
  migrate();
  if (st.save) $('#saveLbl').textContent = 'Update .sav';
  if (!D.trainers[st.ti]) st.ti = order()[0];
  if (!st.placed && !st.save && !st.upd) {
    st.ti = order()[0];
    if (D.lastSave) { // no save yet: guess progress from the last save's levels (mons sit at the next leader's cap)
      const top = Math.max(...D.lastSave.party.map(m => m.level));
      const li = LEADERS.find(i => { const c = capFor(i); return c && c.cap && c.cap >= top; });
      if (li != null) { const ar = TL[TPOS[li]].a; st.ti = order().find(i => TL[TPOS[i]].a === ar); }
    }
  }
  $('#boot').remove();
  bind();
  setSync('local');
  const gk = window.EK_GUIDE_KEY || st.guideKey;
  if (gk) await unlockGuides(gk, true);
  setTab(st.tab || 'battle');
  if (st.calcOpen && st.tab === 'battle' && D.trainers[st.ti] && D.trainers[st.ti].n === st.calcOpen.n) openCalc(st.calcOpen.j);
  connectCloud();
  if (Gist.on()) { Gist.start(); Gist.syncNow(); setSync('syncing'); }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
  try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
}
boot();
}
