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
      immune: Math.max(...rolls) === 0,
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
        item: item ? (T.it[item] || '') : '', ivs, evs, moves: mv, exp, friendship: friend, egg: !!egg, move_ids: moves.filter(Boolean)};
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
      return {trainer, save_index: best[1], badges, party, boxes};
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
const LKEY = 'ekpocket.v1';

let D, L, SAVP, toastT;
const mem = {calc: null, needRender: false, afterClose: null};

// ================= storage: on-device first, private cloud copy when the Claude app provides one
const STATE_F = ['ti', 'tab', 'active', 'starter', 'deadBox', 'placed', 'lvOver', 'fainted', 'battle', 'dexQ', 'dexF', 'calcOpen'];
const DEFAULTS = {v: 2, upd: 0, ti: 0, tab: 'battle', active: null, starter: 'auto', deadBox: 14, placed: false, lvOver: {}, fainted: {}, battle: {}, dexQ: '', dexF: 'all', calcOpen: null,
  save: null, saveUpd: 0, plans: {}, planDel: {}, synced: false};
let localOK = true;
function loadLocal() { try { const o = JSON.parse(localStorage.getItem(LKEY)); return o && typeof o === 'object' ? o : {}; } catch (e) { localOK = false; return {}; } }
const st = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), loadLocal());
for (const k of ['lvOver', 'fainted', 'battle', 'plans', 'planDel']) if (!st[k] || typeof st[k] !== 'object') st[k] = {};
let localT;
function writeLocalNow() { clearTimeout(localT); try { localStorage.setItem(LKEY, JSON.stringify(st)); localOK = true; } catch (e) { localOK = false; } }
function saveLocal() { clearTimeout(localT); localT = setTimeout(writeLocalNow, 120); }
function touchState() { st.upd = Date.now(); saveLocal(); Sync.mark('state'); }
function touchSave() { st.saveUpd = Date.now(); saveLocal(); Sync.mark('save'); }
function touchPlan(n) { saveLocal(); Sync.mark('plan', n); }
const pick = (o, ks) => { const r = {}; for (const k of ks) r[k] = o[k]; return r; };
const clone = o => JSON.parse(JSON.stringify(o));

const SYNC_TXT = {loading: 'Loading', saving: 'Saving', synced: 'Saved', local: 'On device', offline: 'Offline', error: 'Not saved'};
function setSync(s) {
  Sync.status = s;
  const b = $('#syncBtn'); if (!b) return;
  const shown = s === 'local' && !localOK ? 'error' : s;
  b.className = 'pill sync s-' + shown; $('#syncLbl').textContent = SYNC_TXT[shown] || '';
}
function syncHelp() {
  const s = Sync.status;
  const m = s === 'synced' ? 'Everything is saved on this device and backed up to your Claude account.'
    : s === 'saving' ? 'Saving your latest change…'
    : s === 'loading' ? 'Fetching your saved progress from your Claude account. Your changes are kept on this device meanwhile.'
    : s === 'offline' ? "No connection. Changes are saved on this device and will back up when you're online."
    : s === 'error' ? 'Your changes could not be saved here. Use Plans → Copy backup to keep them.'
    : localOK ? 'Everything is saved on this device.' : 'This browser blocks storage. Use Plans → Copy backup.';
  toast(m);
}

const Sync = {
  refs: null, seen: {}, dirty: {state: false, save: false}, dirtyPlans: new Set(), busy: {}, t: null, status: 'local', retry: 0, loadT: null,
  mark(kind, n) { if (kind === 'plan') this.dirtyPlans.add(n); else this.dirty[kind] = true; if (this.refs) { if (this.status !== 'offline') setSync('saving'); this.schedule(900); } else setSync(this.status === 'loading' ? 'loading' : 'local'); },
  schedule(ms) { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), ms); },
  flush() {
    if (!this.refs) return;
    if (this.dirty.state && this.seen.state && !this.busy.state) this.write('state', this.refs.state, () => Object.assign({v: 2, upd: st.upd}, pick(st, STATE_F)));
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
function remoteChanged() { if ($('#sheet').classList.contains('on')) mem.needRender = true; else if (D) rerender(); }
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
      for (const k of ['lvOver', 'fainted', 'battle']) if (!st[k] || typeof st[k] !== 'object') st[k] = {};
      st.upd = r.upd || 0; saveLocal(); remoteChanged();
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
  // the Claude app injects window.claude; a home-screen copy has none and stays on-device only
  for (let i = 0; i < 12 && !(window.claude && typeof window.claude.use === 'function'); i++) await new Promise(r => setTimeout(r, 250));
  if (!window.claude || typeof window.claude.use !== 'function') { setSync('local'); return; }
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
addEventListener('pagehide', () => { writeLocalNow(); Sync.flush(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { writeLocalNow(); Sync.flush(); } });
addEventListener('online', () => { Sync.retry = 0; Sync.schedule(200); });

function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3200); }

// ================= data helpers
let NUM = {}, CALCN = {}, MOVEN = {}, FAM = {}, LEADERS = [];
function indexData() {
  for (const [n, s] of Object.entries(D.species)) { if (s.n) NUM[key(n)] = s.n; CALCN[key(n)] = n; }
  for (const n of D.dexOrder) NUM[key(n)] = D.dex[n].num;
  NUM.deoxysattack = NUM.deoxysdefense = NUM.deoxysspeed = 386;
  for (const n of Object.keys(D.moves)) MOVEN[key(n)] = n;
  Object.assign(MOVEN, {faintattack: 'Feint Attack', hijumpkick: 'High Jump Kick', smellingsalt: 'Smelling Salts', xscissors: 'X-Scissor', vicegrip: 'Vise Grip'});
  const parent = {};
  const find = k => parent[k] && parent[k] !== k ? (parent[k] = find(parent[k])) : k;
  for (const n of D.dexOrder) for (const e of D.dex[n].evo) {
    const m = e.match(/volves? into (\S+(?: \S+)?) (?:at|via|if|with|when|by)/i) || e.match(/volves? into ([A-Z][\w.'’-]+)/);
    if (m) { const a = find(key(n)), b = find(key(m[1])); if (a !== b) parent[b] = a; }
  }
  for (const n of D.dexOrder) FAM[key(n)] = find(key(n));
  D.trainers.forEach((t, i) => { if (/^Leaders? /.test(t.n) && !/#1 /.test(t.n)) LEADERS.push(i); });
}
const numOf = n => NUM[key(n)] || NUM[key(String(n).replace(/\(.*?\)/, ''))] || 0;
const calcName = n => CALCN[key(n)] || n;
const mvName = n => MOVEN[key(String(n).replace(/[*?]$/, ''))] || String(n).replace(/[*?]$/, '');
const mvInfo = n => D.moves[mvName(n)] || null;
const typesOf = n => (D.species[calcName(n)] || {}).t || ['???'];
const titleCase = s => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])\w/g, c => c.toUpperCase()) : s;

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
// per-fight battle state: HP, status and boosts for each mon, plus field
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
  const o = meInput(x, t); const st0 = statsOf(x); const mx = st0 ? st0.hp : 1;
  return o.curHP != null ? Math.max(0, Math.min(1, o.curHP / mx)) : 1;
}

// ================= trainers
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
function step(dir) {
  let i = st.ti;
  do { i += dir; } while (i >= 0 && i < D.trainers.length && !visible(i));
  if (i < 0 || i >= D.trainers.length) return;
  st.ti = i; touchState(); renderBattle(); window.scrollTo({top: 0});
}
function capFor(i) {
  const li = LEADERS.find(x => x >= i); if (li == null) return null;
  const n = key(D.trainers[li].n.replace(/^Leaders? (#\d )?/, ''));
  const c = D.caps.find(([nm]) => n.includes(key(nm)) || key(nm).includes(n));
  return c ? {cap: c[1], who: c[0]} : {cap: null, who: D.trainers[li].n.replace(/^Leaders? (#\d )?/, '')};
}
function badgesOf(s) { return s && s.badges ? s.badges.filter(Boolean).length : null; }
function placeAtProgress() {
  const nb = badgesOf(st.save); if (nb == null) return;
  st.ti = nb === 0 ? 0 : Math.min(D.trainers.length - 1, (LEADERS[nb - 1] != null ? LEADERS[nb - 1] : D.trainers.length - 2) + 1);
  while (st.ti < D.trainers.length - 1 && !visible(st.ti)) st.ti++;
}

// ================= battle view
function koShort(t) { return String(t || '').replace('guaranteed ', '').replace(' chance to ', ' ').replace('possible ', '').replace(' after Sitrus Berry recovery', ' (Sitrus)').replace(' after Leftovers recovery', ' (Lefties)'); }
function renderBattle() {
  const t = D.trainers[st.ti];
  const cap = capFor(st.ti);
  const totalXp = t.m.reduce((a, m) => a + m.x, 0);
  const dead = new Set(st.fainted[t.n] || []);
  const me = activeMon();
  const plan = st.plans[t.n];
  const b = bat(t); const f = fieldOf(t);
  const touched = dead.size || Object.keys(b.me).length || Object.keys(b.foe).length || Object.keys(b.f).length;
  const vis = D.trainers.map((_, i) => i).filter(visible); const pos = vis.indexOf(st.ti) + 1;
  const chips = [];
  if (f.weather) chips.push(`<span class="chip w-${f.weather}">${f.weather === 'Sun' ? '☀' : f.weather === 'Rain' ? '☂' : f.weather === 'Hail' ? '❄' : '≋'} ${f.weather}</span>`);
  if (t.d) chips.push(`<span class="chip dbl">Doubles</span>`);
  chips.push(`<span class="chip">${AI_TXT[t.ai] || 'AI ' + t.ai}</span>`);
  chips.push(`<span class="chip">${BADGE_TXT[t.b] || ''}</span>`);
  if (cap && cap.cap) chips.push(`<span class="chip cap">Cap ${cap.cap} · ${esc(cap.who)}</span>`);
  const mine = alive().filter(x => x.party);
  const extra = me && !me.party ? [me] : [];
  let h = `<div class="th">
    <div class="thnav"><button class="navb" data-act="prev" aria-label="Previous trainer">‹</button>
      <button class="tname" data-act="pick"><span class="n">${esc(t.n)}</span><span class="a">${esc(t.a)} ▾</span></button>
      <button class="navb" data-act="next" aria-label="Next trainer">›</button></div>
    <div class="tchips">${chips.join('')}</div>
    ${t.no ? `<div class="tnote">${t.no.map(esc).join('<br>')}</div>` : ''}
    <div class="prog">Trainer ${pos} of ${vis.length}</div></div>`;
  if (plan) h += planCard(t, plan);
  else h += `<button class="planbtn" data-act="plan">＋ Plan this fight</button>`;
  h += `<div class="mine"><div class="hd"><span>Your active mon</span><span>${st.save ? 'from your save' : curSave() ? 'from your last save' : ''}</span></div><div class="strip">`;
  if (!curSave()) h += `<button class="mm more" data-act="load" style="width:auto;padding:10px 14px">Load your .sav to see calcs vs your team</button>`;
  for (const x of mine.concat(extra)) h += monTile(x, me && x.k === me.k, t);
  h += `<button class="mm more" data-act="pickme">Box…</button></div></div>`;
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
  if (me) setTimeout(() => fillSums(t, me), 0);
}
function monTile(x, on, t) {
  const m = x.m, hp = hpFrac(x, t), lv = lvOf(x);
  return `<button class="mm${on ? ' on' : ''}" data-me="${esc(x.k)}">${spr(m.species, 48)}<span class="nm">${esc(label(m))}</span><span class="lv">Lv${lv}${lv !== m.level ? '<b class="up">↑</b>' : ''}</span><span class="hpb"><i class="${hp < .2 ? 'r' : hp < .5 ? 'y' : ''}" style="width:${Math.round(hp * 100)}%"></i></span></button>`;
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
  const steps = (p.steps || []).filter(s => s.txt || s.foe != null || s.me);
  return `<div class="card plan"><div class="hd"><b>Battle plan</b><button class="btn sm" data-act="plan">Edit</button></div>
    ${p.lead || (p.team && p.team.length) ? `<div class="meta2">${p.lead ? `<span>Lead: <b style="color:var(--ink)">${esc(p.lead)}</b></span>` : ''}${p.team && p.team.length ? `<span>Team: ${p.team.map(esc).join(', ')}</span>` : ''}</div>` : ''}
    ${steps.length ? `<ol class="steps">${steps.map(s => `<li><div>${s.foe != null && t.m[s.foe] ? `<span class="vs">vs ${esc(t.m[s.foe].s)}</span>` : ''}${s.me ? ` → <b>${esc(s.me)}</b>` : ''}${s.txt ? `${s.foe != null || s.me ? ': ' : ''}${esc(s.txt)}` : ''}</div></li>`).join('')}</ol>` : ''}
    ${p.notes ? `<div class="notes">${esc(p.notes)}</div>` : ''}</div>`;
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

function openPicker() {
  const body = `<div class="srch" style="top:0"><input type="search" id="tq" placeholder="Search trainers or areas" autocomplete="off"></div><div id="tl"></div>`;
  openSheet('Trainers', body, () => {
    const draw = q => {
      q = key(q); let h = '', area = null;
      D.trainers.forEach((t, i) => {
        if (!visible(i)) return;
        if (q && !key(t.n + t.a).includes(q)) return;
        if (t.a !== area) { area = t.a; h += `<h3>${esc(area)}</h3>`; }
        const planned = st.plans[t.n] ? ' <span class="ptag">Plan</span>' : '';
        h += `<button class="li" data-ti="${i}" ${i === st.ti ? 'style="box-shadow:0 0 0 2px var(--em)"' : ''}><div class="grow"><div class="nm">${esc(t.n)}${planned}</div><div class="sub">${t.m.map(m => esc(m.s)).join(', ')}</div></div><span class="nn mut">Lv${Math.max(...t.m.map(m => m.l))}</span></button>`;
      });
      $('#tl').innerHTML = h || '<div class="empty">No trainer matches</div>';
      if (!q) { const cur = $(`#tl [data-ti="${st.ti}"]`); if (cur) cur.scrollIntoView({block: 'center'}); }
    };
    draw('');
    $('#tq').addEventListener('input', e => draw(e.target.value));
  });
}
function gotoTrainer(i) { st.ti = i; touchState(); closeSheet(); setTab('battle', true); window.scrollTo({top: 0}); }

function openMePicker() {
  const xs = alive();
  const body = `<div class="lst">${xs.map(x => `<button class="li" data-pickme="${esc(x.k)}">${spr(x.m.species, 48)}<div class="grow"><div class="nm">${esc(label(x.m))} <span class="nn mut">Lv${lvOf(x)}</span></div><div class="sub">${esc(x.loc)} · ${esc(x.m.nature)} · ${x.m.moves.map(esc).join(', ')}</div></div></button>`).join('')}</div>`;
  openSheet('Pick your mon', body);
}

// ================= calc sheet (every change is stored per fight)
function openCalc(j) {
  const t = D.trainers[st.ti]; const me = activeMon();
  if (!me || !t.m[j]) { if (!me) toast('Load a save to calc with your team'); return; }
  mem.calc = {t, j, k: me.k};
  if (!st.calcOpen || st.calcOpen.n !== t.n || st.calcOpen.j !== j) { st.calcOpen = {n: t.n, j}; touchState(); }
  openSheet('Damage calc', '<div id="cb"></div>', () => drawCalc());
}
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
    if (z.err) return `<div class="rl st"><div class="mn">${mchip(z.name)}</div><div class="pc mut">?</div></div>`;
    if (z.status) return `<div class="rl st"><div class="mn">${mchip(z.name)}</div><div class="pc mut">status</div></div>`;
    const lo = 100 * z.lo / z.mx, hi = 100 * z.hi / z.mx, hpP = 100 * z.hp / z.mx;
    const kill = z.kills > 0;
    const rollTxt = z.kills === z.n ? 'kills every roll' : z.kills ? `kills ${z.kills}/${z.n} rolls` : z.critKills ? `crit kills ${z.critKills}/${z.n}` : '';
    return `<div class="rl${mine ? ' mine' : ''}${kill ? ' kill' : ''}"><div class="mn">${mchip(z.name)}</div><div class="pc">${lo.toFixed(1)}–${hi.toFixed(1)}%</div>
      <div class="dbar"><i class="rng" style="left:${Math.min(lo, 100)}%;width:${Math.max(1.5, Math.min(hi, 100) - Math.min(lo, 100))}%;opacity:1"></i><i class="rng" style="left:0;width:${Math.min(lo, 100)}%;opacity:.35"></i><span class="hpm" style="left:calc(${Math.min(hpP, 100)}% - 1px)"></span></div>
      <div class="ko"><span class="kot">${esc(koShort(z.ko)) || '—'}</span><span>${z.lo}–${z.hi} dmg${rollTxt ? ' · ' + rollTxt : ''} · crit ${Math.round(100 * z.clo / z.mx)}–${Math.round(100 * z.chi / z.mx)}%</span></div></div>`;
  }).join('');
  const sp = r.sMe > r.sFoe ? ['f', 'You move first'] : r.sMe < r.sFoe ? ['s', 'They move first'] : ['t', 'Speed tie'];
  const results = `<div class="spd ${sp[0]}"><span>${sp[1]}</span><small>${r.sMe} vs ${r.sFoe}</small></div>
    <h3>Your ${esc(label(x.m))} → ${esc(foeSet.s)}</h3><div class="res">${rows(r.mine, true)}</div>
    <h3>${esc(foeSet.s)} → your ${esc(label(x.m))}</h3><div class="res">${rows(r.theirs, false)}</div>`;
  if (resultsOnly) { $('#cres').innerHTML = results; $('#meHPv').textContent = `${meHP}/${meMax}`; $('#foeHPv').textContent = `${foeHP}/${foeMax}`; return; }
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
  $('#cb').innerHTML = `<div class="vs2">
    <div class="side2"><div class="who">${spr(x.m.species, 40)}<select id="cMe" aria-label="Your mon">${opts}</select></div>
      <div class="row"><span class="mut" style="font-size:13px">Level</span><input class="lvin" id="cLv" type="number" inputmode="numeric" min="1" max="100" value="${lv}">${lv !== x.m.level ? `<span class="mut" style="font-size:12px">save ${x.m.level}</span>` : ''}</div>
      <div class="hpline"><span>HP</span><b id="meHPv">${meHP}/${meMax}</b></div>
      <input type="range" id="cMeHP" min="1" max="${meMax}" value="${meHP}">
      <div class="quick" data-q="me"><button data-p="100">Full</button><button data-p="50">50%</button><button data-p="25">25%</button></div></div>
    <div class="side2"><div class="who">${spr(foeSet.s, 40)}<select id="cFoe" aria-label="Their mon">${fopts}</select></div>
      <div class="row mut" style="font-size:13px">${esc(foeSet.i || 'No item')} · ${esc(foeSet.a)}</div>
      <div class="hpline"><span>HP</span><b id="foeHPv">${foeHP}/${foeMax}</b></div>
      <input type="range" id="cFoeHP" min="1" max="${foeMax}" value="${foeHP}">
      <div class="quick" data-q="foe"><button data-p="100">Full</button><button data-p="50">50%</button><button data-p="25">25%</button></div></div></div>
    <div id="cres">${results}</div>
    <details class="mods" ${anyMods ? 'open' : ''}><summary>Boosts, status & field <span class="mut">▾</span></summary>
      <div class="bst"><span></span><b style="font-size:13px">You</b><b style="font-size:13px">Them</b>${boosts}</div>
      <label class="f">Your status</label>${stat('me', meSt)}
      <label class="f">Their status</label>${stat('foe', fs.st || '')}
      <label class="f">Weather</label><div class="seg" data-w>${['', 'Sun', 'Rain', 'Sand', 'Hail'].map(w => `<button class="${w === wNow ? 'on' : ''}" data-v="${w}">${w || 'Clear'}</button>`).join('')}</div>
      <label class="f">Screens</label><div class="seg" data-scr>${[['myRef', 'Your Reflect'], ['myLS', 'Your Light Screen'], ['foeRef', 'Their Reflect'], ['foeLS', 'Their Light Screen']].map(([k, n]) => `<button class="${ff[k] ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
      <p class="mut" style="font-size:12.5px">Badge boosts for this point in the game are applied automatically (${esc(BADGE_TXT[t.b])}). HP, boosts and status are remembered for this fight; “Reset fight” on the trainer page clears them.</p>
    </details>`;
}
function calcEvents(e) {
  const c = mem.calc; if (!c) return false;
  const tg = e.target, t = c.t;
  const q = tg.closest('.quick button');
  if (q) {
    const side = q.parentElement.dataset.q, p = +q.dataset.p;
    if (side === 'me') { const x = calcMe(); const mx = L.mkMon(meInput(x, null, {curHP: undefined})).maxHP(); const v = Math.max(1, Math.floor(mx * p / 100)); sideState(t, 'me', x.k).hp = v; $('#cMeHP').value = v; }
    else { const mx = L.mkMon(foeInput(t.m[c.j])).maxHP(); const v = Math.max(1, Math.floor(mx * p / 100)); const s = sideState(t, 'foe', c.j); if (p === 100) delete s.hp; else s.hp = v; $('#cFoeHP').value = v; }
    touchState(); drawCalc(true); return true;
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

// ================= plan editor
function openPlan() {
  const t = D.trainers[st.ti];
  const p = clone(st.plans[t.n] || {lead: '', team: [], steps: [], notes: ''});
  if (!p.steps.length) p.steps = [{foe: 0, me: '', txt: ''}];
  const names = [...new Set(alive().map(x => label(x.m)))];
  const save = () => {
    const clean = Object.assign({}, p, {steps: p.steps.filter(s => s.txt || s.me || s.foe != null), upd: Date.now(), area: t.a});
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
      ${p.steps.map((s, i) => `<div class="stp2" data-i="${i}"><div class="r1"><b>${i + 1}</b>
        <select data-k="foe" aria-label="Their mon"><option value="">their mon —</option>${t.m.map((m, j) => `<option value="${j}" ${s.foe === j ? 'selected' : ''}>vs ${esc(m.s)}</option>`).join('')}</select>
        <select data-k="me" aria-label="Your mon"><option value="">your mon —</option>${names.map(n => `<option ${n === s.me ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
        <div class="r2"><input type="text" data-k="txt" value="${esc(s.txt)}" placeholder="e.g. Brick Break x2, switch to Horsea on Sludge Bomb"><div class="ctl"><button data-mv="-1" aria-label="Move up">↑</button><button data-mv="1" aria-label="Move down">↓</button><button data-del aria-label="Delete">✕</button></div></div></div>`).join('')}
      <div class="row wrap"><button class="btn sm" data-add>＋ Add step</button><button class="btn sm" data-fill>Fill one step per enemy</button></div>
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
      else if (tg.hasAttribute('data-clear')) { delete st.plans[t.n]; st.planDel[t.n] = Date.now(); touchPlan(t.n); closeSheet(); renderBattle(); toast('Plan deleted'); return; }
      else return;
      save(); draw();
    });
  });
  mem.afterClose = () => { if (st.tab === 'battle') renderBattle(); if (st.tab === 'plans') renderPlans(); };
}

// ================= team view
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

// ================= dex
function renderDex() {
  $('#v-dex').innerHTML = `<div class="srch"><input type="search" id="dq" placeholder="Pokémon, move or trainer" value="${esc(st.dexQ)}" autocomplete="off" autocorrect="off"></div>
    <div class="seg" id="df" style="margin-bottom:10px">${[['all', 'All'], ['mon', 'Pokémon'], ['move', 'Moves'], ['tr', 'Trainers']].map(([k, n]) => `<button class="${st.dexF === k ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div><div id="dl" class="lst"></div>`;
  drawDex();
}
function drawDex() {
  const q = key(st.dexQ), F = st.dexF; let h = '', n = 0;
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
    const xs = D.trainers.map((t, i) => [t, i]).filter(([t, i]) => visible(i) && (!q || key(t.n).includes(q)));
    if (xs.length && F === 'all') h += '<h3>Trainers</h3>';
    for (const [t, i] of xs.slice(0, q ? 30 : 400)) { n++; h += `<button class="li" data-ti="${i}"><div class="grow"><div class="nm">${esc(t.n)}</div><div class="sub">${esc(t.a)} · ${t.m.map(m => esc(m.s)).join(', ')}</div></div></button>`; }
  }
  $('#dl').innerHTML = n ? h : '<div class="empty">Nothing matches</div>';
}
function whereFound(sp) {
  const k = key(sp), out = [];
  for (const a of D.areas) for (const [mth, lv, list] of a.enc || []) for (const [p, s] of list) if (key(s.replace(/\((m|f)\)/i, x => x[1])) === k || key(s) === k) out.push([a.n, mth, lv, p]);
  return out;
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
    <h3>EK level-up learnset</h3><div class="card ls">${d.ls.map(([lv, mv]) => `<div class="r"><span class="lvv">${lv}</span>${mchip(mv, `data-move="${esc(mvName(mv))}"`)}</div>`).join('')}</div>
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

// ================= routes
function ownedFams() { const f = new Set(); for (const x of myMons()) f.add(FAM[key(x.m.species)] || key(x.m.species)); return f; }
function renderRoutes() {
  const own = ownedFams();
  let h = `<p class="mut" style="font-size:13.5px;margin:4px 2px 10px">Gold dot = you already own that evolution line (dupes). Tap a Pokémon for its dex page.</p>`;
  D.areas.forEach((a, i) => {
    if (!a.enc && !a.t && !a.no) return;
    const enc = a.enc || [];
    const cnt = [enc.length ? `${enc.length} method${enc.length > 1 ? 's' : ''}` : '', a.t ? `${a.t.length} trainer${a.t.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    h += `<details class="area" data-a="${i}" ${(a.t || []).includes(st.ti) ? 'open id="curArea"' : ''}><summary>${a.sub ? '<span class="mut">↳</span>' : ''}${esc(a.n)}<span class="c">${cnt}</span></summary><div class="in">`;
    for (const [mth, lv, list] of enc) {
      h += `<div class="enc"><div class="mth">${esc(mth)} · Lv${esc(lv)}</div><div class="encg">${list.map(([p, s]) => { const nm = titleCase(s); const k = key(nm.replace(/\((m|f)\)/i, x => x[1])); const fam = FAM[k] || k; return `<button class="ec${own.has(fam) ? ' own' : ''}" data-dex="${esc(D.dexOrder.find(x => key(x) === k) || nm)}">${spr(nm.replace(/\((m|f)\)/i, (x, g) => '-' + g.toUpperCase()), 48)}<span>${esc(nm)}</span><span class="p">${p}%</span></button>`; }).join('')}</div></div>`;
    }
    if (a.no) h += `<div class="nt">${a.no.map(n => '• ' + esc(n)).join('<br>')}</div>`;
    if (a.t) h += `<div class="tlink">${a.t.filter(visible).map(ti => `<button data-ti="${ti}">${esc(D.trainers[ti].n)}</button>`).join('')}</div>`;
    h += `</div></details>`;
  });
  $('#v-routes').innerHTML = h;
  const cur = $('#curArea'); if (cur) setTimeout(() => cur.scrollIntoView({block: 'start'}), 0);
}

// ================= plans
function renderPlans() {
  const names = Object.keys(st.plans).sort((a, b) => D.trainers.findIndex(t => t.n === a) - D.trainers.findIndex(t => t.n === b));
  let h = `<h2>Battle plans</h2>`;
  if (!names.length) h += `<div class="card empty">No plans yet. Open a trainer on the Battle tab and tap “Plan this fight”.</div>`;
  else h += `<div class="lst">${names.map(n => { const p = st.plans[n]; const i = D.trainers.findIndex(t => t.n === n); const t = D.trainers[i];
    return `<button class="li" data-ti="${i}"><div class="grow"><div class="nm">${esc(n)}</div><div class="sub">${esc(t ? t.a : '')}${p.lead ? ' · lead ' + esc(p.lead) : ''} · ${(p.steps || []).length} step${(p.steps || []).length === 1 ? '' : 's'}${p.upd ? ' · ' + new Date(p.upd).toLocaleDateString() : ''}</div></div>${t ? spr(t.m[0].s, 40) : ''}</button>`; }).join('')}</div>`;
  h += `<h2>Backup</h2><div class="card"><p style="margin:0 0 10px;font-size:14px" class="mut">${Sync.refs ? 'Your plans and progress are saved on this device and backed up to your Claude account automatically.' : 'Your plans and progress are saved on this device.'} A backup copy holds everything (plans, levels, fight notes and your save) if you want to move it somewhere else.</p>
    <div class="row wrap"><button class="btn pri" data-act="copyb">Copy backup</button><button class="btn" data-act="pasteb">Paste backup</button></div><div id="bk"></div></div>`;
  $('#v-plans').innerHTML = h;
}

// ================= tabs & events
const RENDER = {battle: () => renderBattle(), team: () => renderTeam(), dex: () => renderDex(), routes: () => renderRoutes(), plans: () => renderPlans()};
function setTab(t, fromUser) {
  if (!RENDER[t]) t = 'battle';
  if (fromUser && st.tab !== t) { st.tab = t; touchState(); } else st.tab = t;
  $$('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  RENDER[t]();
}
function rerender() {
  if (st.ti >= D.trainers.length) st.ti = 0;
  const y = window.scrollY; setTab(st.tab); if (st.tab !== 'routes') window.scrollTo({top: y});
  $('#saveLbl').textContent = st.save ? 'Update .sav' : 'Load .sav';
}

async function loadSav(file) {
  try {
    const buf = await file.arrayBuffer();
    const s = SAVP.parse(buf);
    st.save = s;
    // levels set by hand are dropped once the save catches up (or the mon is gone)
    const now = new Map(); for (const m of s.party.concat(...s.boxes.map(b => b.mons))) now.set(monKey(m), m.level);
    for (const k of Object.keys(st.lvOver)) if (!now.has(k) || now.get(k) >= st.lvOver[k]) delete st.lvOver[k];
    if (!st.placed) { placeAtProgress(); st.placed = true; }
    const nb = badgesOf(s);
    touchSave(); touchState();
    $('#saveLbl').textContent = 'Update .sav';
    toast(`Loaded ${s.party.length} in party, ${s.boxes.reduce((a, b) => a + b.mons.length, 0)} boxed · ${nb} badge${nb === 1 ? '' : 's'}`);
    rerender();
  } catch (e) { toast(e.message || 'Could not read that file'); }
}

function bind() {
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setTab(b.dataset.tab, true); window.scrollTo({top: 0}); } });
  $('#saveBtn').addEventListener('click', () => $('#savInput').click());
  $('#syncBtn').addEventListener('click', syncHelp);
  $('#savInput').addEventListener('change', e => { const f = e.target.files[0]; if (f) loadSav(f); e.target.value = ''; });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#sheet').classList.contains('on')) closeSheet();
    else if (st.tab === 'battle' && !$('#sheet').classList.contains('on') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }
  });
  document.addEventListener('click', e => {
    const tg = e.target;
    if (tg.closest('[data-close]')) { closeSheet(); return; }
    if (mem.calc && tg.closest('#cb') && calcEvents(e)) return;
    const lvb = tg.closest('[data-lv] button');
    if (lvb) {
      const id = lvb.parentElement.dataset.lv, x = myMons().find(y => y.id === id); if (!x) return;
      const v = Math.max(1, Math.min(100, lvOf(x) + +lvb.dataset.d));
      if (v === x.m.level) delete st.lvOver[x.k]; else st.lvOver[x.k] = v;
      touchState(); openMon(id); return;
    }
    const lvr = tg.closest('[data-lvreset]');
    if (lvr) { const x = myMons().find(y => y.id === lvr.dataset.lvreset); if (x) { delete st.lvOver[x.k]; touchState(); openMon(x.id); } return; }
    const a = tg.closest('[data-act]');
    if (a) {
      const act = a.dataset.act;
      if (act === 'prev') step(-1); else if (act === 'next') step(1);
      else if (act === 'pick') openPicker();
      else if (act === 'plan') openPlan();
      else if (act === 'pickme') openMePicker();
      else if (act === 'load') $('#savInput').click();
      else if (act === 'jump') { placeAtProgress(); touchState(); setTab('battle', true); toast('Jumped to your next fights'); }
      else if (act === 'resetko') { const n = D.trainers[st.ti].n; delete st.fainted[n]; delete st.battle[n]; touchState(); renderBattle(); toast('Fight reset'); }
      else if (act === 'ko') {
        const j = +a.closest('[data-j]').dataset.j; const n = D.trainers[st.ti].n; const s = new Set(st.fainted[n] || []);
        s.has(j) ? s.delete(j) : s.add(j);
        if (s.size) st.fainted[n] = [...s].sort((p, q) => p - q); else delete st.fainted[n];
        touchState(); renderBattle();
      } else if (act === 'copyb') {
        const txt = JSON.stringify({ekpocket: 2, state: Object.assign({upd: st.upd}, pick(st, STATE_F)), plans: st.plans, save: st.save, saveUpd: st.saveUpd});
        const show = () => { $('#bk').innerHTML = `<label class="f">Backup text (select all and copy)</label><textarea readonly id="bkt">${esc(txt)}</textarea>`; $('#bkt').select(); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast('Backup copied'), show); else show();
      } else if (act === 'pasteb') {
        $('#bk').innerHTML = `<label class="f">Paste backup text</label><textarea id="bki"></textarea><button class="btn pri" style="margin-top:8px" data-act="restore">Restore</button>`;
      } else if (act === 'restore') {
        try {
          const o = JSON.parse($('#bki').value); if (!o.plans) throw 0;
          for (const [n, p] of Object.entries(o.plans)) { st.plans[n] = Object.assign({}, p, {upd: Date.now()}); delete st.planDel[n]; touchPlan(n); }
          if (o.state) { for (const k of STATE_F) if (o.state[k] !== undefined) st[k] = clone(o.state[k]); }
          else { if (o.starter) st.starter = o.starter; if (o.deadBox) st.deadBox = o.deadBox; }
          touchState();
          if (o.save) { st.save = o.save; touchSave(); }
          rerender(); toast(`Restored ${Object.keys(o.plans).length} plans${o.save ? ', your save' : ''} and settings`);
        } catch (err) { toast("That doesn't look like an EK Pocket backup"); }
      }
      return;
    }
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
    if (sg && sg.parentElement.id === 'df') { st.dexF = sg.dataset.v; touchState(); renderDex(); return; }
    const foe = tg.closest('.foe'); if (foe && !tg.closest('button')) { openCalc(+foe.dataset.j); return; }
  });
  document.addEventListener('input', e => {
    const tg = e.target;
    if (tg.id === 'dq') { st.dexQ = tg.value; touchState(); drawDex(); return; }
    const c = mem.calc; if (!c) return;
    if (tg.id === 'cMeHP') { sideState(c.t, 'me', calcMe().k).hp = +tg.value; touchState(); drawCalc(true); }
    else if (tg.id === 'cFoeHP') { sideState(c.t, 'foe', c.j).hp = +tg.value; touchState(); drawCalc(true); }
  });
  document.addEventListener('change', e => {
    const tg = e.target, c = mem.calc; if (!c) return;
    if (tg.id === 'cMe') { c.k = tg.value; st.active = tg.value; touchState(); drawCalc(); }
    else if (tg.id === 'cFoe') { c.j = +tg.value; st.calcOpen = {n: c.t.n, j: c.j}; touchState(); drawCalc(); }
    else if (tg.id === 'cLv') {
      const x = calcMe(); const v = Math.max(1, Math.min(100, +tg.value || 1));
      if (v === x.m.level) delete st.lvOver[x.k]; else st.lvOver[x.k] = v;
      touchState(); drawCalc();
    }
  });
}

function migrate() {
  if (st.v === 2) return;
  if (st.active && /^(p\d|b\d+-\d+)$/.test(st.active)) { const x = myMons().find(y => y.id === st.active); st.active = x ? x.k : null; }
  if (st.save && !st.saveUpd) st.saveUpd = Date.now();
  for (const p of Object.values(st.plans)) if (!p.upd) p.upd = Date.now();
  if (st.placed || st.save || Object.keys(st.plans).length) st.upd = Date.now();
  st.v = 2; writeLocalNow();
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
  if (!st.placed && !st.save && D.lastSave && st.ti === 0 && !st.upd) {
    // nothing saved yet: guess progress from the last save's levels (mons sit at the next leader's cap)
    const top = Math.max(...D.lastSave.party.map(m => m.level));
    const li = LEADERS.find(i => { const c = capFor(i); return c && c.cap && c.cap >= top; });
    if (li != null) { const a = D.trainers[li].a; st.ti = D.trainers.findIndex(t => t.a === a); }
  }
  if (st.ti >= D.trainers.length) st.ti = 0;
  $('#boot').remove();
  bind();
  setSync('local');
  setTab(st.tab || 'battle');
  if (st.calcOpen && st.tab === 'battle' && D.trainers[st.ti] && D.trainers[st.ti].n === st.calcOpen.n) openCalc(st.calcOpen.j);
  connectCloud();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}
  try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
}
boot();
}
