// Calc + AI logic shared by the app and the Node tests. Needs a global `calc` (Lynn's gen3-calc engine).
(function (root) {
  const C = root.calc;
  const gen = C.Generations.get(3);
  const toID = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  // EK base stats. The engine swaps in EK's MOVES by itself but builds every Pokemon on original Emerald base stats (its own web page
  // passes EK's in by hand), so 78 species were wrong. Write EK's table into the species data once, before any mon is made.
  // build/t_stats.js checks all 386 against EK's Pokemon doc on every ship.
  for (const [n, e] of Object.entries((C.HACK_SPECIES || [])[1] || {})) {
    const s = gen.species.get(toID(n)); if (!s || !e.bs) continue;
    s.baseStats = {hp: e.bs.hp, atk: e.bs.at, def: e.bs.df, spa: e.bs.sa, spd: e.bs.sd, spe: e.bs.sp};
    if (e.weightkg != null) s.weightkg = e.weightkg;
  }
  const ALIAS = {faintattack: 'Feint Attack', hijumpkick: 'High Jump Kick', smellingsalt: 'Smelling Salts', xscissors: 'X-Scissor',
    xscissor: 'X-Scissor', sandattack: 'Sand Attack', vicegrip: 'Vise Grip'};
  function fixMove(n) { n = String(n).replace(/[*?]$/, ''); return ALIAS[toID(n)] || n; }
  // same move whatever the spelling (save names like Ancientpower vs the calc's Ancient Power)
  function sameMove(a, b) { return a != null && b != null && toID(fixMove(a)) === toID(fixMove(b)); }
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
    if ((mon.hasAbility('Swift Swim') && weather === 'Rain') || (mon.hasAbility('Chlorophyll') && weather === 'Sun')) sp *= 2;   // first, as in the game: the order changes the rounding
    const b = (mon.boosts && mon.boosts.spe) || 0;
    sp = Math.floor(sp * (b >= 0 ? (2 + b) / 2 : 2 / (2 - b)));
    if (badgeSpeed) sp = Math.floor(sp * 110 / 100);
    if (mon.hasItem('Macho Brace')) sp = Math.floor(sp / 2);
    if (mon.status === 'par') sp = Math.floor(sp / 4);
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
  // moves that double the finished damage (Facade with a status, Revenge after a hit, Pursuit on a switch, Smelling Salts on paralysis)
  function calcX(x2, att, def, mv, field) { root.__EKX2 = !!x2; try { return C.calculate(gen, att, def, mv, field); } finally { root.__EKX2 = false; } }
  function flat(d) { return Array.isArray(d) ? d.flat() : [d]; }
  // EK move data the calc bundle is missing or has wrong (checked against EK's moves.txt)
  const EKFIX = {'X-Scissor': {basePower: 80, type: 'Bug', category: 'Physical'}, 'Pursuit': {basePower: 50}, 'Pin Missile': {basePower: 15},
    'Future Sight': {basePower: 120, priority: 4}, 'Shadow Sneak': {priority: 1}, 'Ice Shard': {priority: 1}, 'Block': {priority: 3},
    'Vital Throw': {priority: -1}, 'Revenge': {priority: -4}, 'Focus Punch': {priority: -3}, 'Roar': {priority: -6}, 'Whirlwind': {priority: -6}, 'Endure': {priority: 3},
    'Fury Cutter': {basePower: 10, type: 'Bug', category: 'Physical'}};
  function mkMove(name, opts, ov) {
    const o = Object.assign({}, EKFIX[name] || {}, ov || {});
    return new C.Move(gen, name, Object.keys(o).length ? Object.assign({}, opts || {}, {overrides: o}) : (opts || {}));
  }
  const HPT = ['Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'];
  function hiddenPower(iv) {
    let a = 0, b = 0;
    ['hp', 'atk', 'def', 'spe', 'spa', 'spd'].forEach((k, i) => { const v = iv && iv[k] != null ? iv[k] : 31; a += (v & 1) << i; b += ((v >> 1) & 1) << i; });
    return {type: HPT[Math.floor(a * 15 / 63)], bp: Math.floor(b * 40 / 63) + 30};
  }
  // random-power moves: [base power, chance]
  const DIST = {Magnitude: [[10, .05], [30, .1], [50, .2], [70, .3], [90, .2], [110, .1], [150, .05]], Present: [[40, .4], [80, .3], [120, .1]]};
  const NOTE = {Magnitude: 'Random power 10–150 (Magnitude 4–10). Kill % counts every magnitude.', Present: '20% of the time it heals instead.',
    Rollout: 'Power doubles every turn for 5 turns (x2 after Defense Curl).', 'Ice Ball': 'Power doubles every turn for 5 turns.',
    'Fury Cutter': 'Power doubles each hit in a row.', 'Future Sight': 'Hits 2 turns later.', 'Solar Beam': 'Charges a turn first unless it is sunny.',
    'Focus Punch': 'Fails if the user is hit first that turn.', Explosion: 'User faints.', 'Self-Destruct': 'User faints.', 'Dream Eater': 'Only works on a sleeping target.',
    Snore: 'Only works while asleep.', 'Fake Out': 'Only works on its first turn out.', 'Hyper Beam': 'Must recharge next turn.',
    Psywave: 'EK: always does damage equal to its level.', 'Super Fang': 'EK: Dark type. Halves current HP.', 'Bullet Seed': 'EK: always hits twice.'};
  // Gen 3 2-5 hit moves: 2 or 3 hits 3/8 each, 4 or 5 hits 1/8 each (EK made Bullet Seed always 2 and Bone Rush 1 hit)
  const HITS25 = [[2, .375], [3, .375], [4, .125], [5, .125]], MH = {};
  for (const m of gen.moves) { if (Array.isArray(m.multihit) && m.multihit[0] === 2 && m.multihit[1] === 5) { try { if (mkMove(m.name).hits === 3) MH[m.name] = HITS25; } catch (e) {} } }
  function distLine(base, att, def, nm, dist, field, hits) {
    const hp = def.curHP(), mx = def.maxHP(); let lo = 1e9, hi = 0, clo = 1e9, chi = 0, kp = 0, ckp = 0; const rolls = [], crolls = [];
    for (const [bp, w] of dist) {
      const mk = crit => hits ? mkMove(nm, Object.assign({hits: bp}, crit ? {isCrit: true} : {})) : mkMove(nm, crit ? {isCrit: true} : {}, {basePower: bp});
      const r = flat(C.calculate(gen, att, def, mk(false), field).damage);
      const rc = flat(C.calculate(gen, att, def, mk(true), field).damage);
      lo = Math.min(lo, ...r); hi = Math.max(hi, ...r); clo = Math.min(clo, ...rc); chi = Math.max(chi, ...rc);
      kp += w * r.filter(x => x >= hp).length / r.length; ckp += w * rc.filter(x => x >= hp).length / rc.length;
      rolls.push(...r); crolls.push(...rc);
    }
    const pc = v => v > 0 ? Math.max(1, Math.round(v * 100)) : 0;
    return Object.assign(base, {lo, hi, clo, chi, mx, hp, n: 100, kills: pc(kp), critKills: pc(ckp), kp, ckp, pct: true,
      ko: kp >= .999 ? 'guaranteed OHKO' : kp > 0 ? `${pc(kp)}% chance to OHKO` : '', immune: hi === 0, rolls, crolls});
  }
  function fixedLine(base, def, d) {
    const hp = def.curHP(), mx = def.maxHP();
    return Object.assign(base, {lo: d, hi: d, clo: d, chi: d, mx, hp, n: 1, kills: d >= hp && d > 0 ? 1 : 0, critKills: d >= hp && d > 0 ? 1 : 0,
      ko: d >= hp && d > 0 ? 'guaranteed OHKO' : '', immune: d === 0, rolls: [d], crolls: [d]});
  }
  function moveLine(att, def, moveName, field, opt) {
    opt = opt || {};
    const nm = fixMove(moveName); let mv, x2 = (nm === 'Facade' && ['par', 'psn', 'tox', 'brn'].includes(att.status)) || (nm === 'Smelling Salts' && def.status === 'par');
    try { mv = mkMove(nm); } catch (e) { return {name: moveName, err: true}; }
    if (!mv || !mv.name || (mv.bp == null && !mv.type)) return {name: moveName, err: true};
    const base = {name: moveName, type: mv.type, bp: mv.bp, prio: mv.priority || 0, cat: mv.category, note: NOTE[nm] || ''};
    if (nm === 'Counter' || nm === 'Mirror Coat') return Object.assign(base, {status: true, reactive: nm === 'Counter' ? 'Physical' : 'Special',
      note: `Hits back for double the ${nm === 'Counter' ? 'physical' : 'special'} damage it just took.`});
    try {
      if (DIST[nm]) return distLine(base, att, def, nm, DIST[nm], field);
      if (MH[mv.name]) return distLine(Object.assign(base, {note: `Hits 2–5 times: 2 or 3 hits 3/8 each, 4 or 5 hits 1/8 each. Range covers 2 to 5 hits.`}), att, def, mv.name, MH[mv.name], field, true);
      const dt = def.types || typesOf(def.name);
      if (nm === 'Psywave') return fixedLine(base, def, eff('Psychic', dt) === 0 ? 0 : att.level);
      if (nm === 'Super Fang') return fixedLine(base, def, Math.max(1, Math.floor(def.curHP() / 2)));
      if (nm === 'Hidden Power') {
        const h = hiddenPower(att.ivs); mv = mkMove('Hidden Power', {}, {type: h.type, basePower: h.bp});
        Object.assign(base, {type: h.type, bp: h.bp, cat: mv.category, note: `Hidden Power ${h.type}, power ${h.bp} (from its IVs).`, hpType: h.type});
      } else if (/^Hidden Power /.test(nm)) {
        // EK gives trainers typed Hidden Powers (HP Grass, HP Ice...) as their own moves: that type, power 70
        Object.assign(base, {note: `${nm}: its own move in EK, ${mv.type} type, power ${mv.bp}.`, hpType: mv.type});
      } else if (nm === 'Revenge' && opt.theirs) {
        x2 = true; base.note = 'Shown at double power: it moves last, after you hit it.';
      }
    } catch (e) { return Object.assign(base, {err: true}); }
    if (mv.category === 'Status' || (!mv.bp && !FIXED.includes(mv.name))) return Object.assign(base, {status: true});
    let r, rc;
    try {
      r = calcX(x2, att, def, mv, field);
      rc = opt.noCrit ? r : calcX(x2, att, def, /^Hidden Power/.test(nm) ? new C.Move(gen, mv.name, {isCrit: true, overrides: {type: mv.type, basePower: mv.bp}}) : mkMove(nm, {isCrit: true}), field);
    } catch (e) { return Object.assign(base, {err: true}); }
    const rolls = flat(r.damage), crolls = flat(rc.damage);
    const hp = def.curHP(), mx = def.maxHP();
    let ko = '';
    try { ko = r.kochance().text || ''; } catch (e) { ko = ''; }
    const bp = ((r.rawDesc && r.rawDesc.moveBP) || mv.bp) * (x2 ? 2 : 1);
    const z = Object.assign(base, {
      bp, lo: Math.min(...rolls), hi: Math.max(...rolls), clo: Math.min(...crolls), chi: Math.max(...crolls),
      mx, hp, kills: rolls.filter(x => x >= hp).length, critKills: crolls.filter(x => x >= hp).length, n: rolls.length, ko,
      immune: Math.max(...rolls) === 0, rolls, crolls,
    });
    if (nm === 'Pursuit' && opt.theirs) {
      try { const rs = flat(calcX(true, att, def, mv, field).damage); z.swLo = Math.min(...rs); z.swHi = Math.max(...rs); z.swKills = rs.filter(x => x >= hp).length;
        z.note = `Double power if you switch out: ${z.swLo}–${z.swHi} HP to the mon leaving.`; } catch (e) {}
    }
    return z;
  }
  // Counter / Mirror Coat: double the damage your best hit of that kind does, if it survives the hit
  function reactive(z, mine, foe, me) {
    const fh = foe.curHP(), cands = mine.filter(y => !y.status && !y.err && y.cat === z.reactive && y.lo < fh);
    if (!cands.length) return Object.assign(z, {status: true, note: z.note + (mine.some(y => !y.status && y.cat === z.reactive) ? ' Your hits of that kind KO it first.' : ' You have no ' + z.reactive.toLowerCase() + ' moves, so it does nothing.')});
    const y = cands.sort((a, b) => b.hi - a.hi)[0], rolls = y.rolls.filter(v => v < fh).map(v => 2 * v), hp = me.curHP();
    return Object.assign(z, {status: false, lo: Math.min(...rolls), hi: Math.max(...rolls), clo: Math.min(...rolls), chi: Math.max(...rolls), mx: me.maxHP(), hp,
      kills: Math.round(16 * rolls.filter(v => v >= hp).length / rolls.length), critKills: 0, n: 16, ko: '', rolls, crolls: rolls, immune: false,
      note: `${z.note} Shown for your ${y.name} when it survives.`});
  }
  // Secret Power's 30% effect depends on the ground (game: BattleSetup_GetTerrainId). Sand (Route 113 ash, sandstorm) cuts accuracy; other tiles vary by where you stand.
  function secretPower(f) {
    const a = f.area || '';
    if (f.weather === 'Sand' || /Route 113|Desert/i.test(a)) return {k: 'acc', txt: 'accuracy −1 (moves start to miss)'};
    if (/Gym|Elite|Tower|Building|Hideout|Institute|Center|Ship|House|Museum/i.test(a)) return {k: 'par', txt: 'paralysis'};
    if (/Cave|Tunnel|Path|Cavern|Mirage|Victory Road|Pyre|Mansion/i.test(a)) return {k: 'fl', txt: 'flinch'};
    return {k: 'par', txt: 'paralysis (poison if you fight standing in tall grass, accuracy −1 on sand)'};
  }
  // full calc both ways
  function run(meO, foeO, f) {
    const me = mkMon(meO), foe = mkMon(foeO);
    const F = fields(f);
    const sMe = speedOf(me, (f.badges || 0) >= 2, f.weather), sFoe = speedOf(foe, false, f.weather);
    const out = {
      me, foe, sMe, sFoe,
      mine: me._moves.map(m => moveLine(me, foe, m, F.me)),
      theirs: foe._moves.map(m => moveLine(foe, me, m, F.foe, {theirs: true})),
    };
    const sp = secretPower(f); for (const z of out.mine.concat(out.theirs)) if (fixMove(z.name) === 'Secret Power') { z.note = `30% extra effect here: ${sp.txt}.`; z.sp = sp; }
    out.theirs.forEach(z => { if (z.reactive) reactive(z, out.mine, foe, me); });
    return out;
  }
  // ---- Which moves the trainer AI is likely to click (Gen 3 Emerald AI_TryToFaint)
  // Kill seen (simulated roll, no crits) = +4. Damaging moves that aren't its strongest = -1.
  // Status moves, fixed/variable-power moves and 'discouraged' moves (Explosion, Hyper Beam...) aren't touched by that,
  // so they stay possible picks. Trainers without TryToFaint (AI flags without 2) pick randomly among moves that work.
  // EK turned Superpower, Overheat, Sky Attack, Water Spout, Eruption and Spit Up into plain damage moves, so the AI rates them like any other
  const AI_DISC = ['Explosion', 'Self-Destruct', 'Dream Eater', 'Razor Wind', 'Hyper Beam', 'Blast Burn', 'Hydro Cannon', 'Frenzy Plant', 'Skull Bash', 'Solar Beam', 'Focus Punch'];
  const AI_DYN = ['Magnitude', 'Present', 'Flail', 'Reversal', 'Low Kick', 'Seismic Toss', 'Night Shade', 'Sonic Boom', 'Dragon Rage', 'Super Fang', 'Psywave', 'Endeavor', 'Counter', 'Mirror Coat', 'Bide', 'Hidden Power'];
  const ST_SLP = ['Hypnosis', 'Sleep Powder', 'Spore', 'Sing', 'Lovely Kiss', 'Grass Whistle', 'Yawn'], ST_PAR = ['Thunder Wave', 'Stun Spore', 'Glare'],
    ST_PSN = ['Toxic', 'Poison Powder', 'Poison Gas'], WEATHER = {'Rain Dance': 'Rain', 'Sunny Day': 'Sun', Sandstorm: 'Sand', Hail: 'Hail'};
  function useless(z, t) {
    const n = fixMove(z.name).replace(/^Hidden Power.*/, 'Hidden Power'), ty = t.types || [], ab = t.ability || '';
    if (z.immune) return true;
    if ([...ST_SLP, ...ST_PAR, ...ST_PSN, 'Will-O-Wisp'].includes(n) && t.status) return true;
    if (ST_SLP.includes(n) && ['Insomnia', 'Vital Spirit'].includes(ab)) return true;
    if (ST_PAR.includes(n) && (ab === 'Limber' || (n === 'Thunder Wave' && ty.includes('Ground')))) return true;
    if (ST_PSN.includes(n) && (ab === 'Immunity' || ty.includes('Poison') || ty.includes('Steel'))) return true;
    if (n === 'Will-O-Wisp' && (ab === 'Water Veil' || ty.includes('Fire'))) return true;
    if (n === 'Leech Seed' && ty.includes('Grass')) return true;
    if (WEATHER[n] && WEATHER[n] === t.weather) return true;
    return false;
  }
  // theirs: run().theirs vs this target; t: {types, ability, status, weather}; flags: trainer AI flags
  function aiPicks(theirs, t, flags) {
    const ok = theirs.filter(z => !z.err && !useless(z, t));
    if (!(flags & 2)) return ok.map(z => ({z, why: 'random'}));
    const kind = z => { const n = fixMove(z.name); return z.status ? 'status' : AI_DYN.includes(n) ? 'dyn' : AI_DISC.includes(n) ? 'disc' : 'dmg'; };
    const killers = ok.filter(z => (kind(z) === 'dmg' || (kind(z) === 'disc' && !/Explosion|Self-Destruct/.test(z.name))) && z.kills > 0);
    const sure = killers.filter(z => z.kills === z.n);
    if (sure.length) return sure.map(z => ({z, why: 'kill', p: 1}));
    const out = killers.map(z => ({z, why: 'kill', p: z.kills / z.n}));
    const dmg = ok.filter(z => kind(z) === 'dmg').sort((a, b) => b.hi - a.hi);
    if (dmg.length) { const top = dmg[0]; for (const z of dmg) if ((z === top || z.hi >= top.lo) && !out.some(o => o.z === z)) out.push({z, why: z === top ? 'best' : 'maybe'}); }
    for (const z of ok) if (kind(z) !== 'dmg' && !out.some(o => o.z === z)) out.push({z, why: kind(z)});
    return out;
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
    let mv; try { mv = mkMove(fixMove(name)); } catch (e) { return null; }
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

  // doubles: 'foes' = hits both foes (half damage while both are up, Gen 3 MOVE_TARGET_BOTH); 'all' = hits everyone else, partner too (full damage)
  function spreadOf(name) { let m; try { m = mkMove(fixMove(name)); } catch (e) { return null; } return m.target === 'allAdjacentFoes' ? 'foes' : m.target === 'allAdjacent' ? 'all' : null; }
  root.EKLogic = {NOTE, DIST, gen, toID, fixMove, mkMon, mkMove, speedOf, fields, moveLine, run, nextMon, typesOf, eff, aiPicks, hiddenPower, spreadOf, sameMove, MH};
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
const STATE_F = ['ti', 'tab', 'active', 'starter', 'deadBox', 'placed', 'lvOver', 'itemOver', 'evoOver', 'moveOver', 'partyOver', 'favItems', 'planHide', 'fainted', 'battle', 'dexQ', 'dexF', 'calcOpen', 'run', 'runs', 'guideKey'];
const DEFAULTS = {v: 3, upd: 0, ti: 0, tab: 'battle', active: null, starter: 'auto', deadBox: 14, placed: false, lvOver: {}, fainted: {}, battle: {}, dexQ: '', dexF: 'all', calcOpen: null, foeView: 'glance', monView: 'box', itemOver: {}, evoOver: {}, moveOver: {}, partyOver: [], favItems: ['Oran Berry', 'Lum Berry'], planMin: {}, planHide: {},
  run: null, runs: [], guideKey: '', save: null, saveUpd: 0, plans: {}, planDel: {}, synced: false};
let localOK = true;
function loadLocal() { try { const o = JSON.parse(localStorage.getItem(LKEY)); return o && typeof o === 'object' ? o : {}; } catch (e) { localOK = false; return {}; } }
const st = Object.assign(clone(DEFAULTS), loadLocal());
// Move names stored by app versions before 24 Dec 2026, which read EK's reused save slots under their vanilla names.
// EK has none of these moves, so renaming is always safe to repeat.
const OLD_MV = {'Sludge': 'Sludge Bomb', 'Icicle Spear?': 'Ice Shard', 'Horn Drill?': 'Drill Run', 'Skull Bash?': 'Head Smash', 'Spark?': 'Wild Charge', 'Fury Cutter?': 'X-scissors',
  'Eruption?': 'Draco Meteor', 'Arm Thrust?': 'Force Palm', 'Astonish?': 'Shadow Sneak', 'Air Cutter?': 'Air Slash', 'Metal Sound?': 'Flash Cannon'};
const newMv = n => OLD_MV[n] || n;
function fixMoveNames(sv) {
  if (sv) for (const m of (sv.party || []).concat(...(sv.boxes || []).map(b => b.mons || []))) if (m && m.moves) m.moves = m.moves.map(newMv);
  return sv;
}
function fixShape() {
  for (const k of ['lvOver', 'fainted', 'battle', 'plans', 'planDel', 'itemOver', 'evoOver', 'moveOver', 'planMin', 'planHide']) if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
  fixMoveNames(st.save);
  for (const o of Object.values(st.moveOver)) if (o && Array.isArray(o.moves)) o.moves = o.moves.map(newMv);
  for (const p of Object.values(st.plans)) if (p && Array.isArray(p.steps)) for (const s of p.steps) if (s && s.mv) s.mv = newMv(s.mv);
  if (!Array.isArray(st.runs)) st.runs = [];
  if (!Array.isArray(st.partyOver)) st.partyOver = [];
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

// light / dark / follow the phone: kept on this device only
const MODE_KEY = 'ekpocket.mode';
function getMode() { try { return localStorage.getItem(MODE_KEY) || 'auto'; } catch (e) { return 'auto'; } }
function applyMode(m = getMode()) {
  const r = document.documentElement;
  if (m === 'light' || m === 'dark') r.dataset.theme = m; else delete r.dataset.theme;
  const mt = document.querySelector('meta[name="theme-color"]'); if (mt) requestAnimationFrame(() => mt.setAttribute('content', getComputedStyle(r).getPropertyValue('--em2').trim() || '#08372a'));
}
applyMode();
const SYNC_TXT = {loading: 'Loading', saving: 'Saving', synced: 'Saved', local: 'On device', offline: 'Offline', error: 'Not saved', syncing: 'Syncing', setup: 'Set up sync', pending: 'Saved'};
function setSync(s) {
  Sync.status = s;
  const shown = s === 'local' && !localOK ? 'error' : s;
  const b = $('#setBtn'); if (b) b.classList.toggle('warn', shown === 'error' || shown === 'offline');
  const el = $('#setSync'); if (el) el.innerHTML = syncLine();
}
// what the saving status means, for the Settings sheet
function syncLine() {
  const s = Sync.status === 'local' && !localOK ? 'error' : Sync.status;
  const on = typeof Gist !== 'undefined' && Gist.on();
  const m = s === 'synced' ? (on ? 'Synced through GitHub.' : 'Saved on this device and backed up to your Claude account.')
    : s === 'saving' || s === 'syncing' ? 'Saving your latest change…'
    : s === 'loading' ? 'Fetching your saved progress. Your changes are kept on this device meanwhile.'
    : s === 'offline' ? "No connection. Changes are saved on this device and will back up when you're online."
    : s === 'error' ? 'Your changes could not be saved here. Copy a backup below to keep them.'
    : 'Saved on this device.';
  return `<b class="s-${esc(s || 'local')}"><i class="sdot"></i> ${esc(on && s === 'synced' ? 'Synced' : SYNC_TXT[s] || 'On device')}</b><span class="sm mut"> ${esc(m)}</span>`;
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
    if (r.save && (r.upd || 0) > (st.saveUpd || 0)) { st.save = fixMoveNames(clone(r.save)); st.saveUpd = r.upd; saveLocal(); remoteChanged(); }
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
      this.err = e.status === 401 ? 'Your GitHub token stopped working. Reconnect sync in Settings (gear, top right).' : e.status === 404 ? 'The sync gist was deleted. Reconnect sync in Settings (gear, top right).' : 'Sync failed. It will try again shortly.';
      setSync(e.status ? 'error' : 'offline');
      if (manual) toast(this.err);
    }
    this.busy = false;
    if (this.again) { this.again = false; setTimeout(() => this.syncNow(), 500); }
    if ($('#syncCard')) drawSyncCard();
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
const mvInfo = n => D.moves[mvName(String(n).replace(/^HP /, 'Hidden Power '))] || null;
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
// the form it evolved from (for Undo one stage at a time)
function preEvo(sp) { const n = normSp(sp); for (const [from, l] of Object.entries(EVO)) if (l.some(e => normSp(e.to) === n)) return from; return null; }
function curSave() { return st.save || D.lastSave; }
// in-app changes layered on top of the save: an evolution done here, a held item set in the calc
function evolvedAbility(from, to, ab) {
  const a = D.sav.ek[key(from)], b = D.sav.ek[key(to)]; if (!b) return ab;
  const slot = a ? Math.max(0, a.ab.indexOf(ab)) : 0; return b.ab[Math.min(slot, b.ab.length - 1)];
}
function applyOver(k, m) {
  const ev = st.evoOver[k], it = st.itemOver[k], mo = st.moveOver[k];
  if (!ev && it == null && !mo) return m;
  const o = Object.assign({}, m);
  if (mo) { o.moves = mo.moves.slice(); o.movesFrom = m.moves; }
  if (ev && ev !== m.species) {
    o.species = ev; o.evoFrom = m.species; o.ability = evolvedAbility(m.species, ev, m.ability);
    // stats for the evolved form at the save's level (EK has no EVs); HP goes up by the max HP it gains, like in game
    const e = D.sav.ek[key(ev)];
    o.stats = e && m.ivs && window.EKSav ? window.EKSav.calcStats({hp: e.b[0], atk: e.b[1], def: e.b[2], spa: e.b[3], spd: e.b[4], spe: e.b[5]}, m.ivs, m.level, m.nature) : null;
    if (o.stats && m.stats && m.curHP != null) o.curHP = Math.max(0, Math.min(o.stats.hp, m.curHP + o.stats.hp - m.stats.hp));
    if (key(m.nickname || '') === key(m.species)) o.nickname = ev.toUpperCase();
  }
  if (it != null) { o.item = it; o.itemFrom = m.item || ''; }
  return o;
}
function myMons() {
  const s = curSave(); if (!s) return [];
  const out = s.party.map((m, i) => { const k = monKey(m); return {id: 'p' + i, k, m: applyOver(k, m), loc: 'Party', party: true}; });
  for (const b of s.boxes) for (const m of b.mons) { const k = monKey(m); out.push({id: `b${b.box}-${m.slot}`, k, m: applyOver(k, m), loc: `Box ${b.box}`, dead: b.box === st.deadBox}); }
  // party swaps made in the app (hold a party mon on the Battle page)
  const po = st.partyOver;
  if (po.length && po.every(k => out.some(x => x.k === k && !x.dead))) {
    const at = new Map(po.map((k, i) => [k, i]));
    for (const x of out) { const inP = at.has(x.k); if (inP !== !!x.party) { x.swapped = true; x.party = inP; x.loc = inP ? 'Party' : 'Box (swapped out)'; } }
    out.sort((a, b) => (at.has(a.k) ? at.get(a.k) : 99) - (at.has(b.k) ? at.get(b.k) : 99));
  }
  return out;
}
// Party / Box toggle: in battle you only see your party, theorycrafting gets the whole box
function viewMons() { const a = alive(); if (st.monView !== 'party') return a; const p = a.filter(x => x.party); return p.length ? p : a; }
const alive = () => myMons().filter(x => !x.dead && !x.m.egg);
function activeMon() { return alive().find(x => x.k === st.active) || viewMons()[0] || null; }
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
// gym leaders: everyone is at the level cap, 1 exp short of the next level (how the save prep leaves them)
function leaderCap(t) { const i = t ? TIDX[t.n] : null; if (i == null || !LEADERS.includes(i)) return null; const c = capFor(i); return c && c.cap ? c.cap : null; }
function fightLv(x, t) { const lv = lvOf(x), c = leaderCap(t); return c && lv < c ? c : lv; }
// self-check: a party mon's stats in the save were worked out by the game itself. The calc must land on the same numbers; '' = they match
function statClash(x) {
  const m = x.m; if (!x.party || x.swapped || m.evoFrom || !m.stats || lvOf(x) !== m.level) return '';
  try {
    const c = L.mkMon({species: calcName(m.species), level: m.level, nature: m.nature, ivs: m.ivs, ability: m.ability, moves: []});
    const r = Object.assign({}, c.rawStats, {hp: c.maxHP()});
    return ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].filter(k => m.stats[k] != null && r[k] !== m.stats[k]).map(k => `${k === 'hp' ? 'HP' : STATN[STATK.indexOf(k)]} ${r[k]}, save ${m.stats[k]}`).join('; ');
  } catch (e) { return ''; }
}
function growthOf(x) { const k = key(x.m.species); return x.m.growth || D.sav.growth[k] || ((D.sav.sp || []).find(s => s && key(s[0]) === k) || [])[1] || null; }
function meInput(x, t, over = {}) {
  const m = x.m, lv = over.level || fightLv(x, t);
  const o = {species: calcName(m.species), level: lv, nature: m.nature, ivs: m.ivs, ability: m.ability, item: m.item, moves: m.moves.map(mvName), status: m.status || ''};
  if (x.party && m.curHP != null && lv === m.level && !m.evoFrom) o.curHP = m.curHP;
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
  return {area: t.a, weather: f.weather != null ? (f.weather || undefined) : t.w, badges: t.b, doubles: !!t.d, myReflect: !!f.myRef, myLightScreen: !!f.myLS, foeReflect: !!f.foeRef, foeLightScreen: !!f.foeLS};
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
// ================= what abilities and held items do (Gen 3 rules, which EK keeps) + EK-specific notes
// EK changes which Pokémon get which ability (the app's data already uses EK's), not what abilities do.
const EK_AB_NOTE = 'EK uses the Gen 3 effect. What EK changes is which Pokémon get this ability.';
const ABIL_INFO = {
  'Air Lock': ['Weather has no effect while it is out.'],
  'Arena Trap': ['Grounded foes can\'t switch out or flee (Flying types and Levitate are free).', 'Lead a Flying type or something you can lose when catching Diglett or Trapinch.'],
  'Battle Armor': ['Can\'t be hit by critical hits.', 'Battle Armor mons are a key answer to crit-heavy fights in EK.'],
  'Blaze': ['Fire moves do 1.5x when at 1/3 HP or less.', 'Pre-damage your starter into Blaze range to set up KOs.'],
  'Chlorophyll': ['Speed doubles in sun.', 'Huge in Flannery\'s gym and Magma Hideout (permanent sun).'],
  'Clear Body': ['Its stats can\'t be lowered by the foe (Intimidate does nothing).'],
  'Cloud Nine': ['Weather has no effect while it is out.'],
  'Color Change': ['Its type changes to the type of the move that just hit it.'],
  'Compound Eyes': ['Its moves are 1.3x more accurate.'],
  'Cute Charm': ['30% chance to infatuate on contact (opposite gender).'],
  'Damp': ['Nobody can use Explosion or Self-Destruct while it is out.'],
  'Drizzle': ['Sets rain for the whole battle when it comes in.'],
  'Drought': ['Sets sun for the whole battle when it comes in.'],
  'Early Bird': ['Wakes up from sleep twice as fast.'],
  'Effect Spore': ['10% chance to poison, paralyse or sleep you on contact.'],
  'Flame Body': ['30% chance to burn you on contact.'],
  'Flash Fire': ['Immune to Fire moves; after one hits it, its own Fire moves do 1.5x.'],
  'Forecast': ['Castform changes type with the weather: Fire in sun, Water in rain, Ice in hail.'],
  'Guts': ['1.5x Attack while it has a status; burn doesn\'t halve its Attack.', 'Don\'t status it. The AI also loves Toxic on its partner\'s Guts mon.'],
  'Huge Power': ['Doubles its Attack.', 'Tate & Liza strat: Skill Swap Medicham to steal Huge Power.'],
  'Hustle': ['1.5x Attack, but its physical moves are 20% less accurate.'],
  'Hyper Cutter': ['Its Attack can\'t be lowered by the foe.'],
  'Illuminate': ['No effect in battle.'],
  'Immunity': ['Can\'t be poisoned.'],
  'Inner Focus': ['Can\'t flinch.', 'Fake Out does nothing to it.'],
  'Insomnia': ['Can\'t fall asleep.'],
  'Intimidate': ['Lowers your Attack by 1 when it comes in.', 'Crits ignore Intimidate, so stacking drops doesn\'t stop crit risk.'],
  'Keen Eye': ['Its accuracy can\'t be lowered.'],
  'Levitate': ['Immune to Ground moves.'],
  'Lightning Rod': ['In doubles, draws single-target Electric moves to itself. No immunity in Gen 3.'],
  'Limber': ['Can\'t be paralysed.'],
  'Liquid Ooze': ['Draining moves (Giga Drain, Absorb…) hurt the user instead of healing it.'],
  'Magma Armor': ['Can\'t be frozen.'],
  'Magnet Pull': ['Steel-type foes can\'t switch out.'],
  'Marvel Scale': ['1.5x Defense while it has a status.'],
  'Minus': ['1.5x Special Attack in doubles if its partner has Plus.', 'Calc Plusle/Minun at +1 SpA in their doubles.'],
  'Natural Cure': ['Its status is cured when it switches out.'],
  'Oblivious': ['Can\'t be infatuated.'],
  'Overgrow': ['Grass moves do 1.5x when at 1/3 HP or less.', 'Pre-damage Grovyle/Sceptile into Overgrow to OHKO with Leaf Blade or Magical Leaf.'],
  'Own Tempo': ['Can\'t be confused.'],
  'Pickup': ['No effect in battle.'],
  'Plus': ['1.5x Special Attack in doubles if its partner has Minus.', 'Calc Plusle/Minun at +1 SpA in their doubles.'],
  'Poison Point': ['30% chance to poison you on contact.'],
  'Pressure': ['Your moves use 2 PP against it.', 'Pressure activating on entry resets the Volt Absorb AI to a 50/50 guess.'],
  'Pure Power': ['Doubles its Attack.'],
  'Rain Dish': ['Heals 1/16 of its HP each turn in rain.'],
  'Rock Head': ['Takes no recoil damage.', 'Lets Golem spam Head Smash without recoil.'],
  'Rough Skin': ['You lose 1/16 of your HP when you hit it with a contact move.'],
  'Run Away': ['No effect in trainer battles.'],
  'Sand Stream': ['Sets a sandstorm for the whole battle when it comes in.'],
  'Sand Veil': ['Harder to hit in a sandstorm.'],
  'Serene Grace': ['Doubles the chance of its moves\' extra effects (flinch, paralysis…).'],
  'Shadow Tag': ['You can\'t switch out while it is out.', 'Wobbuffet with Shadow Tag is the classic way to catch the Dusclops that Teleports.'],
  'Shed Skin': ['1 in 3 chance each turn to cure its own status.'],
  'Shell Armor': ['Can\'t be hit by critical hits.', 'Shell Armor Slowbro is a staple for the E4; Clamperl uses it on Brawly.'],
  'Shield Dust': ['Blocks the extra effects of your moves (flinch, burn, stat drops…).'],
  'Soundproof': ['Immune to sound moves (Hyper Voice, Perish Song, Roar…).'],
  'Speed Boost': ['+1 Speed at the end of every turn.'],
  'Static': ['30% chance to paralyse you on contact.'],
  'Stench': ['No effect in battle.'],
  'Sticky Hold': ['Its item can\'t be stolen or swapped.'],
  'Sturdy': ['Gen 3 Sturdy only blocks one-hit-KO moves (Guillotine, Horn Drill, Sheer Cold). It does NOT let it survive a big hit at 1 HP.'],
  'Suction Cups': ['Can\'t be forced out by Roar or Whirlwind.'],
  'Swarm': ['Bug moves do 1.5x when at 1/3 HP or less.'],
  'Swift Swim': ['Speed doubles in rain.', 'Swift Swim attackers carry the rain splits (Archie, Juan, Glacia).'],
  'Synchronize': ['If you burn, paralyse or poison it, you get the same status.'],
  'Thick Fat': ['Takes half damage from Fire and Ice moves.'],
  'Torrent': ['Water moves do 1.5x when at 1/3 HP or less.'],
  'Trace': ['Copies your ability when it comes in.'],
  'Truant': ['Can only act every other turn.', 'Norman\'s Espeon Skill Swaps Truant off Slaking on turn 1.'],
  'Vital Spirit': ['Can\'t fall asleep.'],
  'Volt Absorb': ['Electric attacks heal it by 1/4 instead of doing damage. Thunder Wave still works on it in Gen 3.', 'AI quirk: it only stops using Electric moves after it has hit your Volt Absorb mon with one. Switching, Intimidate or Pressure makes it a 50/50 guess again.'],
  'Water Absorb': ['Water attacks heal it by 1/4 instead of doing damage.'],
  'Water Veil': ['Can\'t be burned.'],
  'White Smoke': ['Its stats can\'t be lowered by the foe (Intimidate does nothing).'],
  'Wonder Guard': ['Only super-effective moves can hurt it (weather, poison and burn still do).'],
};
ABIL_INFO['Compoundeyes'] = ABIL_INFO['Compound Eyes']; ABIL_INFO['Lightningrod'] = ABIL_INFO['Lightning Rod'];
const BERRY_EK = 'In EK you can\'t harvest berry trees until the postgame, so berries are limited.';
const TYPE_ITEM = {'Black Belt': 'Fighting', 'Black Glasses': 'Dark', 'BlackGlasses': 'Dark', 'Charcoal': 'Fire', 'Dragon Fang': 'Dragon', 'Hard Stone': 'Rock', 'Magnet': 'Electric', 'Metal Coat': 'Steel',
  'Miracle Seed': 'Grass', 'Mystic Water': 'Water', 'Never-Melt Ice': 'Ice', 'NeverMeltIce': 'Ice', 'Poison Barb': 'Poison', 'Sharp Beak': 'Flying', 'Silk Scarf': 'Normal', 'Silver Powder': 'Bug', 'SilverPowder': 'Bug',
  'Soft Sand': 'Ground', 'Spell Tag': 'Ghost', 'Twisted Spoon': 'Psychic', 'TwistedSpoon': 'Psychic'};
const ITEM_INFO = {
  'Berry Juice': ['Restores 20 HP once, when it drops to half HP or less.'],
  'Oran Berry': ['Restores 10 HP once, when it drops to half HP or less.', BERRY_EK],
  'Sitrus Berry': ['Restores 30 HP once, when it drops to half HP or less (a flat 30 in Gen 3, not 25%).', BERRY_EK],
  'Cheri Berry': ['Cures paralysis once.', 'Run one on whatever is likely to eat Thunder Wave. ' + BERRY_EK],
  'Chesto Berry': ['Wakes it up once.', BERRY_EK],
  'Pecha Berry': ['Cures poison once.', BERRY_EK],
  'Rawst Berry': ['Cures a burn once.', BERRY_EK],
  'Persim Berry': ['Cures confusion once.', BERRY_EK],
  'Lum Berry': ['Cures any status or confusion once.', BERRY_EK],
  'Leppa Berry': ['Restores 10 PP to a move that runs out.', 'Used on Flail Gyarados and Slowbro (with Recycle). ' + BERRY_EK],
  'Liechi Berry': ['+1 Attack when it drops to 1/4 HP or less.', 'Finish it in one hit, or it comes back stronger.'],
  'Petaya Berry': ['+1 Special Attack when it drops to 1/4 HP or less.'],
  'Salac Berry': ['+1 Speed when it drops to 1/4 HP or less.', 'It may outspeed you after you chip it.'],
  'Ganlon Berry': ['+1 Defense when it drops to 1/4 HP or less.'],
  'Apicot Berry': ['+1 Special Defense when it drops to 1/4 HP or less.'],
  'Starf Berry': ['+2 to a random stat when it drops to 1/4 HP or less.'],
  'Bright Powder': ['Your moves are 10% less accurate against it.', 'Common in Magma and Aqua Hideout: plan for misses.'],
  'BrightPowder': ['Your moves are 10% less accurate against it.', 'Common in Magma and Aqua Hideout: plan for misses.'],
  'Lax Incense': ['Your moves are less accurate against it, like a weaker BrightPowder.', 'The guides treat it as basically a BrightPowder.'],
  'Choice Band': ['1.5x Attack, but it is locked into the first move it uses until it switches.', 'Bait the move you want, then it is stuck with it (e.g. Matt\'s Tauros).'],
  'Focus Band': ['10% chance to survive a hit that would KO it, on 1 HP.', 'Counted as a risk: a KO isn\'t guaranteed.'],
  "King's Rock": ['Gives many of its attacks an extra 10% flinch chance.'],
  'Leftovers': ['Heals 1/16 of its HP at the end of every turn.'],
  'Light Ball': ['Doubles Pikachu\'s Special Attack (Gen 3: not Attack).'],
  'Lucky Punch': ['Chansey only: much higher critical hit rate.'],
  'Stick': ['Farfetch\'d only: much higher critical hit rate.'],
  'Quick Claw': ['About 1 in 5 chance to move first, even if it\'s slower.', 'Counted as a risk: being faster doesn\'t always mean you move first.'],
  'Scope Lens': ['Higher critical hit rate.'],
  'Shell Bell': ['Heals 1/8 of the damage it deals.'],
  'Soul Dew': ['Latios/Latias only: 1.5x Special Attack and Special Defense.'],
  'Thick Club': ['Cubone/Marowak only: doubles Attack.'],
  'Deep Sea Tooth': ['Clamperl only: doubles Special Attack.'],
  'DeepSeaTooth': ['Clamperl only: doubles Special Attack.'],
  'Deep Sea Scale': ['Clamperl only: doubles Special Defense.'],
  'DeepSeaScale': ['Clamperl only: doubles Special Defense.'],
  'Sea Incense': ['Water moves do 1.05x.'],
  'White Herb': ['Undoes its first stat drop.', 'There is one White Herb in the game; the guides save it to cancel Intimidate on Glacia.'],
  'Macho Brace': ['Halves its Speed.'],
  'Red Scarf': ['Contest item: no effect in battle.'], 'Blue Scarf': ['Contest item: no effect in battle.'], 'Green Scarf': ['Contest item: no effect in battle.'],
  'Pink Scarf': ['Contest item: no effect in battle.'], 'Yellow Scarf': ['Contest item: no effect in battle.'],
};
for (const [it, ty] of Object.entries(TYPE_ITEM)) ITEM_INFO[it] = ITEM_INFO[it] || [`Its ${ty} moves do 1.1x damage.`];
function infoFor(kind, name) {
  if (kind === 'ab') { const v = ABIL_INFO[name]; return {title: name, kind: 'Ability', d: v ? v[0] : 'No description yet.', ek: [EK_AB_NOTE].concat(v && v[1] ? [v[1]] : [])}; }
  const v = ITEM_INFO[name]; return {title: name, kind: 'Held item', d: v ? v[0] : 'No description yet.', ek: v && v[1] ? [v[1]] : []};
}
// ================= move descriptions (vanilla Gen 3: accuracy, PP, effect, priority). EK changes from moves.txt are layered on top in moveInfo().
// acc 0 = no accuracy check / never misses
const MOVE_D = {
  'Absorb': [100, 20, 'Heals the user by half the damage dealt.'],
  'Acid': [100, 30, '10% chance to lower the target\'s Defense by 1.'],
  'Acid Armor': [0, 40, 'Raises the user\'s Defense by 2.'],
  'Aerial Ace': [0, 20, 'Never misses.'],
  'Aeroblast': [95, 5, 'High critical-hit ratio.'],
  'Agility': [0, 30, 'Raises the user\'s Speed by 2.'],
  'Amnesia': [0, 20, 'Raises the user\'s Sp. Def by 2.'],
  'Ancient Power': [100, 5, '10% chance to raise all the user\'s stats by 1.'],
  'Aromatherapy': [0, 5, 'Cures the status of every mon in the user\'s party.'],
  'Assist': [0, 20, 'Uses a random move from another mon in the user\'s party.'],
  'Attract': [100, 15, 'Infatuates a target of the opposite gender: 50% chance each turn that it can\'t move.'],
  'Aurora Beam': [100, 20, '10% chance to lower the target\'s Attack by 1.'],
  'Barrier': [0, 30, 'Raises the user\'s Defense by 2.'],
  'Baton Pass': [0, 40, 'Switches out and passes stat changes, Substitute and some other effects to the mon coming in.'],
  'Beat Up': [100, 10, 'One hit for each healthy, unstatused mon in the user\'s party.'],
  'Belly Drum': [0, 10, 'Cuts the user\'s HP by half to max out its Attack.'],
  'Bide': [0, 10, 'Takes hits for 2 turns, then hits back for double the damage taken.'],
  'Bind': [75, 20, 'Traps the target and hurts it for 1/16 of its HP each turn for 2–5 turns.'],
  'Bite': [100, 25, '30% chance to flinch.'],
  'Blast Burn': [90, 5, 'The user has to recharge next turn.'],
  'Blaze Kick': [90, 10, 'High critical-hit ratio. 10% chance to burn.'],
  'Blizzard': [70, 5, '10% chance to freeze. Hits both foes in doubles.'],
  'Block': [0, 5, 'The target can\'t switch out.'],
  'Body Slam': [100, 15, '30% chance to paralyze.'],
  'Bone Club': [85, 20, '10% chance to flinch.'],
  'Bone Rush': [80, 10, 'Hits 2–5 times.'],
  'Bonemerang': [90, 10, 'Hits twice.'],
  'Bounce': [85, 5, 'Springs up on turn 1 (most moves miss it), hits on turn 2. 30% chance to paralyze.'],
  'Brick Break': [100, 15, 'Breaks the target\'s Reflect and Light Screen before it hits.'],
  'Bubble': [100, 30, '10% chance to lower the target\'s Speed by 1.'],
  'Bubble Beam': [100, 20, '10% chance to lower the target\'s Speed by 1.'],
  'Bulk Up': [0, 20, 'Raises the user\'s Attack and Defense by 1.'],
  'Bullet Seed': [100, 30, 'Hits 2–5 times.'],
  'Calm Mind': [0, 20, 'Raises the user\'s Sp. Atk and Sp. Def by 1.'],
  'Camouflage': [0, 20, 'Changes the user\'s type to match the terrain.'],
  'Charge': [0, 20, 'Doubles the power of the user\'s next Electric move.'],
  'Charm': [100, 20, 'Lowers the target\'s Attack by 2.'],
  'Clamp': [75, 10, 'Traps the target and hurts it for 1/16 of its HP each turn for 2–5 turns.'],
  'Confuse Ray': [100, 10, 'Confuses the target.'],
  'Confusion': [100, 25, '10% chance to confuse.'],
  'Conversion': [0, 30, 'Changes the user\'s type to the type of one of its moves.'],
  'Conversion 2': [0, 30, 'Changes the user\'s type to one that resists the last move that hit it.'],
  'Cosmic Power': [0, 20, 'Raises the user\'s Defense and Sp. Def by 1.'],
  'Counter': [100, 20, 'Hits back for double the physical damage the user took this turn.', -5],
  'Crabhammer': [85, 10, 'High critical-hit ratio.'],
  'Cross Chop': [80, 5, 'High critical-hit ratio.'],
  'Crunch': [100, 15, '20% chance to lower the target\'s Sp. Def by 1.'],
  'Crush Claw': [95, 10, '50% chance to lower the target\'s Defense by 1.'],
  'Curse': [0, 10, 'Non-Ghosts: Speed −1, Attack and Defense +1. Ghosts: lose half HP to curse the target for 1/4 of its HP each turn.'],
  'Cut': [95, 30, 'No added effect.'],
  'Defense Curl': [0, 40, 'Raises the user\'s Defense by 1 and doubles Rollout and Ice Ball.'],
  'Destiny Bond': [0, 5, 'If the user faints before it moves again, the mon that KO\'d it faints too.'],
  'Detect': [0, 5, 'Protects the user from moves this turn. Likely to fail if used twice in a row.', 3],
  'Dig': [100, 10, 'Digs in on turn 1 (only Earthquake and Magnitude can hit it), hits on turn 2.'],
  'Disable': [55, 20, 'Disables the target\'s last move for 2–5 turns.'],
  'Dive': [100, 10, 'Dives on turn 1 (only Surf and Whirlpool can hit it), hits on turn 2.'],
  'Dizzy Punch': [100, 10, '20% chance to confuse.'],
  'Doom Desire': [85, 5, 'Hits two turns later.'],
  'Double Kick': [100, 30, 'Hits twice.'],
  'Double Slap': [85, 10, 'Hits 2–5 times.'],
  'Double Team': [0, 15, 'Raises the user\'s evasion by 1.'],
  'Double-Edge': [100, 15, 'The user takes 1/3 of the damage dealt as recoil.'],
  'Dragon Breath': [100, 20, '30% chance to paralyze.'],
  'Dragon Claw': [100, 15, 'No added effect.'],
  'Dragon Dance': [0, 20, 'Raises the user\'s Attack and Speed by 1.'],
  'Dragon Rage': [100, 10, 'Always does 40 HP of damage.'],
  'Dream Eater': [100, 15, 'Only works on a sleeping target. Heals the user by half the damage dealt.'],
  'Drill Peck': [100, 20, 'No added effect.'],
  'Dynamic Punch': [50, 5, 'Confuses the target if it hits.'],
  'Earthquake': [100, 10, 'Hits both foes and your partner in doubles. Double damage to a mon using Dig.'],
  'Egg Bomb': [75, 10, 'No added effect.'],
  'Ember': [100, 25, '10% chance to burn.'],
  'Encore': [100, 5, 'The target has to repeat its last move for 2–6 turns.'],
  'Endeavor': [100, 5, 'Cuts the target\'s HP down to the user\'s current HP.'],
  'Endure': [0, 10, 'The user survives any hit this turn with at least 1 HP. Likely to fail if used twice in a row.', 3],
  'Explosion': [100, 5, 'The user faints. Halves the target\'s Defense for the hit.'],
  'Extrasensory': [100, 30, '10% chance to flinch.'],
  'Extreme Speed': [100, 5, 'Goes first.', 1],
  'Facade': [100, 20, 'Double power when the user is burned, poisoned or paralyzed.'],
  'Fake Out': [100, 10, 'Only works on the user\'s first turn out. Always flinches.', 1],
  'Fake Tears': [100, 20, 'Lowers the target\'s Sp. Def by 2.'],
  'False Swipe': [100, 40, 'Always leaves the target with at least 1 HP.'],
  'Feather Dance': [100, 15, 'Lowers the target\'s Attack by 2.'],
  'Feint Attack': [0, 20, 'Never misses.'],
  'Fire Blast': [85, 5, '10% chance to burn.'],
  'Fire Punch': [100, 15, '10% chance to burn.'],
  'Fire Spin': [70, 15, 'Traps the target and hurts it for 1/16 of its HP each turn for 2–5 turns.'],
  'Flail': [100, 15, 'Stronger the lower the user\'s HP (20–200 power).'],
  'Flame Wheel': [100, 25, '10% chance to burn. Thaws the user out.'],
  'Flamethrower': [100, 15, '10% chance to burn.'],
  'Flash': [70, 20, 'Lowers the target\'s accuracy by 1.'],
  'Flatter': [100, 15, 'Confuses the target and raises its Sp. Atk by 1.'],
  'Fly': [95, 15, 'Flies up on turn 1 (only Gust, Thunder, Twister and Sky Uppercut can hit it), hits on turn 2.'],
  'Focus Energy': [0, 30, 'Raises the user\'s critical-hit ratio.'],
  'Focus Punch': [100, 20, 'Fails if the user is hit before it moves.', -3],
  'Follow Me': [0, 20, 'Doubles: draws the foes\' single-target moves to the user.', 3],
  'Foresight': [100, 40, 'Normal and Fighting moves can hit the target if it\'s a Ghost, and its evasion boosts are ignored.'],
  'Frenzy Plant': [90, 5, 'The user has to recharge next turn.'],
  'Frustration': [100, 20, 'Stronger the lower the user\'s friendship.'],
  'Fury Attack': [85, 20, 'Hits 2–5 times.'],
  'Fury Cutter': [95, 20, 'Doubles in power each time it hits in a row.'],
  'Fury Swipes': [80, 15, 'Hits 2–5 times.'],
  'Future Sight': [90, 15, 'Hits two turns later.'],
  'Giga Drain': [100, 5, 'Heals the user by half the damage dealt.'],
  'Glare': [75, 30, 'Paralyzes the target.'],
  'Grass Whistle': [55, 15, 'Puts the target to sleep.'],
  'Growl': [100, 40, 'Lowers the target\'s Attack by 1.'],
  'Growth': [0, 40, 'Raises the user\'s Sp. Atk by 1.'],
  'Grudge': [0, 5, 'If the user faints, the move that KO\'d it loses all its PP.'],
  'Guillotine': [30, 5, 'One-hit KO. Fails on a higher-level target.'],
  'Gust': [100, 35, 'Double damage to a mon using Fly or Bounce.'],
  'Hail': [0, 10, 'Hail for 5 turns: non-Ice mons take 1/16 of their HP each turn.'],
  'Harden': [0, 30, 'Raises the user\'s Defense by 1.'],
  'Haze': [0, 30, 'Resets every mon\'s stat changes.'],
  'Headbutt': [100, 15, '30% chance to flinch.'],
  'Heal Bell': [0, 5, 'Cures the status of every mon in the user\'s party.'],
  'Heat Wave': [90, 10, '10% chance to burn. Hits both foes in doubles.'],
  'Helping Hand': [0, 20, 'Doubles: the partner\'s move this turn does 50% more.', 5],
  'Hidden Power': [100, 15, 'Type and power (30–70) come from the user\'s IVs.'],
  'High Jump Kick': [90, 20, 'If it misses, the user takes half the damage it would have done.'],
  'Horn Attack': [100, 25, 'No added effect.'],
  'Howl': [0, 40, 'Raises the user\'s Attack by 1.'],
  'Hydro Cannon': [90, 5, 'The user has to recharge next turn.'],
  'Hydro Pump': [80, 5, 'No added effect.'],
  'Hyper Beam': [90, 5, 'The user has to recharge next turn.'],
  'Hyper Fang': [90, 15, '10% chance to flinch.'],
  'Hyper Voice': [100, 10, 'Hits both foes in doubles.'],
  'Hypnosis': [60, 20, 'Puts the target to sleep.'],
  'Ice Ball': [90, 20, 'Hits 5 turns in a row, doubling each time. The user is locked in.'],
  'Ice Beam': [100, 10, '10% chance to freeze.'],
  'Ice Punch': [100, 15, '10% chance to freeze.'],
  'Icy Wind': [95, 15, 'Lowers the target\'s Speed by 1. Hits both foes in doubles.'],
  'Imprison': [0, 10, 'Foes can\'t use any move the user also knows.'],
  'Ingrain': [0, 20, 'Heals 1/16 of the user\'s HP each turn, but it can\'t switch out.'],
  'Iron Defense': [0, 15, 'Raises the user\'s Defense by 2.'],
  'Iron Tail': [75, 15, '30% chance to lower the target\'s Defense by 1.'],
  'Jump Kick': [95, 25, 'If it misses, the user takes half the damage it would have done.'],
  'Karate Chop': [100, 25, 'High critical-hit ratio.'],
  'Kinesis': [80, 15, 'Lowers the target\'s accuracy by 1.'],
  'Knock Off': [100, 20, 'The target\'s held item can\'t be used for the rest of the battle.'],
  'Leaf Blade': [100, 15, 'High critical-hit ratio.'],
  'Leech Life': [100, 15, 'Heals the user by half the damage dealt.'],
  'Leech Seed': [90, 10, 'Drains 1/8 of the target\'s HP each turn to the user. Grass types are immune.'],
  'Leer': [100, 30, 'Lowers the target\'s Defense by 1.'],
  'Lick': [100, 30, '30% chance to paralyze.'],
  'Light Screen': [0, 30, 'Halves special damage to the user\'s side for 5 turns.'],
  'Lock-On': [100, 5, 'The user\'s next move is sure to hit.'],
  'Lovely Kiss': [75, 10, 'Puts the target to sleep.'],
  'Low Kick': [100, 20, 'Stronger the heavier the target (20–120 power).'],
  'Luster Purge': [100, 5, '50% chance to lower the target\'s Sp. Def by 1.'],
  'Mach Punch': [100, 30, 'Goes first.', 1],
  'Magic Coat': [0, 15, 'Bounces status moves aimed at the user back this turn.', 4],
  'Magical Leaf': [0, 20, 'Never misses.'],
  'Magnitude': [100, 30, 'Random power from 10 to 150. Hits both foes and your partner in doubles. Double damage to a mon using Dig.'],
  'Mean Look': [0, 5, 'The target can\'t switch out.'],
  'Meditate': [0, 40, 'Raises the user\'s Attack by 1.'],
  'Mega Drain': [100, 10, 'Heals the user by half the damage dealt.'],
  'Mega Kick': [75, 5, 'No added effect.'],
  'Mega Punch': [85, 20, 'No added effect.'],
  'Megahorn': [85, 10, 'No added effect.'],
  'Memento': [100, 10, 'The user faints and lowers the target\'s Attack and Sp. Atk by 2.'],
  'Metal Claw': [95, 35, '10% chance to raise the user\'s Attack by 1.'],
  'Meteor Mash': [85, 10, '20% chance to raise the user\'s Attack by 1.'],
  'Metronome': [0, 10, 'Uses a random move.'],
  'Milk Drink': [0, 10, 'Heals half the user\'s max HP.'],
  'Mimic': [100, 10, 'Copies the target\'s last move for the rest of the battle.'],
  'Mind Reader': [100, 5, 'The user\'s next move is sure to hit.'],
  'Minimize': [0, 20, 'Raises the user\'s evasion by 1.'],
  'Mirror Coat': [100, 20, 'Hits back for double the special damage the user took this turn.', -5],
  'Mirror Move': [0, 20, 'Uses the target\'s last move.'],
  'Mist': [0, 30, 'Stops the foes lowering your side\'s stats for 5 turns.'],
  'Mist Ball': [100, 5, '50% chance to lower the target\'s Sp. Atk by 1.'],
  'Moonlight': [0, 5, 'Heals half the user\'s max HP: 2/3 in sun, 1/4 in other weather.'],
  'Morning Sun': [0, 5, 'Heals half the user\'s max HP: 2/3 in sun, 1/4 in other weather.'],
  'Mud Shot': [95, 15, 'Lowers the target\'s Speed by 1.'],
  'Mud Sport': [0, 15, 'Electric moves do half damage while the user is in.'],
  'Mud-Slap': [100, 10, 'Lowers the target\'s accuracy by 1.'],
  'Muddy Water': [85, 10, '30% chance to lower the target\'s accuracy by 1. Hits both foes in doubles.'],
  'Nature Power': [0, 20, 'Uses a move that depends on the terrain (Swift indoors).'],
  'Needle Arm': [100, 15, '30% chance to flinch.'],
  'Night Shade': [100, 15, 'Does damage equal to the user\'s level.'],
  'Nightmare': [100, 15, 'A sleeping target loses 1/4 of its HP each turn.'],
  'Octazooka': [85, 10, '50% chance to lower the target\'s accuracy by 1.'],
  'Odor Sleuth': [100, 40, 'Normal and Fighting moves can hit the target if it\'s a Ghost, and its evasion boosts are ignored.'],
  'Overheat': [90, 5, 'Lowers the user\'s Sp. Atk by 2.'],
  'Pain Split': [0, 20, 'The user and target share their combined HP evenly.'],
  'Pay Day': [100, 20, 'Scatters coins to pick up after the battle.'],
  'Peck': [100, 35, 'No added effect.'],
  'Perish Song': [0, 5, 'Every mon on the field faints in 3 turns unless it switches out.'],
  'Petal Dance': [100, 20, 'The user is locked in for 2–3 turns, then gets confused.'],
  'Pin Missile': [85, 20, 'Hits 2–5 times.'],
  'Poison Fang': [100, 15, '30% chance to badly poison.'],
  'Poison Powder': [75, 35, 'Poisons the target.'],
  'Poison Sting': [100, 35, '30% chance to poison.'],
  'Poison Tail': [100, 25, 'High critical-hit ratio. 10% chance to poison.'],
  'Pound': [100, 35, 'No added effect.'],
  'Powder Snow': [100, 25, '10% chance to freeze. Hits both foes in doubles.'],
  'Present': [90, 15, 'Random power of 40, 80 or 120, or it heals the target by 1/4 of its HP.'],
  'Protect': [0, 10, 'Protects the user from moves this turn. Likely to fail if used twice in a row.', 3],
  'Psych Up': [0, 10, 'Copies the target\'s stat changes.'],
  'Psybeam': [100, 20, '10% chance to confuse.'],
  'Psychic': [100, 10, '10% chance to lower the target\'s Sp. Def by 1.'],
  'Psycho Boost': [90, 5, 'Lowers the user\'s Sp. Atk by 2.'],
  'Psywave': [80, 15, 'Random damage from 0.5x to 1.5x the user\'s level.'],
  'Pursuit': [100, 20, 'Double power on a target that is switching out, and it hits before the switch.'],
  'Quick Attack': [100, 30, 'Goes first.', 1],
  'Rage': [100, 20, 'The user\'s Attack goes up each time it is hit while it keeps using Rage.'],
  'Rain Dance': [0, 5, 'Rain for 5 turns: Water moves do 50% more, Fire moves half.'],
  'Rapid Spin': [100, 40, 'Frees the user from Leech Seed, trapping moves and Spikes.'],
  'Razor Leaf': [95, 25, 'High critical-hit ratio. Hits both foes in doubles.'],
  'Razor Wind': [100, 10, 'Charges on turn 1, hits on turn 2. High critical-hit ratio.'],
  'Recover': [0, 20, 'Heals half the user\'s max HP.'],
  'Recycle': [0, 10, 'Gets back the item the user used up.'],
  'Reflect': [0, 20, 'Halves physical damage to the user\'s side for 5 turns.'],
  'Refresh': [0, 20, 'Cures the user\'s poison, burn or paralysis.'],
  'Rest': [0, 10, 'The user sleeps for 2 turns and fully heals.'],
  'Return': [100, 20, 'Stronger the higher the user\'s friendship (up to 102 power).'],
  'Revenge': [100, 10, 'Double power if the user was hit first this turn.', -4],
  'Reversal': [100, 15, 'Stronger the lower the user\'s HP (20–200 power).'],
  'Roar': [100, 20, 'Forces the target to switch out.', -6],
  'Rock Blast': [80, 10, 'Hits 2–5 times.'],
  'Rock Slide': [90, 10, '30% chance to flinch. Hits both foes in doubles.'],
  'Rock Smash': [100, 15, '50% chance to lower the target\'s Defense by 1.'],
  'Rock Throw': [90, 15, 'No added effect.'],
  'Rock Tomb': [80, 10, 'Lowers the target\'s Speed by 1.'],
  'Role Play': [0, 10, 'Copies the target\'s ability.'],
  'Rolling Kick': [85, 15, '30% chance to flinch.'],
  'Rollout': [90, 20, 'Hits 5 turns in a row, doubling each time. The user is locked in.'],
  'Sacred Fire': [95, 5, '50% chance to burn. Thaws the user out.'],
  'Safeguard': [0, 25, 'Protects the user\'s side from status for 5 turns.'],
  'Sand Attack': [100, 15, 'Lowers the target\'s accuracy by 1.'],
  'Sand Tomb': [70, 15, 'Traps the target and hurts it for 1/16 of its HP each turn for 2–5 turns.'],
  'Sandstorm': [0, 10, 'Sandstorm for 5 turns: non-Rock, Ground and Steel mons take 1/16 of their HP each turn.'],
  'Scary Face': [90, 10, 'Lowers the target\'s Speed by 2.'],
  'Scratch': [100, 35, 'No added effect.'],
  'Screech': [85, 40, 'Lowers the target\'s Defense by 2.'],
  'Secret Power': [100, 20, '30% chance of an effect that depends on the terrain (paralysis indoors).'],
  'Seismic Toss': [100, 20, 'Does damage equal to the user\'s level.'],
  'Self-Destruct': [100, 5, 'The user faints. Halves the target\'s Defense for the hit.'],
  'Shadow Ball': [100, 15, '20% chance to lower the target\'s Sp. Def by 1.'],
  'Shadow Punch': [0, 20, 'Never misses.'],
  'Sheer Cold': [30, 5, 'One-hit KO. Fails on a higher-level target.'],
  'Shock Wave': [0, 20, 'Never misses.'],
  'Signal Beam': [100, 15, '10% chance to confuse.'],
  'Silver Wind': [100, 5, '10% chance to raise all the user\'s stats by 1.'],
  'Sing': [55, 15, 'Puts the target to sleep.'],
  'Sketch': [0, 1, 'Permanently copies the target\'s last move.'],
  'Skill Swap': [0, 10, 'The user and target swap abilities.'],
  'Sky Attack': [90, 5, 'Charges on turn 1, hits on turn 2. High critical-hit ratio, 30% chance to flinch.'],
  'Sky Uppercut': [90, 15, 'Can hit a mon using Fly or Bounce.'],
  'Slack Off': [0, 10, 'Heals half the user\'s max HP.'],
  'Slam': [75, 20, 'No added effect.'],
  'Slash': [100, 20, 'High critical-hit ratio.'],
  'Sleep Powder': [75, 15, 'Puts the target to sleep.'],
  'Sleep Talk': [0, 10, 'While asleep, uses one of the user\'s other moves at random.'],
  'Sludge': [100, 20, '30% chance to poison.'],
  'Sludge Bomb': [100, 10, '30% chance to poison.'],
  'Smelling Salts': [100, 10, 'Double power on a paralyzed target, then cures it.'],
  'Smog': [70, 20, '40% chance to poison.'],
  'Smokescreen': [100, 20, 'Lowers the target\'s accuracy by 1.'],
  'Snatch': [0, 10, 'Steals the target\'s healing or stat-raising move this turn.', 4],
  'Snore': [100, 15, 'Only works while the user is asleep. 30% chance to flinch.'],
  'Soft-Boiled': [0, 10, 'Heals half the user\'s max HP.'],
  'Solar Beam': [100, 10, 'Charges on turn 1, hits on turn 2. No charge turn in sun.'],
  'Sonic Boom': [90, 20, 'Always does 20 HP of damage.'],
  'Spider Web': [0, 10, 'The target can\'t switch out.'],
  'Spikes': [0, 20, 'Hurts foes as they switch in (up to 3 layers).'],
  'Spit Up': [100, 10, '100 power for each Stockpile used.'],
  'Spite': [100, 10, 'Cuts 2–5 PP from the target\'s last move.'],
  'Spore': [100, 15, 'Puts the target to sleep.'],
  'Steel Wing': [90, 25, '10% chance to raise the user\'s Defense by 1.'],
  'Stockpile': [0, 10, 'Stores power for Spit Up and Swallow (up to 3).'],
  'Stomp': [100, 20, '30% chance to flinch.'],
  'Strength': [100, 15, 'No added effect.'],
  'String Shot': [95, 40, 'Lowers the target\'s Speed by 1.'],
  'Struggle': [0, 1, 'Used when every move is out of PP. The user takes 1/4 of the damage dealt as recoil.'],
  'Stun Spore': [75, 30, 'Paralyzes the target.'],
  'Substitute': [0, 10, 'Uses 1/4 of the user\'s max HP to make a decoy that takes hits.'],
  'Sunny Day': [0, 5, 'Sun for 5 turns: Fire moves do 50% more, Water moves half.'],
  'Super Fang': [90, 10, 'Halves the target\'s current HP.'],
  'Superpower': [100, 5, 'Lowers the user\'s Attack and Defense by 1.'],
  'Supersonic': [55, 20, 'Confuses the target.'],
  'Surf': [100, 15, 'Hits both foes in doubles. Double damage to a mon using Dive.'],
  'Swagger': [90, 15, 'Confuses the target and raises its Attack by 2.'],
  'Swallow': [0, 10, 'Heals more the more Stockpiles are used.'],
  'Sweet Kiss': [75, 10, 'Confuses the target.'],
  'Sweet Scent': [100, 20, 'Lowers the target\'s evasion by 1.'],
  'Swift': [0, 20, 'Never misses. Hits both foes in doubles.'],
  'Swords Dance': [0, 30, 'Raises the user\'s Attack by 2.'],
  'Synthesis': [0, 5, 'Heals half the user\'s max HP: 2/3 in sun, 1/4 in other weather.'],
  'Tackle': [95, 35, 'No added effect.'],
  'Tail Glow': [0, 20, 'Raises the user\'s Sp. Atk by 2.'],
  'Tail Whip': [100, 30, 'Lowers the target\'s Defense by 1.'],
  'Take Down': [85, 20, 'The user takes 1/4 of the damage dealt as recoil.'],
  'Taunt': [100, 20, 'The target can only use damaging moves for 2 turns.'],
  'Teeter Dance': [100, 20, 'Confuses every other mon on the field.'],
  'Teleport': [0, 20, 'Flees a wild battle.'],
  'Thief': [100, 10, 'Steals the target\'s held item if the user has none.'],
  'Thrash': [100, 20, 'The user is locked in for 2–3 turns, then gets confused.'],
  'Thunder': [70, 10, '30% chance to paralyze. Never misses in rain, 50% accuracy in sun. Can hit a mon using Fly or Bounce.'],
  'Thunder Punch': [100, 15, '10% chance to paralyze.'],
  'Thunder Shock': [100, 30, '10% chance to paralyze.'],
  'Thunder Wave': [100, 20, 'Paralyzes the target. Ground types are immune.'],
  'Thunderbolt': [100, 15, '10% chance to paralyze.'],
  'Tickle': [100, 20, 'Lowers the target\'s Attack and Defense by 1.'],
  'Torment': [100, 15, 'The target can\'t use the same move twice in a row.'],
  'Toxic': [85, 10, 'Badly poisons the target: the damage grows every turn.'],
  'Transform': [0, 10, 'The user turns into a copy of the target.'],
  'Tri Attack': [100, 10, '20% chance to burn, freeze or paralyze.'],
  'Twineedle': [100, 20, 'Hits twice. Each hit has a 20% chance to poison.'],
  'Twister': [100, 20, '20% chance to flinch. Double damage to a mon using Fly or Bounce.'],
  'Uproar': [100, 10, 'Goes on for 2–5 turns. Nobody can fall asleep while it lasts.'],
  'Vine Whip': [100, 10, 'No added effect.'],
  'Vital Throw': [0, 10, 'Never misses.', -1],
  'Volt Tackle': [100, 15, 'The user takes 1/3 of the damage dealt as recoil.'],
  'Water Gun': [100, 25, 'No added effect.'],
  'Water Pulse': [100, 20, '20% chance to confuse.'],
  'Water Sport': [0, 15, 'Fire moves do half damage while the user is in.'],
  'Water Spout': [100, 5, 'Weaker the lower the user\'s HP (up to 150 power).'],
  'Waterfall': [100, 15, 'No added effect.'],
  'Weather Ball': [100, 10, 'In weather it doubles to 100 power and takes the weather\'s type.'],
  'Whirlpool': [70, 15, 'Traps the target and hurts it for 1/16 of its HP each turn for 2–5 turns. Double damage to a mon using Dive.'],
  'Whirlwind': [100, 20, 'Forces the target to switch out.', -6],
  'Will-O-Wisp': [75, 15, 'Burns the target.'],
  'Wing Attack': [100, 35, 'No added effect.'],
  'Wish': [0, 10, 'At the end of next turn, the mon in that slot heals half the user\'s max HP.'],
  'Withdraw': [0, 40, 'Raises the user\'s Defense by 1.'],
  'Wrap': [85, 20, 'Traps the target and hurts it for 1/16 of its HP each turn for 2–5 turns.'],
  'Yawn': [0, 10, 'The target falls asleep at the end of next turn.'],
  'Zap Cannon': [50, 5, 'Paralyzes the target if it hits.']
};
const PHYS_T = ['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel'];
// one move's card: vanilla numbers, then EK's changes on top (EK wins)
function moveInfo(name) {
  let n = String(name).replace(/[*?]$/, '');
  if (/^HP /.test(n)) n = n.replace(/^HP /, 'Hidden Power ');
  const raw = n;
  if (/^Hidden Power /.test(n)) n = 'Hidden Power';
  if (/^Weather Ball /.test(n)) n = 'Weather Ball';
  const fixed = L.fixMove ? L.fixMove(n) : n;
  const dm = D.moves[raw] || D.moves[n] || D.moves[fixed] || {};
  const v = MOVE_D[n] || MOVE_D[fixed] || null;
  const ekl = (dm.ek || []).map(String);
  const o = {name: raw, type: dm.t || '???', bp: dm.bp || 0, acc: v ? v[0] : null, pp: v ? v[1] : null, eff: v ? v[2] : '', prio: v && v[3] ? v[3] : 0, ek: [], ch: {}, isNew: false};
  const num = x => +((String(x).match(/-?\d+/) || [])[0]);
  for (const line of ekl) {
    const m = line.match(/^(Type|Base Power|Accuracy|PP|Effect|Priority)\s+(.*)$/); if (!m) continue;
    const [, k, rest] = m, parts = rest.split(/\s*->\s*/), now = parts.length > 1 ? parts[1] : parts[0], was = parts.length > 1 ? parts[0] : null;
    if (parts.length === 1) o.isNew = true;
    if (k === 'Type') { o.type = now.trim(); o.ch.type = 1; }
    else if (k === 'Base Power') { o.bp = num(now) || o.bp; o.ch.bp = 1; }
    else if (k === 'Accuracy') { o.acc = num(now); o.ch.acc = 1; }
    else if (k === 'PP') { o.pp = num(now); o.ch.pp = 1; }
    else if (k === 'Priority') { o.prio = num(now); o.ch.prio = 1; }
    else if (k === 'Effect') {
      const nw = now.trim();
      if (/^(None|No effect)$/i.test(nw)) { o.eff = 'No added effect.'; o.ch.eff = 1; if (was) o.ek.push(`EK removed: ${was.trim().replace(/\.?$/, '.')}`); continue; }
      if (was && /^(None|No effect)$/i.test(was.trim())) o.ek.push('EK added this effect.');
      else if (was) o.ek.push(`Effect was: ${was.trim().replace(/\.?$/, '.')}`);
      o.eff = nw.charAt(0).toUpperCase() + nw.slice(1).replace(/\.?$/, '.'); o.ch.eff = 1;
      continue;
    }
    if (was) o.ek.push(`${k} ${was.trim()} → ${now.trim()}`);
  }
  if (o.isNew) o.ek.unshift('New move in EK.');
  // trainers' typed Hidden Powers (Hidden Power Grass...) are their own moves in EK: that type, power 70, not from IVs
  const hpT = /^Hidden Power (\w+)$/.exec(raw);
  if (hpT) { o.type = hpT[1]; o.bp = 70; o.eff = `Always ${hpT[1]} type, power 70.`; o.ch.type = 1; o.ch.bp = 1; o.ek = ['A trainer move in EK: the type and power are fixed, not from IVs.']; }
  o.cat = !o.bp && !['Seismic Toss', 'Night Shade', 'Dragon Rage', 'Sonic Boom', 'Psywave', 'Super Fang', 'Endeavor', 'Counter', 'Mirror Coat', 'Bide', 'Magnitude', 'Present', 'Flail', 'Reversal', 'Low Kick', 'Return', 'Frustration', 'Hidden Power', 'Spit Up', 'Beat Up'].includes(n) ? 'Status' : PHYS_T.includes(o.type) ? 'Physical' : 'Special';
  return o;
}
function moveInfoHtml(name) {
  const o = moveInfo(name);
  const cell = (k, lbl, val) => `<div class="mic${o.ch[k] ? ' ekc' : ''}"><i>${lbl}</i><b>${val}</b></div>`;
  const acc = o.acc == null ? '?' : o.acc === 0 ? '—' : `${o.acc}%`;
  const bp = o.cat === 'Status' ? '—' : o.bp ? o.bp : 'varies';
  return `<div class="mvi"><div class="mih">${tyb(o.type)}<span class="mut">${o.cat}</span>${o.ch.type ? '<span class="ekp">EK type</span>' : ''}</div>
    <div class="mig">${cell('bp', 'Power', bp)}${cell('acc', 'Accuracy', acc)}${cell('pp', 'PP', o.pp == null ? '?' : o.pp)}${cell('prio', 'Priority', o.prio > 0 ? '+' + o.prio : o.prio)}</div>
    <p class="mie${o.ch.eff ? ' ekc' : ''}">${esc(o.eff || 'No description yet.')}</p>
    ${o.ek.length ? `<div class="miek">${o.ek.map(x => `<p class="ek"><span>EK</span>${esc(x)}</p>`).join('')}</div>` : '<p class="mut sm">Unchanged from vanilla Emerald.</p>'}
  </div>`;
}
function showMoveInfo(name) { mem.monPeek = false; openPeek(String(name).replace(/[*?]$/, ''), moveInfoHtml(name)); }
// ================= battle tab: a checklist of encounters and trainers in game order
const SKULL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a7 7 0 0 0-7 7v3l2 2v3h3v-2h4v2h3v-3l2-2v-3a7 7 0 0 0-7-7z"/><circle cx="9" cy="11" r="1.5" fill="currentColor"/><circle cx="15" cy="11" r="1.5" fill="currentColor"/></svg>';
function koShort(t) { return String(t || '').replace('guaranteed ', '').replace(' chance to ', ' ').replace('possible ', '').replace(' after Sitrus Berry recovery', ' (Sitrus)').replace(' after Leftovers recovery', ' (Lefties)'); }
function step(dir) {
  const n = nextVisible(st.ti, dir); if (n == null) return;
  st.ti = n; mem.showTrainer = false; mem.encOpen = null; touchState(); renderBattle(); window.scrollTo({top: 0});
}
function beatToggle() {
  const t = D.trainers[st.ti]; const was = beaten(t.n);
  st.run.beat[t.n] = was ? -Date.now() : Date.now();
  if (t.tp != null) st.run.beat[D.trainers[t.tp].n] = st.run.beat[t.n];   // a tag pair is one fight
  touchRun();
  if (was) { renderBattle(); return; }
  const k0 = splitIdx(st.ti), isLeader = D.splits[k0] && D.splits[k0].leader === st.ti, big = isLeader || isBoss(t);
  let n = nextVisible(st.ti, 1);
  if (n != null && n === t.tp) n = nextVisible(n, 1);
  const go = () => {
    if (n != null) { st.ti = n; mem.showTrainer = false; touchState(); }
    else toast(`Beat ${t.n} · that was the last trainer!`);
    mem.enter = big ? null : 'next';
    renderBattle(); window.scrollTo({top: 0});
    if (isLeader) splitShow(k0, n != null ? splitIdx(n) : null);
    else if (isBoss(t)) bossShow(t);
  };
  const th = $('#v-battle .th');
  if (th && !matchMedia('(prefers-reduced-motion: reduce)').matches) { th.classList.add('stamp'); setTimeout(go, big ? 380 : 330); }
  else go();
}
const SPLIT_GLYPH = ['🪨', '🥊', '⚡', '🔥', '⚖️', '🪶', '🔮', '💧', '👑'];
function applyTheme() {
  const k = D && D.trainers[st.ti] ? splitIdx(st.ti) : 0, r = document.documentElement;
  if (r.dataset.split === String(k)) return;
  r.dataset.split = k;
  const mt = document.querySelector('meta[name="theme-color"]');
  if (mt) requestAnimationFrame(() => mt.setAttribute('content', getComputedStyle(r).getPropertyValue('--em2').trim() || '#08372a'));
}
function openSwap(k) {
  const x = alive().find(y => y.k === k); if (!x) return;
  const box = alive().filter(y => !y.party);
  if (!box.length) { toast('Nothing in your box to swap in'); return; }
  openMonPick(`Swap ${label(x.m)} for…`, box.map(y => ({id: y.k, sp: y.m.species, name: label(y.m), sub: `Lv${lvOf(y)}`})), k2 => {
    const keys = alive().filter(y => y.party).map(y => y.k).map(q => q === k ? k2 : q);
    st.partyOver = keys; if (st.active === k) st.active = k2; touchState(); rerender();
    const y = alive().find(z => z.k === k2); toast(`${label(x.m)} ⇄ ${y ? label(y.m) : ''}. Loading a new save resets your party.`, 2600);
  });
  mem.pickAt = Date.now();
}
function lastBeaten() {
  let best = null; for (const i of order()) if (visible(i) && beaten(D.trainers[i].n) && (best == null || TPOS[i] > TPOS[best])) best = i;
  return best;
}
function jumpLastBeaten() {
  const i = lastBeaten(); if (i == null) { toast('You haven\'t beaten anyone yet'); return; }
  st.ti = i; mem.showTrainer = true; mem.enter = 'next'; touchState(); renderBattle(); window.scrollTo({top: 0});
  toast(`Last beaten: ${D.trainers[i].n.replace(/ @ .*$/, '')}. Tap › for your next fight.`, 2600);
}
const isBoss = t => /^(Leaders? |Magma (Admin|Leader) |Aqua (Admin|Leader) |Elite Four |Champion |Pokémon Trainer )/.test(t.n);
function bossShow(t) {
  let el = $('#splitfx'); if (!el) { el = document.createElement('div'); el.id = 'splitfx'; document.body.appendChild(el); }
  el.className = 'splitfx boss'; el.dataset.k = splitIdx(st.ti);
  el.innerHTML = `<div class="sfx-in"><div class="sfx-g">🏆</div><div class="sfx-b">Boss beaten</div><div class="sfx-n">${esc(t.n.replace(/^(Magma|Aqua) /, '').replace(/ \[Tag\]| @ .*$| #\d/g, ''))}</div>
    <div class="sfx-team">${t.m.map(m => spr(m.s, 44)).join('')}</div>${uploadBit()}<div class="sfx-t">tap anywhere to continue</div></div>`;
  fxOpen(el);
}
const uploadBit = () => `<button class="sfx-up" data-sfxload>Upload latest .sav</button><div class="sfx-s sm">Lost a mon? Load your new save so the next fights use your real team.</div>`;
function fxOpen(el) {
  void el.offsetWidth; el.classList.add('on');
  el.onclick = e => {
    if (e.target.closest('[data-sfxload]')) { $('#savInput').click(); }
    el.classList.add('out'); setTimeout(() => { el.className = 'splitfx'; el.innerHTML = ''; }, 260); el.onclick = null;
  };
}
function splitShow(from, to) {
  const done = D.splits[from], nx = to != null && to !== from ? D.splits[to] : null;
  const cap = nx ? capFor(D.splits[to].leader) : null;
  let el = $('#splitfx'); if (!el) { el = document.createElement('div'); el.id = 'splitfx'; document.body.appendChild(el); }
  el.className = 'splitfx'; el.dataset.k = to != null ? to : from;
  el.innerHTML = `<div class="sfx-in"><div class="sfx-old">${SPLIT_GLYPH[from] || ''}</div><div class="sfx-b">${esc(done.n)} beaten</div>
    ${nx ? `<div class="sfx-g">${SPLIT_GLYPH[to] || ''}</div><div class="sfx-n">${esc(nx.n)} split</div><div class="sfx-s">${splitTrainers(to).length} trainers${cap && cap.cap ? ` · level cap ${cap.cap}` : ''}</div>` : `<div class="sfx-n">Run complete</div>`}
    <div class="sfx-team">${D.trainers[done.leader].m.map(m => spr(m.s, 40)).join('')}</div>${uploadBit()}<div class="sfx-t">tap anywhere to continue</div></div>`;
  fxOpen(el);
}
function splitBar() {
  const k = splitIdx(st.ti), tr = splitTrainers(k), done = tr.filter(i => beaten(D.trainers[i].n)).length;
  const cap = capFor(st.ti);
  return `<div class="splitrow"><button class="split" data-act="pick" aria-label="All trainers by split"><span class="sl"><b>${esc(D.splits[k].n)} split</b> · ${tr.length - done} of ${tr.length} left${cap && cap.cap ? ` · cap ${cap.cap}` : ''}</span><span class="sbar"><i style="width:${tr.length ? Math.round(100 * done / tr.length) : 0}%"></i></span></button></div>`;
}
const LASTB = `<button class="lastb" data-act="lastbeat" aria-label="Jump to the last trainer you beat"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button>`;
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
  const act = `<div class="eact"><button class="btn" data-act="enc-delay" data-m="${esc(m)}">${r && r.s === 'delayed' ? 'Still delaying' : 'Delay'}</button><button class="btn" data-act="enc-missed" data-m="${esc(m)}">Missed</button></div>`;
  return `<section class="enc-card" id="enc-${esc(m)}">
    <div class="ech"><span class="tag${e.again ? ' again' : ''}">${e.again ? 'Delayed encounter' : 'New encounter'}</span><b>${esc(MET_NAME[m])}</b></div>
    ${e.again ? `<p class="mut sm">You delayed this one and you're back here now.</p>` : ''}
    ${rows}
    ${notes.length || gs.length ? `<ul class="gl enote">${gs.map(gl).join('')}${notes.map(gl).join('')}</ul>` : ''}
    ${G ? '' : `<p class="mut sm">Unlock the guides (Guides tab) for tips here.</p>`}
    <p class="mut sm">Tap the Pokémon you caught to log it. Gold = recommended, grey = dupe.</p>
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
  return `<div class="lvrow"><span class="nm">${esc(label(me.m))}</span><div class="stp" data-lvq="${esc(me.k)}"><button data-d="-1" aria-label="Level down">−</button><b>Lv ${lv}</b><button data-d="1" aria-label="Level up">+</button></div>${lv !== me.m.level ? `<span class="mut sm">save ${me.m.level}</span>` : ''}</div>`;
}
// Battle = quick view of trainers (like the mastersheet); tap a mon for the calc, where plans are built. (The Plans page went in Dec 2026.)
function renderBattle() { renderQuick(); }
function trainerHead(t, withBeat) {
  const f = fieldOf(t), isB = beaten(t.n), cap = leaderCap(t);
  const extra = [f.weather ? (f.weather === 'Sand' ? 'Sandstorm' : f.weather) : '', t.tp != null ? 'Tag battle' : t.d ? 'Doubles' : '', !withBeat && cap ? `cap ${cap}` : ''].filter(Boolean);
  return `<div class="th${withBeat ? '' : ' thp'}${isB && withBeat ? ' done' : ''}${mem.enter === 'next' ? ' enter' : ''}">
    <div class="thnav"><button class="navb" data-act="prev" aria-label="Previous trainer">‹</button>
      <button class="tname" data-act="pick"><span class="n">${esc(t.n.replace(/ @ .*$/, ''))}</span><span class="a">${esc(t.a)}${extra.length ? ' · ' + extra.join(' · ') : ''} ▾</span></button>
      <button class="navb" data-act="next" aria-label="Next trainer">›</button></div>
    ${t.no ? `<div class="tnote">${t.no.map(esc).join('<br>')}</div>` : ''}
    ${withBeat ? `<div class="beatrow"><button class="beat${isB ? ' on' : ''}" data-act="beat">${isB ? '✓ Beaten · tap to undo' : 'Beat · next trainer ›'}</button>${LASTB}</div>` : ''}</div>`;
}
// after a KO, their remaining mons in the order the switch-in AI sends them against your selected mon
function foeOrder(t, me) {
  const f = fieldOf(t), koList = st.fainted[t.n] || [];
  let ord = t.m.map((_, j) => j); const rank = {};
  if (me && koList.length && !t.d) {
    const d2 = new Set(koList); let cur = koList[koList.length - 1]; const seq = [];
    for (let n = 0; n < t.m.length; n++) {
      const nx = L.nextMon(t.m, d2, cur, {species: calcName(me.m.species), ability: me.m.ability}, f.weather);
      if (!nx || d2.has(nx.idx)) break;
      seq.push(nx.idx); d2.add(nx.idx); cur = nx.idx;
    }
    for (let j = 0; j < t.m.length; j++) if (!d2.has(j) && !seq.includes(j)) seq.push(j);
    seq.forEach((j, n) => rank[j] = n);
    ord = seq.concat(koList.filter(j => !seq.includes(j)));
  }
  return {ord, rank, koList};
}
const posTag = (rk, j, t, koList, long) => rk != null ? `<span class="lead${rk === 0 ? ' nx1' : ' nxn'}">${rk === 0 ? (long ? 'COMES OUT NEXT' : 'NEXT') : ['', '2ND', '3RD', '4TH', '5TH', '6TH'][rk] || ''}</span>` : !koList.length && (j === 0 || (t.d && t.tp == null && j === 1)) ? '<span class="lead">LEAD</span>' : '';
function renderQuick() {
  const t = D.trainers[st.ti];
  const pend = pendingEnc(st.ti);
  let h = routeTip(t) + delayedChip();
  h += pend.list.map(encCard).join('');
  if (pend.earlier.length) h += `<button class="encmore" data-act="earlier">${pend.earlier.length} earlier encounter${pend.earlier.length > 1 ? 's' : ''} not logged ›</button>`;
  if (pend.list.length && !mem.showTrainer) {
    h += `<button class="nextup" data-act="showtr"><span class="mut">Then</span>${spr(t.m[0].s, 32)}<b>${esc(t.n)}</b><span class="mut grow">${esc(t.a)}</span><span>▾</span></button>`;
    $('#v-battle').innerHTML = h; applyTheme();
    return;
  }
  const totalXp = t.m.reduce((a, m) => a + m.x, 0);
  const dead = new Set(st.fainted[t.n] || []);
  const b = bat(t);
  const pn = t.tp != null ? D.trainers[t.tp].n : null, pb = pn ? bat(D.trainers[t.tp]) : {me: {}, foe: {}, f: {}};
  const touched = dead.size || Object.keys(b.me).length || Object.keys(b.foe).length || Object.keys(b.f).length || b.dbl || pb.dbl || Object.keys(pb.foe).length || (pn && (st.fainted[pn] || []).length);
  h += trainerHead(t, true);
  const pn0 = st.plans[t.n], pSteps = pn0 ? (pn0.steps || []).filter(s => s.kind || s.txt || s.me || s.foe != null).length : 0;
  if (pn0) h += `<button class="planlink" data-goplans>Battle plan · ${pSteps} step${pSteps === 1 ? '' : 's'} <span>›</span></button>`;
  const {ord, rank, koList} = foeOrder(t, activeMon());
  if (t.d) h += `<button class="dxopen" data-act="dbl"><b>Doubles calc</b><span>Both of theirs against both of yours, with the doubles AI</span><i>›</i></button>`;
  h += `<div class="foes q">${quickCards(t, ord, rank, koList, dead)}</div>`;
  // tag battle: the partner fights alongside, so their team is shown too
  if (t.tp != null) {
    const p = D.trainers[t.tp], pd = new Set(st.fainted[p.n] || []);
    h += `<div class="tagh"><span class="mut">Tag battle: fights alongside</span><b>${esc(p.n.replace(/ \[Tag\]$/, '').replace(/ @ .*$/, ''))}</b><span class="mut">${t.ts === 0 ? 'on their right' : 'on their left'}</span></div>`;
    h += `<div class="foes q">${quickCards(p, p.m.map((_, j) => j), {}, [], pd, t.tp)}</div>`;
  }
  h += `<p class="mut sm" style="margin:8px 4px 0">${t.d ? 'Tap a mon for the doubles calc' : 'Tap a mon to calc it'} · hold a move for what it does.</p>`;
  h += `<div class="tot"><span>Total EXP <b>+${(totalXp + (t.tp != null ? D.trainers[t.tp].m.reduce((a, m) => a + m.x, 0) : 0)).toLocaleString()}</b></span>${touched ? '<button class="resetk" data-act="resetko">Reset fight</button>' : ''}</div>`;
  $('#v-battle').innerHTML = h; mem.enter = null; applyTheme();
}
function quickCards(t, ord, rank, koList, dead, kot) {
  let h = '';
  for (const j of ord) {
    const m = t.m[j];
    h += `<article class="foe q${dead.has(j) ? ' dead' : ''}${rank[j] === 0 ? ' upnext' : ''}" data-j="${j}"${kot != null ? ` data-kot="${kot}"` : ''}>${posTag(rank[j], j, t, koList)}
      <div class="qt">${spr(m.s, 36)}<div class="qn"><b>${esc(m.s)}</b><span class="lv">Lv${m.l}<i>+${m.x}</i></span></div>
        <button class="kobtn" data-act="ko" aria-label="${dead.has(j) ? 'Undo faint' : 'Mark fainted'}">${dead.has(j) ? '✕' : SKULL}</button></div>
      <div class="qm">${m.i ? `<span class="gi">◆ ${esc(m.i)}</span>` : ''}<span>${esc(m.a)} · ${esc(m.n)}</span></div>
      <div class="qmv">${m.m.map(x => { const inf = mvInfo(x), nm = String(x).replace(/[*?]$/, ''); const sh = shortMv(nm); return `<span class="qmc${sh.length > 11 ? ' xs' : sh.length > 9 ? ' s' : ''}" data-mvi="${esc(nm)}" style="background:${TYPE_C[inf ? inf.t : ''] || '#888'}">${esc(sh)}</span>`; }).join('')}</div>
      ${m.dz ? `<div class="qdz">${m.dz.map(esc).join(' · ')}</div>` : ''}</article>`;
  }
  return h;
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
function encAction(act, m, sp) {
  if (act === 'enc-pick') { setEnc(m, 'caught', sp); toast(`Logged ${MET_NAME[m]}: ${sp}. Change it on the Run tab.`); }
  else if (act === 'enc-delay') { setEnc(m, 'delayed'); toast(`Delayed ${MET_NAME[m]}. It comes back when you return there.`); }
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
let sheetT;
function openSheet(title, body, onMount) {
  clearTimeout(sheetT); $('#sheet').classList.remove('out');
  $('#sheetPn').innerHTML = `<div class="grab"><h2>${title}</h2><button class="xbtn" data-close aria-label="Close">×</button></div><div id="sheetBody">${body}</div>`;
  $('#sheet').classList.add('on'); document.body.style.overflow = 'hidden';
  $('#sheetPn').scrollTop = 0;
  if (onMount) onMount($('#sheetBody'));
}
function closeSheet() {
  const sh = $('#sheet');
  if (sh.classList.contains('on')) { sh.classList.add('out'); clearTimeout(sheetT); sheetT = setTimeout(() => sh.classList.remove('out'), 190); }
  sh.classList.remove('on'); document.body.style.overflow = ''; closeMonPick();
  if (mem.calc) { mem.calc = null; if (st.calcOpen) { st.calcOpen = null; touchState(); } if (st.tab === 'battle') renderBattle(); }
  if (mem.dbl) { mem.dbl = null; if (st.tab === 'battle') renderBattle(); }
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

// ---- where to go next: 1–2 lines per stretch of the game, above the trainer name on the Battle tab.
// Encounter routing follows Aubs' EK guide (it wins any disagreement); the rest is the Emerald storyline.
// Keyed by the first trainer (D.trainers index) of each stretch.
const ROUTE_TIPS = {
  0: 'Littleroot: fish now or delay it for a better rod. Route 102: fish (Carvanha/Barboach). Route 103 is the only place worth a reset; never reset Oldale.',
  4: 'Petalburg: fish or grass, but fish at least one of Littleroot or Petalburg. Route 104: fish for Gyarados.',
  7: 'Petalburg Woods: take the grass. Beat the Grunt to save the Devon researcher, who gives you a Great Ball.',
  10: 'Rustboro: Quick Claw from the Trainers\' School. Rustboro encounter: take it, or delay for Armaldo only if you\'re sure you can reach Flannery.',
  14: 'Route 115: take it. Skip Rusturf unless you need it for Roxanne. Roxanne cap 16.',
  18: 'After Roxanne: HM01 Cut in Rustboro. Save a Great Ball for Route 116 (Ralts/Grimer). Watch Youngster Joey\'s Choice Band Slakoth.',
  28: 'Take the Rusturf encounter. Be Lv18 for the Grunt and bring a Ground-type for his Voltorb. Then Mr. Briney sails you to Dewford.',
  29: 'Dewford: Old Rod and Silk Scarf in town. Take Dewford grass, Old Rod 106 (Dewgong), 107 Clamperl or delay for Cloyster. Brawly cap 20.',
  36: 'Delay the Granite Cave encounter until you have Mauville Great Balls and Verdanturf Nest Balls. Mr. Briney sails on to Slateport.',
  38: 'Route 109: the guide favours waiting for the Good Rod (Route 118 fisherman) over Old Rod Squirtle, for a shot at Tentacruel. Soft Sand from the girl on the beach.',
  48: 'Deliver the Devon Goods at the Museum. Slateport fishing: Old Rod if you have no Lanturn yet, Good Rod if you do. Don\'t take it first (Corsola).',
  50: 'Route 110: Good Rod if no Lanturn yet, Old Rod if you have one. Take it first, or last if you already have Tentacruel.',
  64: 'Mauville: catch an Electric-move mon or a Trace Porygon so you can spot Volt Absorb when fishing. Great Balls in the Mart, Rock Smash from the house.',
  65: 'Route 117: Good Rod if you have no Barboach (the guide assumes you get one). Verdanturf: take it, Nest Balls in its Mart. Granite Cave: Steven\'s Room.',
  74: 'Route 118: last if you have no Tentacruel, first if you have Tentacruel and Carvanha. Grab Littleroot/107 if delayed. Wattson cap 29.',
  80: 'Flannery split targets, in order: Tentacruel, Geodude (Rock Smash), Whiscash, Qwilfish, then Sharpedo, Poliwrath. The 111 desert opens next split.',
  86: 'Team Magma blocks the cable car, so go through Fiery Path to Route 112 North.',
  90: 'Route 112 North leads back to Route 111, then Route 113 to Fallarbor.',
  92: 'On to Route 113 and Fallarbor. Red #2 waits at the end of 113.',
  94: 'Red #2 at the end of Route 113. Fallarbor: Magnet Pull for a chance at Aron if you have a Magnet Pull Magnemite. Move Relearner here too.',
  104: 'Route 114: Rock Smash Geodude or fish, by the same priority list. Then Meteor Falls, and the 112 cable car up Mt. Chimney.',
  116: 'Mt. Chimney: the Magma gauntlet, then Tabitha and Maxie at the summit. Then down Jagged Pass to Lavaridge.',
  120: 'Down Jagged Pass to Lavaridge. Charcoal from the Herb Shop.',
  125: 'Flannery cap 42. Your rival gives you the Go-Goggles after, which open the 111 desert.',
  134: 'Bagon this split: bring Nest/Timer Balls, a paralyser and a safe chipper. 111 desert: repel manip at Lv40, lead a Flying-type or fodder (Arena Trap). Norman cap 48.',
  142: 'After Norman: Wally\'s dad gives you HM03 Surf. Route 118 east is open now (Sitrus Berries).',
  145: 'Route 119 leads north to the Weather Institute (Team Aqua inside).',
  153: 'Clear the Weather Institute for Castform (holds Mystic Water). Your rival waits further up Route 119 with HM02 Fly.',
  159: 'Rival on Route 119 gives HM02 Fly. Fortree Gym is blocked until Steven gives you the Devon Scope on Route 120.',
  167: 'Use the Devon Scope on Route 120\'s invisible Kecleon to open Fortree Gym.',
  170: 'Winona cap 55. The guide ends at Norman, so plan this one in the Lab.',
  177: 'After Winona: Route 120 south to Route 121 and Lilycove.',
  187: 'Route 121 to Lilycove. Mt. Pyre is a short Surf south on Route 122.',
  197: 'Lilycove Department Store has TMs and X items. Then Surf to Mt. Pyre.',
  203: 'Mt. Pyre: Team Aqua takes the orb at the summit and you get the Magma Emblem. Then Jagged Pass for the Magma Hideout.',
  217: 'Magma Hideout (Jagged Pass). Then the Aqua Hideout in Lilycove (Surf).',
  235: 'Aqua Hideout in Lilycove. Then Surf east along Route 124 to Mossdeep.',
  244: 'Mossdeep: King\'s Rock in town. Shoal Cave to the north has the Shell Bell, Focus Band and Never-Melt Ice.',
  246: 'Tate & Liza: double battle, cap 70. Steven gives you HM08 Dive after.',
  259: 'Team Magma at the Space Center, alongside Steven. Then Dive on Route 128 into Seafloor Cavern.',
  268: 'Seafloor Cavern: Archie at the end. Then to Sootopolis.',
  275: 'Surf on to Sootopolis.',
  280: 'Sootopolis: Juan. Wallace gives HM07 Waterfall after the Cave of Origin.',
  291: 'Waterfall opens Meteor Falls\' back rooms.',
  292: 'Sea routes and Route 123 before Victory Road.',
  293: 'Route 123, then Surf east towards Ever Grande.',
  308: 'Route 128, then Victory Road.',
  311: 'Victory Road: Wally waits near the end. You\'ll need Strength, Rock Smash and Waterfall.',
  328: 'The Elite Four: no healing between battles except your bag. Stock up first.',
};
function routeTip(t) {
  if (st.hideTips) return '';
  const i = TIDX[t.n]; if (i == null) return '';
  let k = -1; for (const key of Object.keys(ROUTE_TIPS)) if (+key <= i && +key > k) k = +key;
  if (k < 0) return '';
  return `<div class="rtip"><span class="rtk">Next</span><p>${esc(ROUTE_TIPS[k])}</p><button class="rtx" data-act="hidetips" aria-label="Hide route tips">×</button></div>`;
}
// ================= small mon tiles, quick sums, plan card
function aiTarget(x, t) {
  const o = meInput(x, t); let ty = L.typesOf(o.species);
  return {types: ty, ability: o.ability, status: o.status, weather: fieldOf(t).weather};
}
// several plans per fight: the open one lives at the top level (so every other screen just reads st.plans[name]),
// the others wait in .alts; each has a pid so tabs keep a stable order
const PF = ['lead', 'team', 'steps', 'notes', 'nm', 'pid'];
function plansOf(n) {
  const p = st.plans[n]; if (!p) return [];
  const cur = {active: true}; PF.forEach(k => cur[k] = p[k]); cur.pid = cur.pid || 1;
  return [cur].concat((p.alts || []).map(a => Object.assign({}, a))).sort((a, b) => (a.pid || 1) - (b.pid || 1));
}
function planName(n, pl) { const i = plansOf(n).findIndex(x => (x.pid || 1) === (pl.pid || 1)); return pl.nm || `Plan ${i + 1}`; }
const planEmpty = p => !p.lead && !(p.team || []).length && !(p.steps || []).length && !p.notes;
function switchPlan(t, pid) {
  const p = clone(st.plans[t.n]); if (!p) return; p.pid = p.pid || 1;
  const i = (p.alts || []).findIndex(a => a.pid === pid); if (i < 0) return;
  const cur = {}; PF.forEach(k => cur[k] = p[k]); const nx = p.alts[i];
  PF.forEach(k => p[k] = nx[k]); p.alts[i] = cur; savePlanObj(t, p);
}
function addPlan(t) {
  const p = st.plans[t.n] ? clone(st.plans[t.n]) : null;
  if (!p || planEmpty(p)) { if (!p) savePlanObj(t, {lead: '', team: [], steps: [], notes: '', pid: 1}); return; }
  p.pid = p.pid || 1;
  const cur = {}; PF.forEach(k => cur[k] = p[k]);
  const n = plansOf(t.n).length + 1;
  p.alts = (p.alts || []).concat(cur);
  Object.assign(p, {lead: '', team: [], steps: [], notes: '', nm: '', pid: Date.now()});
  st.plans[t.n] = p; p.upd = Date.now(); p.area = t.a; delete st.planDel[t.n]; touchPlan(t.n);
  toast(`Plan ${n} started. Tabs switch between plans.`);
}
function dropPlan(t) {
  const p = st.plans[t.n]; if (!p) return;
  if ((p.alts || []).length) {
    const q = clone(p), alts = q.alts.sort((a, b) => (a.pid || 1) - (b.pid || 1)), nx = alts.shift();
    PF.forEach(k => q[k] = nx[k]); q.alts = alts; q.upd = Date.now(); st.plans[t.n] = q; touchPlan(t.n);
  } else { delete st.plans[t.n]; st.planDel[t.n] = Date.now(); touchPlan(t.n); }
}
// the mons a plan actually uses: the lead, then everyone who appears in a step, in order
function planMons(p) {
  const a = alive(), out = [], seen = new Set(), add = y => { if (y && !seen.has(y.k)) { seen.add(y.k); out.push(y); } };
  add(a.find(x => label(x.m) === p.lead));
  for (const s of p.steps || []) if (s.me || s.mk) add(stepMon(s));
  return out;
}
function planMonsRow(t, p, sim, tap) {
  const ms = planMons(p); if (!ms.length) return '';
  const end = (sim && sim.lvEnd) || {};
  return `<div class="pmons">${ms.map((y, i) => { const a = fightLv(y, t), b = end[y.k] || a;
    return `<${tap ? `button data-pmon="${esc(y.k)}"` : 'span'} class="pmon">${spr(y.m.species, 30)}<span><b>${esc(label(y.m))}</b><i>${i === 0 && label(y.m) === p.lead ? 'lead · ' : ''}Lv ${a}${b > a ? `→${b}` : ''}</i></span></${tap ? 'button' : 'span'}>`; }).join('')}</div>`;
}
const capNote = cap => cap ? `<p class="capn">Gym leader · everyone at Lv ${cap}, 1 exp from ${cap + 1}. KOs level mons up as the plan goes.</p>` : '';
// ================= calc sheet (every change is stored per fight)
function openCalc(j, mk, tt) {
  const t = tt || D.trainers[st.ti]; const me = activeMon();
  if (!me || !t.m[j]) { if (!me) toast('Load a save to calc with your team'); return; }
  mem.calc = {t, j, k: (mk && alive().some(x => x.k === mk)) ? mk : me.k};
  if (!st.calcOpen || st.calcOpen.n !== t.n || st.calcOpen.j !== j) { st.calcOpen = {n: t.n, j}; touchState(); }
  openSheet('Damage calc', '<div id="cb"></div>', () => drawCalc());
}
const shortMv = n => String(n).replace(/^Hidden Power /, 'HP ');
function calcMe() { const c = mem.calc; return myMons().find(y => y.k === c.k) || activeMon(); }
function drawCalc(resultsOnly) {
  const c = mem.calc; if (!c) return;
  const stg = calcStage(c); if (stg) { c.k = stg.inf.x.k; c.j = stg.s.foe; }
  const t = c.t, foeSet = t.m[c.j], x = calcMe();
  const b = bat(t), ff = b.f; let ms = b.me[x.k] || {}, fs = b.foe[c.j] || {};
  // opened from a plan step: use the level the plan has this mon at by then (gym leader exp)
  if (c.lvAt && (c.lvAt.k !== x.k || c.lvAt.j !== c.j)) c.lvAt = null;
  // the plan's view of this matchup (at the step you tapped, or where the plan ends): HP, boosts with sources, status, field
  const V = planView(t, x, c.j, stg);
  const planLv = !stg && !(c.lvAt && c.lvAt.lv) && !c.noPlanHP && V.lv && V.lv !== fightLv(x, t) ? V.lv : null;
  let meO = meInput(x, t, stg ? {level: stg.inf.lv} : c.lvAt && c.lvAt.lv ? {level: c.lvAt.lv} : planLv ? {level: planLv} : {}), foeO = foeInput(foeSet, t, c.j);
  const usePs = stg || (!c.noPlanHP && (V.my || V.foe)), ps = V, pd = V.meB ? {b: V.meB.b, why: []} : null;
  // live tweaks you made in the calc (outside a step) sit on top of the plan
  const manMe = stg ? {} : ms.b || {}, manFoe = stg ? {} : fs.b || {};
  meO.boosts = addB((V.meB || {}).b || {}, manMe); foeO.boosts = addB((V.foeB || {}).b || {}, manFoe);
  if (stg || ms.st == null) { if (V.myS != null) meO.status = V.myS; } if (stg || fs.st == null) foeO.status = V.foeS || (stg ? '' : foeO.status || '');
  if (usePs && V.my) meO.curHP = Math.max(1, V.my[0]);
  if (usePs && V.foe) { foeO.curHP = Math.max(1, V.foe[1]); delete foeO.hpPct; }
  // HP typed in the calc while a plan exists: a what-if here only (the plan keeps its own start)
  if (!stg && c.noPlanHP && c.hpOv) { const a = c.hpOv.me[x.k], b2 = c.hpOv.foe[c.j]; if (a != null) meO.curHP = a; if (b2 != null) { foeO.curHP = b2; delete foeO.hpPct; } }
  if (V.myGone) meO.item = ''; if (V.foeGone) foeO.item = '';
  // what the boost steppers and chips show: the total in play, and where each part came from
  ms = Object.assign({}, ms, {b: meO.boosts, st: meO.status}); fs = Object.assign({}, fs, {b: foeO.boosts, st: foeO.status});
  const srcMe = JSON.parse(JSON.stringify((V.meB || {}).src || {})), srcFoe = JSON.parse(JSON.stringify((V.foeB || {}).src || {}));
  for (const [k, v] of Object.entries(manMe)) (srcMe[k] = srcMe[k] || []).push(`${v > 0 ? '+' : '−'}${Math.abs(v)} set by you in the calc`);
  for (const [k, v] of Object.entries(manFoe)) (srcFoe[k] = srcFoe[k] || []).push(`${v > 0 ? '+' : '−'}${Math.abs(v)} set by you in the calc`);
  c.bsrc = {me: srcMe, foe: srcFoe};
  const meMax = L.mkMon(Object.assign({}, meO, {curHP: undefined})).maxHP();
  const meHP = Math.min(meMax, meO.curHP != null ? meO.curHP : meMax);
  const foeMax = L.mkMon(foeInput(foeSet)).maxHP();
  // down in the plan (your min roll KOs it): shown on 0 HP with the skull on; the calc itself still needs 1 HP to run
  const planKO = !!(usePs && V.foe && V.foe[1] <= 0), koOn = planKO || (st.fainted[t.n] || []).includes(c.j);
  const foeHP = planKO ? 0 : Math.min(foeMax, foeO.curHP != null ? foeO.curHP : foeMax);
  const psTxt = stg ? [] : [planKO ? `${t.m[c.j].s} is down (your min rolls)` : ps.foe && usePs ? `${t.m[c.j].s} on ${ps.foe[1]}/${foeMax} (your min rolls${ps.foe[0] !== ps.foe[1] ? `, ${ps.foe[0]} on your max` : ''})` : '',
    ps.my && usePs ? `${label(x.m)} on ${ps.my[0]}/${meMax} (their max rolls)` : '', ps.foeGone ? `their ${ps.foeGone} is used` : '', ps.myGone ? `your ${ps.myGone} is used` : ''].filter(Boolean);
  // weather and screens: what you set by hand wins, then the plan's, then the trainer's default
  const f = fieldOf(t), pf = V.field;
  if (pf && (stg || ff.weather == null)) f.weather = pf.weather || '';
  if (pf) for (const k of ['myRef', 'myLS', 'foeRef', 'foeLS']) if (stg || ff[k] == null) f[k] = !!pf[k];
  let r;
  try { r = L.run(meO, foeO, f); } catch (e) { $('#cb').innerHTML = `<div class="empty">Calc error: ${esc(e.message)}</div>`; return; }
  const rows = (arr, mine) => arr.map(z => {
    const add = mine && !z.err ? `<button class="addp" data-addmv="${esc(z.name)}" aria-label="Add ${esc(z.name)} to the battle plan">＋</button>`
      : !mine && !z.err ? `<button class="addp thm" data-addfoe="${esc(z.name)}" aria-label="Add their ${esc(z.name)} to the battle plan">＋</button>` : '';
    const aic = '';
    if (z.err || z.status) return `<${z.note ? 'details' : 'div'} class="rl c st${mine ? ' mine' : ' thm'}${aic}"><${z.note ? 'summary' : 'div'} class="rs">${mchip(shortMv(z.name))}<span class="pc mut">${z.err ? '?' : z.reactive ? 'reactive' : 'status'}</span><span class="kot"></span>${add}</${z.note ? 'summary' : 'div'}>${z.note ? `<div class="rd"><div>${esc(z.note)}</div></div>` : ''}</${z.note ? 'details' : 'div'}>`;
    const lo = 100 * z.lo / z.mx, hi = 100 * z.hi / z.mx, hpP = 100 * z.hp / z.mx;
    const kill = z.kills > 0, ck = !kill && z.critKills > 0;
    const cls = mine ? (kill ? ' kill' : '') : (kill ? ' ohko' : ck ? ' critko' : '');
    const kt = killTxt(z);
    const tag = mine ? (z.pct && kill ? `KO ${kt}` : esc(koShort(z.ko)) || '—') : kill ? (z.kills === z.n ? 'KILLS' : `kills ${kt}`) : ck ? 'crit kills' : (esc(koShort(z.ko)) || '—');
    const rollTxt = z.kills === z.n ? 'kills every roll' : z.kills ? (z.pct ? `kills ${kt} of the time` : `kills ${kt} rolls`) : z.critKills ? `crit kills ${killTxt(z, 1)}` : '';
    const sw = z.swHi != null ? `<div><b>If you switch</b> ${z.swLo}–${z.swHi} HP to the mon leaving</div>` : '';
    return `<details class="rl c${mine ? ' mine' : ' thm'}${cls}${aic}"><summary class="rs">${mchip(shortMv(z.name))}<span class="pc">${lo.toFixed(0)}–${hi.toFixed(0)}%</span><span class="kot">${tag}</span>${add}
</summary>
      <div class="rd"><div><b>Normal</b> ${z.lo}–${z.hi} HP <span>(${lo.toFixed(1)}–${hi.toFixed(1)}%)</span></div><div><b>Crit</b> ${z.clo}–${z.chi} HP <span>(${(100 * z.clo / z.mx).toFixed(1)}–${(100 * z.chi / z.mx).toFixed(1)}%)</span></div>${sw}<div>${rollTxt ? rollTxt + ' · ' : ''}${esc(koShort(z.ko)) || 'no KO'} · target has ${z.hp}/${z.mx} HP</div>${z.note ? `<div class="nte">${esc(z.note)}</div>` : ''}</div></details>`;
  }).join('');
  const sp = r.sMe > r.sFoe ? ['f', 'You move first'] : r.sMe < r.sFoe ? ['s', 'They move first'] : ['t', 'Speed tie'];
  let nxl = '';
  if (!t.d) {
    const dd = new Set([...(st.fainted[t.n] || []), ...((V.down) || [])]); dd.delete(c.j);
    const nx = t.m.length > 1 ? L.nextMon(t.m, dd, c.j, {species: calcName(x.m.species), ability: x.m.ability}, f.weather) : null;
    const left = t.m.filter((_, j) => j !== c.j && !dd.has(j)).length;
    nxl = nx && !dd.has(nx.idx) && nx.idx !== c.j ? `<button class="nxc" data-gofoe="${nx.idx}"><span class="mut">If you KO ${esc(foeSet.s)} →</span>${spr(t.m[nx.idx].s, 28)}<b>${esc(t.m[nx.idx].s)}</b><span class="mut">comes in${nx.move ? ` for its ${esc(nx.move)}` : ''}</span><span class="go">›</span></button>`
      : `<div class="nxc"><span class="mut">${left ? `If you KO ${esc(foeSet.s)} → ${left} left` : `${esc(foeSet.s)} is their last mon`}</span></div>`;
  }
  const results = `${psTxt.length || (c.noPlanHP && (ps.my || ps.foe)) ? `<p class="pdrop php"><b>${ps.step ? 'At this step' : 'Where the plan leaves it'}:</b> <span>${c.noPlanHP ? 'using your own HP numbers' : esc(psTxt.join(' · '))}.</span> <button class="lnk" data-planhp>${c.noPlanHP ? 'Use the plan' : 'Use my own HP'}</button></p>` : ''}<div class="spd c ${sp[0]}"><span>${sp[1]}</span><small>${r.sMe} vs ${r.sFoe}</small></div>${nxl}
    <div class="rh">You → ${esc(foeSet.s)}</div><div class="res c">${rows(r.mine, true)}</div>
    <div class="rh">${esc(foeSet.s)} → you</div><div class="res c">${rows(r.theirs, false)}</div>`;
  if (resultsOnly) { $('#cres').innerHTML = results; drawCalcPlan(); return; }
  const lv = meO.level, cap = leaderCap(t);
  const lvNote = c.lvAt && c.lvAt.lv ? `plan level at this step` : planLv ? `plan level by the end of the plan` : cap && lv === cap ? `cap · 1 exp from ${cap + 1}` : lv !== x.m.level ? `<b class="lvw">you set this · save says Lv ${x.m.level}</b>` : x.m.level_note === '~' ? `<b class="lvw">level is a guess · check your PC</b>` : '';
  const statBad = statClash(x), lvNote2 = statBad ? `<b class="lvw">Calc stats don't match your save (${esc(statBad)})</b>` : '';

  const meSt = ms.st != null ? ms.st : (x.m.status || '');
  const stat = (side, cur) => `<div class="seg" data-st="${side}">${['', 'par', 'brn', 'psn', 'tox', 'slp'].map(s => `<button class="${s === cur ? 'on' : ''}" data-v="${s}">${s ? s.toUpperCase() : 'OK'}</button>`).join('')}</div>`;
  const bv = (o, k) => o.b && o.b[k] ? (o.b[k] > 0 ? '+' : '') + o.b[k] : 0;
  const boosts = ['atk', 'def', 'spa', 'spd', 'spe'].map(k => `<span>${STATN[STATK.indexOf(k)]}</span>
    <div class="stp" data-b="me:${k}"><button data-d="-1">−</button><b>${bv(ms, k)}</b><button data-d="1">+</button></div>
    <div class="stp" data-b="foe:${k}"><button data-d="-1">−</button><b>${bv(fs, k)}</b><button data-d="1">+</button></div>`).join('');
  const wNow = f.weather || '';
  const anyMods = (ms.b && Object.keys(ms.b).length) || (fs.b && Object.keys(fs.b).length) || ms.st != null || fs.st || ff.myRef || ff.myLS || ff.foeRef || ff.foeLS || ff.weather != null;
  const stTitle = stg ? (stg.peek ? `Looking at ${label(x.m)}` : stg.s.kind === 'foe' ? `${t.m[stg.s.foe].s} uses ${stg.s.mv}` : stg.s.kind === 'switch' ? `Switch to ${label(x.m)}` : `${label(x.m)} uses ${stg.s.mv}`) : '';
  const stageBar = stg ? `<div class="stagebar"><button class="sb" data-stage="${stg.prev != null ? stg.prev : ''}" ${stg.prev == null ? 'disabled' : ''} aria-label="Previous step">‹</button>
    <div class="grow"><b>Step ${stg.n} of ${stg.of}</b><span>${esc(stTitle)}</span><small>${stg.peek ? 'Not in the plan. Add a move to put it in here.' : 'Before this step, worst case. Changes here carry through the rest of the plan.'}</small></div>
    <button class="sb" data-stage="${stg.next != null ? stg.next : ''}" ${stg.next == null ? 'disabled' : ''} aria-label="Next step">›</button>
    <div class="stbtns"><button class="btn sm" data-stage="end">End</button>${stg.peek ? '' : `<button class="lnk" data-stagepop="${stg.i}">Details</button>`}</div></div>` : '';
  // boosts, drops, status and screens in play, inside each mon's box; tap one to see where it came from
  const chipsOf = (side, o, stt) => {
    const out = Object.entries(o || {}).filter(([, v]) => v).map(([k, v]) => `<button class="bch ${v < 0 ? 'neg' : 'pos'}" data-bsrc="${side}:${k}">${STATN[STATK.indexOf(k)]} ${v > 0 ? '+' : '−'}${Math.abs(v)}</button>`);
    if (stt) out.push(`<span class="bch st">${esc(ST_NAME[stt] || stt)}</span>`);
    const scr = side === 'me' ? [['myRef', 'Reflect'], ['myLS', 'Light Screen']] : [['foeRef', 'Reflect'], ['foeLS', 'Light Screen']];
    for (const [k, n] of scr) if (f[k]) out.push(`<span class="bch scr">${n}${V.field && V.field[k] > 0 && V.field[k] < 99 ? ` ${V.field[k]}t` : ''}</span>`);
    return out.length ? `<div class="bchs">${out.join('')}</div>` : '';
  };
  const hpMini = (v, mx) => { const p = Math.max(0, Math.min(100, 100 * v / mx)); return `<div class="hpm"><i class="hb-${p > 50 ? 'g' : p > 20 ? 'y' : 'r'}" style="width:${p}%"></i></div>`; };
  const wx = f.weather ? `<div class="fldr"><span class="bch wx">${esc(f.weather === 'Sand' ? 'Sandstorm' : f.weather)}${V.field && V.field.weather === f.weather && V.field.wt > 0 && V.field.wt < 99 ? ` · ${V.field.wt} turn${V.field.wt === 1 ? '' : 's'} left` : ''}</span></div>` : '';
  const dback = t.d ? `<button class="dback" data-todbl>‹ Back to the doubles calc <span class="mut">this is one matchup on its own</span></button>` : '';
  const planTop = ($('#cplan') || {}).scrollTop || 0;
  $('#cb').innerHTML = `${dback}${stageBar}<div class="cgrid"><div class="cmain"><div class="vs2 c">
    <div class="side2"><button class="whob" data-pick="me" aria-label="Change your mon">${spr(x.m.species, 34)}<span class="wn">${esc(label(x.m))}</span><span class="wc">▾</span></button>
      <div class="lvr"><span class="mut">Lv</span><button class="sb" data-lvd="-1" aria-label="Level down" ${cap && lv <= cap && !c.lvAt ? 'disabled' : ''}>−</button><input class="lvin" id="cLv" type="number" inputmode="numeric" min="1" max="100" value="${lv}" aria-label="Level"><button class="sb" data-lvd="1" aria-label="Level up">+</button></div>
      ${lvNote ? `<div class="mut sm2">${lvNote}</div>` : ''}${lvNote2 ? `<div class="sm2">${lvNote2}</div>` : ''}
      <div class="iar"><button class="ia it mine${x.m.itemFrom != null ? ' chg' : ''}" data-myitem="${esc(x.k)}" aria-label="Change held item">${x.m.item ? '◆ ' + esc(x.m.item) : '＋ Item'}</button>${chipIA('ab', x.m.ability)}</div>
      <div class="hpr"><span class="mut">HP</span><input class="hpin" id="cMeHP" type="number" inputmode="numeric" min="1" max="${meMax}" value="${meHP}" aria-label="Your HP"><span class="mut">/ ${meMax}</span><button class="sb w" data-full="me">Full</button></div>${hpMini(meHP, meMax)}${chipsOf('me', meO.boosts, meO.status)}</div>
    <div class="side2"><div class="whorow"><button class="whob" data-pick="foe" aria-label="Change their mon">${spr(foeSet.s, 34)}<span class="wn">${esc(foeSet.s)} <span class="mut">${foeSet.l}</span></span><span class="wc">▾</span></button><button class="kobtn${koOn ? ' on' : ''}" data-cko${planKO ? '="plan"' : ''} aria-label="${koOn ? 'Undo faint' : 'Mark fainted'}">${koOn ? '✕' : SKULL}</button></div>
      <div class="iar">${chipIA('it', foeSet.i)}${chipIA('ab', foeSet.a)}</div>
      <div class="hpr"><span class="mut">HP</span><input class="hpin" id="cFoeHP" type="number" inputmode="numeric" min="1" max="${foeMax}" value="${foeHP}" aria-label="Their HP"><span class="mut">/ ${foeMax}</span><button class="sb w" data-full="foe">Full</button></div>${hpMini(foeHP, foeMax)}${chipsOf('foe', foeO.boosts, foeO.status)}</div></div>${wx}
    <div id="cinfo"></div>
    <div id="cres">${results}</div>
    <details class="mods" ${anyMods ? 'open' : ''}><summary>Boosts, status & field <span class="mut">▾</span></summary>
      <div class="bst"><span></span><b style="font-size:13px">You</b><b style="font-size:13px">Them</b>${boosts}</div>
      <label class="f">Your status</label>${stat('me', meSt)}
      <label class="f">Their status</label>${stat('foe', fs.st || '')}
      <label class="f">Weather</label><div class="seg" data-w>${['', 'Sun', 'Rain', 'Sand', 'Hail'].map(w => `<button class="${w === wNow ? 'on' : ''}" data-v="${w}">${w || 'Clear'}</button>`).join('')}</div>
      <label class="f">Screens</label><div class="seg" data-scr>${[['myRef', 'Your Reflect'], ['myLS', 'Your Light Screen'], ['foeRef', 'Their Reflect'], ['foeLS', 'Their Light Screen']].map(([k, n]) => `<button class="${f[k] ? 'on' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
      <p class="mut" style="font-size:12.5px">Badge boosts for this point in the game are applied automatically (${esc(BADGE_TXT[t.b])}). ${stg ? 'At a step, what you set here is saved on that step and carries through the rest of the plan.' : 'The numbers above include the plan (boosts, drops, status, weather); what you set here goes on top. “Reset fight” on the trainer page clears your own settings.'}</p>
    </details></div><div class="cplan" id="cplan"></div></div>`;
  drawCalcPlan(); drawInfo(); if (planTop) $('#cplan').scrollTop = planTop;
}
function chipIA(kind, name) {
  if (!name) return kind === 'it' ? '<span class="ia none">No item</span>' : '';
  return `<button class="ia ${kind}" data-ia="${kind}" data-n="${esc(name)}">${kind === 'it' ? '◆ ' : ''}${esc(name)}</button>`;
}
function drawInfo() {
  const el = $('#cinfo'), c = mem.calc; if (!el || !c) return;
  const i = c.info; if (!i) { el.innerHTML = ''; return; }
  if (i.kind === 'bsrc') {
    const [side, k] = i.name.split(':'), list = ((c.bsrc || {})[side] || {})[k] || [];
    el.innerHTML = `<div class="infob"><div class="ih"><span class="mut">${side === 'me' ? 'Your' : 'Their'} ${STATN[STATK.indexOf(k)]}</span><b>Where it came from</b><button class="pdx" data-iax aria-label="Close">×</button></div>${list.length ? list.map(x => `<p>${esc(x)}</p>`).join('') : '<p class="mut">Set by the fight state.</p>'}<p class="mut sm2">Boosts and drops last until that mon switches out.</p></div>`;
    return;
  }
  const v = infoFor(i.kind, i.name);
  el.innerHTML = `<div class="infob"><div class="ih"><span class="mut">${v.kind}</span><b>${esc(v.title)}</b><button class="pdx" data-iax aria-label="Close">×</button></div><p>${esc(v.d)}</p>${v.ek.map(x => `<p class="ek"><span>EK</span>${esc(x)}</p>`).join('')}</div>`;
}
function calcEvents(e) {
  const c = mem.calc; if (!c) return false;
  const tg = e.target, t = c.t;
  // at a stage: insert a step there (the stage moves past it) or change the step itself
  const stageInsert = (step, replace) => {
    const stg = calcStage(c); if (!stg) return false;
    const P = clone(stg.p), cur = P.steps[stg.i];
    if (stg.peek) {
      // looking at a mon the plan doesn't have in here: its own move brings a switch step with it (only if the step before isn't already that mon)
      const pk = clone(stg.peek), add = pk.kind === 'switch' && step.kind === 'move' ? [pk, step] : [step];
      if (add.length === 1 && pk.ov && step.mk === pk.mk) step.ov = pk.ov;
      P.steps.splice(stg.i, 0, ...add); savePlanObj(t, P);
      const at = stg.i + add.length; c.at = {i: at, sig: stepSig(P.steps[at])};
      toast(add.length === 2 ? `Added at step ${stg.n}: switch to ${step.me}, then ${shortMv(step.mv)}` : `Added at step ${stg.n}. The rest of the plan updates from here.`, 2200);
    } else if (replace && replace(cur)) { cur.mv = step.mv; savePlanObj(t, P); c.at = {i: stg.i, sig: stepSig(cur)}; toast(`Step ${stg.n} now: ${shortMv(step.mv)}. The rest of the plan updates from here.`, 2200); }
    else {
      // on a switch step, a move or foe move for the mon coming in goes right after the switch
      const after = cur.kind === 'switch' && step.kind !== 'switch' && (stepMon(cur) || {}).k === step.mk, pos = after ? stg.i + 1 : stg.i;
      P.steps.splice(pos, 0, step); savePlanObj(t, P);
      const nx = P.steps[pos + 1];
      if (nx && nx.kind) c.at = {i: pos + 1, sig: stepSig(nx)}; else { c.at = null; if (step.mk) { c.k = step.mk; st.active = step.mk; } }
      toast(`Added at step ${stg.n + (after ? 1 : 0)}. The rest of the plan updates from here.`, 2200);
    }
    drawCalc(); return true;
  };
  const pk = tg.closest('[data-pick]');
  if (pk) {
    if (pk.dataset.pick === 'me') openMonPick('Your mon', myPickItems(calcMe().k), k => {
      const y = alive().find(z => z.k === k);
      const stg = c.at && y ? calcStage(c) : null;
      if (stg) {
        // at a plan step: just look at it there. The plan doesn't change until you add a move
        delete c.at.peek;
        if (k !== (stepMon(stg.p.steps[stg.i]) || {}).k) {
          const before = stg.p.steps.slice(0, stg.i).filter(q => q.kind).map(stepMon).filter(Boolean).pop(), sw = before && before.k !== k;
          c.at.peek = {kind: sw ? 'switch' : 'move', foe: c.j, me: label(y.m), mk: k, txt: ''}; if (!sw) c.at.peek.mv = '';
        }
        c.k = k; st.active = k; c.info = null; touchState(); drawCalc(); return;
      }
      c.at = null; c.info = null; c.k = k; st.active = k; touchState(); drawCalc(); }, isBoss(t) ? {t, foes: [t.m[c.j]]} : null);
    else { const dd = new Set([...(st.fainted[t.n] || []), ...(c.noPlanHP ? [] : planView(t, calcMe(), c.j, calcStage(c)).down || [])]); openMonPick(`${t.n.replace(/ @ .*$/, '')}'s team`, t.m.map((m, i) => ({id: String(i), sp: m.s, name: m.s, sub: `Lv${m.l}`, on: i === c.j, dim: dd.has(i)})), v => { c.at = null; c.j = +v; st.calcOpen = {n: t.n, j: c.j}; touchState(); drawCalc(); }); }
    return true;
  }
  if (tg.closest('[data-todbl]')) { openDoubles(c.dblHome || t); return true; }
  const bsr = tg.closest('[data-bsrc]');
  if (bsr) { const same = c.info && c.info.kind === 'bsrc' && c.info.name === bsr.dataset.bsrc; c.info = same ? null : {kind: 'bsrc', name: bsr.dataset.bsrc}; drawInfo(); return true; }
  const ia = tg.closest('[data-ia]');
  if (ia) { const same = c.info && c.info.kind === ia.dataset.ia && c.info.name === ia.dataset.n; c.info = same ? null : {kind: ia.dataset.ia, name: ia.dataset.n}; drawInfo(); return true; }
  if (tg.closest('[data-iax]')) { c.info = null; drawInfo(); return true; }
  const gf = tg.closest('[data-gofoe]');
  if (gf) { c.at = null; c.j = +gf.dataset.gofoe; st.calcOpen = {n: t.n, j: c.j}; touchState(); drawCalc(); return true; }
  const sn = tg.closest('[data-stage]');
  if (sn) {
    if (sn.dataset.stage === 'end') { c.at = null; const ps0 = ((st.plans[t.n] || {}).steps || []), last = [...ps0].reverse().find(q => q.kind); const y = last && stepMon(last); if (y) { c.k = y.k; st.active = y.k; } if (last && last.foe != null) c.j = last.foe; drawCalc(); }
    else if (sn.dataset.stage !== '') enterStage(t, +sn.dataset.stage);
    return true;
  }
  const af = tg.closest('[data-addfoe]');
  if (af) {
    e.preventDefault();
    const x = calcMe();
    if (c.at && stageInsert({kind: 'foe', foe: c.j, me: label(x.m), mk: x.k, mv: af.dataset.addfoe, txt: '', pair: 'next'}, q => q.kind === 'foe' && q.foe === c.j && (stepMon(q) || {}).k === x.k)) return true;
    c.lvAt = null; c.noPlanHP = false;
    addStep(t, {kind: 'foe', foe: c.j, me: label(x.m), mk: x.k, mv: af.dataset.addfoe, txt: ''});
    drawCalc(); toast(`Added: ${t.m[c.j].s} uses ${af.dataset.addfoe}`); return true;
  }
  const ck = tg.closest('[data-cko]');
  if (ck) {
    const arr = (st.fainted[t.n] || []).filter(v => v !== c.j), was = arr.length !== (st.fainted[t.n] || []).length;
    if (ck.dataset.cko === 'plan') {
      // the plan KOs it: undo means looking at it on your own HP numbers (at a step, the plan decides)
      if (c.at) { toast('The plan has it down by this step', 2000); return true; }
      if (arr.length) st.fainted[t.n] = arr; else delete st.fainted[t.n];
      c.noPlanHP = true; touchState(); drawCalc(); renderBattle(); return true;
    }
    if (!was) arr.push(c.j);
    if (arr.length) st.fainted[t.n] = arr; else delete st.fainted[t.n];
    touchState();
    if (!was && !t.d) {
      const x = calcMe(), nx = L.nextMon(t.m, new Set(arr), c.j, {species: calcName(x.m.species), ability: x.m.ability}, fieldOf(t).weather);
      if (nx && !arr.includes(nx.idx)) { const from = t.m[c.j].s; c.j = nx.idx; st.calcOpen = {n: t.n, j: c.j}; toast(`${from} fainted. ${t.m[c.j].s} comes in`); }
      else toast(`${t.m[c.j].s} fainted`);
    }
    drawCalc(); renderBattle(); return true;
  }
  const ad = tg.closest('[data-addmv]');
  if (ad) {
    e.preventDefault();
    const x = calcMe();
    // a move from a different mon than the one out at the end of the plan: put the switch in first
    // (the switch step shows what the AI picks against the mon leaving, hitting the one coming in)
    if (c.at && stageInsert({kind: 'move', foe: c.j, me: label(x.m), mk: x.k, mv: ad.dataset.addmv, txt: ''}, q => q.kind === 'move' && q.foe === c.j && (stepMon(q) || {}).k === x.k)) return true;
    const ps = ((st.plans[t.n] || {}).steps || []).filter(s => s.kind || s.txt || s.me || s.foe != null);
    const last = [...ps].reverse().map(stepMon).find(Boolean);
    const sw = last && last.k !== x.k;
    c.lvAt = null; c.noPlanHP = false;
    if (sw) addStep(t, {kind: 'switch', foe: c.j, me: label(x.m), mk: x.k, txt: ''});
    addStep(t, {kind: 'move', foe: c.j, me: label(x.m), mk: x.k, mv: ad.dataset.addmv, txt: ''});
    const nxt = planNextFoe(t, c.j);
    if (nxt != null) { const from = t.m[c.j].s; c.j = nxt; st.calcOpen = {n: t.n, j: c.j}; touchState(); toast(`${from} goes down in the plan. ${t.m[c.j].s} comes in next.`, 2400); }
    else toast(sw ? `Added: switch ${label(last.m)} → ${label(x.m)}, then ${shortMv(ad.dataset.addmv)}` : `Added to plan: ${label(x.m)} · ${shortMv(ad.dataset.addmv)}`, 2000);
    c.info = null; drawCalc(); return true;
  }
  const sw = tg.closest('[data-addsw]');
  if (sw) {
    const y = alive().find(z => z.k === sw.dataset.addsw); if (!y) return true;
    if (c.at) { c.k = y.k; st.active = y.k; if (stageInsert({kind: 'switch', foe: c.j, me: label(y.m), mk: y.k, txt: ''})) return true; }
    c.lvAt = null; c.noPlanHP = false;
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
    touchState(); keepStep(`[data-pgo="${pg.dataset.pgo}"]`, drawCalc); return true;
  }
  if (tg.closest('[data-openplan]')) { closeSheet(); openPlan(); return true; }
  const lvb = tg.closest('[data-lvd]');
  if (lvb) {
    const y = calcMe(), cur = c.lvAt ? c.lvAt.lv : fightLv(y, t); c.lvAt = null; setLevel(y, cur + +lvb.dataset.lvd, () => drawCalc()); return true;
  }
  if (tg.closest('[data-planhp]')) { c.noPlanHP = !c.noPlanHP; if (!c.noPlanHP) c.hpOv = null; drawCalc(); return true; }
  const fu = tg.closest('[data-full]');
  if (fu) {
    if (c.at) { const E = calcEdit(t, c, fu.dataset.full); E.o.hp = fu.dataset.full === 'me' ? L.mkMon(meInput(calcMe(), null, {curHP: undefined})).maxHP() : L.mkMon(foeInput(t.m[c.j])).maxHP(); E.save(); drawCalc(); return true; }
    c.noPlanHP = true;
    if (((st.plans[t.n] || {}).steps || []).some(q => q.kind)) { c.hpOv = c.hpOv || {me: {}, foe: {}}; if (fu.dataset.full === 'me') c.hpOv.me[calcMe().k] = L.mkMon(meInput(calcMe(), null, {curHP: undefined})).maxHP(); else c.hpOv.foe[c.j] = L.mkMon(foeInput(t.m[c.j])).maxHP(); drawCalc(); return true; }
    if (fu.dataset.full === 'me') { const y = calcMe(); sideState(t, 'me', y.k).hp = L.mkMon(meInput(y, null, {curHP: undefined})).maxHP(); }
    else delete sideState(t, 'foe', c.j).hp;
    touchState(); drawCalc(); return true;
  }
  const b = tg.closest('.stp button');
  if (b && b.parentElement.dataset.b) {
    const [side, k] = b.parentElement.dataset.b.split(':');
    if (c.at) {
      const E = calcEdit(t, c, side); if (!E.stg) return true;
      const base = ((side === 'me' ? E.stg.inf.meB0 : E.stg.inf.foeB0) || {}).b || {}, o2 = Object.assign({}, base, E.o.b || {});
      o2[k] = Math.max(-6, Math.min(6, (o2[k] || 0) + +b.dataset.d)); if (!o2[k]) delete o2[k];
      E.o.b = o2; E.save(); drawCalc(); return true;
    }
    const s = sideState(t, side, side === 'me' ? calcMe().k : c.j);
    const o = s.b || (s.b = {});
    o[k] = Math.max(-6, Math.min(6, (o[k] || 0) + +b.dataset.d)); if (!o[k]) delete o[k];
    if (!Object.keys(o).length) delete s.b;
    touchState(); drawCalc(); return true;
  }
  const sg = tg.closest('.seg button');
  if (sg) {
    const seg = sg.parentElement, bf = bat(t, true).f;
    if (c.at && (seg.dataset.st === 'me' || seg.dataset.st === 'foe')) { const E = calcEdit(t, c, seg.dataset.st); E.o.st = sg.dataset.v || ''; E.save(); drawCalc(); return true; }
    if (c.at && (seg.hasAttribute('data-w') || seg.hasAttribute('data-scr'))) {
      const E = calcEdit(t, c, 'field'), F0 = (calcStage(c) || {inf: {}}).inf.field0 || {};
      if (seg.hasAttribute('data-w')) E.o.weather = sg.dataset.v; else { const k = sg.dataset.v, cur = E.o[k] != null ? E.o[k] : F0[k] > 0; E.o[k] = !cur; }
      E.save(); drawCalc(); return true;
    }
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
  if (planEmpty(p) && !(p.alts || []).length && !p.pid) { delete st.plans[t.n]; st.planDel[t.n] = Date.now(); }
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
// put the dragged steps in their new order; steps that weren't on screen keep their places
function reorderSteps(steps, order) {
  const slots = order.slice().sort((a, b) => a - b), out = steps.slice();
  slots.forEach((pos, n) => { out[pos] = steps[order[n]]; });
  return out;
}
function stepMon(s) { const a = alive(); return (s.mk && a.find(x => x.k === s.mk)) || a.find(x => label(x.m) === s.me) || null; }
const killTxt = (z, crit) => { const k = crit ? z.critKills : z.kills; return z.pct ? `${k}%` : `${k}/${z.n}`; };
const pctR = z => `${Math.round(100 * z.lo / z.mx)}–${Math.round(100 * z.hi / z.mx)}%`;
// Walk the plan in order. HP carries over as a range: worst case (their max roll, your min roll) to best case.
// A switch-in takes the move the AI picked against the mon that was out before it.
// Gym leaders: everyone starts at the cap, 1 exp short of the next level. A KO shares the foe's exp between the mons
// that faced it (Gen 3 rule), levels them up, and every later step is worked out at the new level.
// their moves that always drop your stats when they hit
const FOE_DROPS = {'Rock Tomb': {spe: -1}, 'Icy Wind': {spe: -1}, 'Mud Shot': {spe: -1}, 'Growl': {atk: -1}, 'Leer': {def: -1}, 'Tail Whip': {def: -1}, 'Screech': {def: -2},
  'Charm': {atk: -2}, 'Feather Dance': {atk: -2}, 'String Shot': {spe: -1}, 'Scary Face': {spe: -2}, 'Cotton Spore': {spe: -2}, 'Tickle': {atk: -1, def: -1},
  'Fake Tears': {spd: -2}, 'Metal Sound': {spd: -2}, 'Memento': {atk: -2, spa: -2}};
const dropOf = n => FOE_DROPS[n] || FOE_DROPS[L.fixMove(n)] || FOE_DROPS[shortMv(n)] || null;
const fmtB = b => Object.entries(b || {}).filter(([, v]) => v).map(([k, v]) => `${STATN[STATK.indexOf(k)]} ${v > 0 ? '+' : '−'}${Math.abs(v)}`).join(' · ');
function addB(a, b) { const r = Object.assign({}, a || {}); for (const [k, v] of Object.entries(b || {})) r[k] = Math.max(-6, Math.min(6, (r[k] || 0) + v)); return r; }
// ---- plan simulation: plays the steps in order, worst case for you (your min rolls, their max rolls),
// carrying HP, boosts (with where each came from), status, weather, screens, berries and abilities from step to step.
// EK's effects, not vanilla's (moves.txt): Superpower, Overheat, Psycho Boost and Draco Meteor are recoil moves with no stat drop. t_sim checks these.
const SELF_FX = {};
const STAT_MV = {'Swords Dance': {atk: 2}, 'Dragon Dance': {atk: 1, spe: 1}, 'Bulk Up': {atk: 1, def: 1}, 'Howl': {atk: 1}, 'Meditate': {atk: 1}, 'Sharpen': {atk: 1},
  'Curse': {atk: 1, def: 1, spe: -1}, 'Belly Drum': {atk: 6}, 'Growth': {spa: 1}, 'Calm Mind': {spa: 1, spd: 1}, 'Tail Glow': {spa: 2}, 'Agility': {spe: 2},
  'Amnesia': {spd: 2}, 'Iron Defense': {def: 2}, 'Acid Armor': {def: 2}, 'Barrier': {def: 2}, 'Cosmic Power': {def: 1, spd: 1}, 'Defense Curl': {def: 1},
  'Stockpile': {def: 1, spd: 1}, 'Harden': {def: 1}, 'Withdraw': {def: 1}, 'Double Team': {}, 'Minimize': {}};
const ST_MV = {'Thunder Wave': 'par', 'Stun Spore': 'par', 'Glare': 'par', 'Will-O-Wisp': 'brn', 'Toxic': 'tox', 'Poison Powder': 'psn', 'Poison Gas': 'psn',
  'Hypnosis': 'slp', 'Sleep Powder': 'slp', 'Spore': 'slp', 'Yawn': 'slp', 'Sing': 'slp', 'Lovely Kiss': 'slp', 'Grass Whistle': 'slp'};
const W_MV = {'Rain Dance': 'Rain', 'Sunny Day': 'Sun', 'Sandstorm': 'Sand', 'Hail': 'Hail'}, W_AB = {'Drizzle': 'Rain', 'Drought': 'Sun', 'Sand Stream': 'Sand'};
const HEAL_MV = {'Recover': 0.5, 'Softboiled': 0.5, 'Soft-Boiled': 0.5, 'Milk Drink': 0.5, 'Slack Off': 0.5, 'Synthesis': 0.5, 'Morning Sun': 0.5, 'Moonlight': 0.5, 'Swallow': 0.5};
const RECOIL = {'Double-Edge': 1 / 3, 'Volt Tackle': 1 / 3, 'Head Smash': 1 / 3, 'Wild Charge': 1 / 3, 'Superpower': 1 / 3, 'Overheat': 1 / 3, 'Sky Attack': 1 / 3, 'Draco Meteor': 1 / 3, 'Egg Bomb': 1 / 3,
  'Psycho Boost': 0.25, 'Water Spout': 0.25, 'Take Down': 0.25, 'Submission': 0.25, 'Struggle': 0.25};
const DRAIN = ['Giga Drain', 'Mega Drain', 'Absorb', 'Leech Life', 'Dream Eater'];
const CURE_B = {'Lum Berry': 'all', 'Cheri Berry': 'par', 'Chesto Berry': 'slp', 'Pecha Berry': 'psn', 'Rawst Berry': 'brn', 'Aspear Berry': 'frz'};
const PINCH_B = {'Liechi Berry': 'atk', 'Ganlon Berry': 'def', 'Salac Berry': 'spe', 'Petaya Berry': 'spa', 'Apicot Berry': 'spd'};
const NO_DROP_AB = ab => ab === 'Clear Body' || ab === 'White Smoke';
function stImmune(st, types, ab) {
  if (st === 'par') return ab === 'Limber';
  if (st === 'brn') return types.includes('Fire') || ab === 'Water Veil';
  if (st === 'psn' || st === 'tox') return types.includes('Poison') || types.includes('Steel') || ab === 'Immunity';
  if (st === 'slp') return ab === 'Insomnia' || ab === 'Vital Spirit';
  return false;
}
function simPlan(t, steps) {
  const f0 = fieldOf(t), myHP = {}, foeHP = {}; let prev = null, turn = 0;
  const cap = leaderCap(t), lvS = {}, part = {}, gone = new Set(), seen = new Set();
  const lvAt = x => lvS[x.k] ? lvS[x.k].lv : fightLv(x, t);
  const maxAt = (x, lv) => L.mkMon(Object.assign(meInput(x, t, {level: lv}), {curHP: undefined})).maxHP();
  const foeMax = j => L.mkMon(foeInput(t.m[j])).maxHP();
  const startMe = x => { const o = meInput(x, t, {level: lvAt(x)}), v = o.curHP != null ? o.curHP : maxAt(x, lvAt(x)); return [v, v]; };
  const startFoe = j => { const s = bat(t).foe[j], v = s && s.hp != null ? s.hp : foeMax(j); return [v, v]; };
  const mid = h => Math.max(1, Math.round((h[0] + h[1]) / 2));
  const myTypes = x => L.typesOf(meInput(x, t).species), foeTypes = j => L.typesOf(t.m[j].s);
  // live state: boosts with their sources, status, items used, field
  const B = {me: {}, foe: {}}, S = {me: {}, foe: {}}, used = {me: {}, foe: {}}, tox = {me: {}, foe: {}}, slp = {me: {}, foe: {}};
  const F = {weather: f0.weather || '', wt: f0.weather ? 99 : 0, myRef: 0, myLS: 0, foeRef: 0, foeLS: 0};
  const acted = {me: -1, foe: -1};   // the turn each side last moved in
  const bOf = (side, id) => B[side][id] || (B[side][id] = {b: {}, src: {}});
  const boost = (side, id, d, why, ab, out) => {
    const o = bOf(side, id); let any = false;
    for (const [k, v] of Object.entries(d)) {
      if (v < 0 && (NO_DROP_AB(ab) || (ab === 'Hyper Cutter' && k === 'atk') || (ab === 'Keen Eye' && k === 'acc'))) continue;
      const nv = Math.max(-6, Math.min(6, (o.b[k] || 0) + v)); if (nv === (o.b[k] || 0)) continue;
      o.b[k] = nv; if (!nv) delete o.b[k]; (o.src[k] = o.src[k] || []).push(`${v > 0 ? '+' : '−'}${Math.abs(v)} ${why}`); any = true;
    }
    if (any && out) (out.fx = out.fx || []).push({side, kind: 'boost', txt: `${fmtB(d)} ${side === 'me' ? 'on your mon' : 'on theirs'}`, why});
    return any;
  };
  const snapB = (side, id) => { const o = B[side][id]; return o && Object.keys(o.b).length ? {b: Object.assign({}, o.b), src: JSON.parse(JSON.stringify(o.src))} : null; };
  const fieldNow = () => Object.assign({}, f0, {weather: F.weather || '', myRef: F.myRef > 0, myLS: F.myLS > 0, foeRef: F.foeRef > 0, foeLS: F.foeLS > 0});
  const runAt = (x, hx, j, hf) => {
    const o = meInput(x, t, {curHP: mid(hx), level: lvAt(x)}); o.boosts = Object.assign({}, (B.me[x.k] || {}).b || {}); if (S.me[x.k] != null) o.status = S.me[x.k]; if (used.me[x.k]) o.item = '';
    const fo = foeInput(t.m[j], t, j, {curHP: mid(hf)}); fo.boosts = Object.assign({}, (B.foe[j] || {}).b || {}); fo.status = S.foe[j] || ''; if (used.foe[j]) fo.item = '';
    return L.run(o, fo, fieldNow());
  };
  const setSt = (side, id, st, why, types, ab, item, out) => {
    if (S[side][id] || stImmune(st, types, ab)) return false;
    const cb = !used[side][id] && CURE_B[item];
    if (cb && (cb === 'all' || cb === st || (cb === 'psn' && st === 'tox'))) { used[side][id] = item; (out.fx = out.fx || []).push({side, kind: 'berry', txt: `${item} cures it`, why}); return false; }
    S[side][id] = st; if (st === 'tox') tox[side][id] = 1; if (st === 'slp') slp[side][id] = (side === 'me' ? 4 : 1) + (acted[side] === turn ? 1 : 0);
    (out.fx = out.fx || []).push({side, kind: 'status', txt: `${side === 'me' ? 'You are' : 'They are'} ${ST_NAME[st]}`, why}); return true;
  };
  // Rest: asleep for the next 2 turns (counted down at each end of turn, this one included); a Lum/Chesto Berry wakes it at once
  const restSleep = (side, id, item, out) => {
    if (!used[side][id] && (CURE_B[item] === 'all' || CURE_B[item] === 'slp')) { used[side][id] = item; S[side][id] = ''; (out.fx = out.fx || []).push({side, kind: 'berry', txt: `${item} wakes it up`}); return; }
    S[side][id] = 'slp'; slp[side][id] = 3;
  };
  // HP berries at half, pinch berries at a quarter; per end of the HP range
  const berries = (side, id, h, mx, item, name, out) => {
    if (!h || used[side][id] || !item) return h;
    const v = /Sitrus/.test(item) ? 30 : /Oran/.test(item) ? 10 : 0;
    if (v) { const p = q => q > 0 && q <= mx / 2 ? Math.min(mx, q + v) : q, n = [p(h[0]), p(h[1])];
      if (n[0] !== h[0] || n[1] !== h[1]) { used[side][id] = item; (out.fx = out.fx || []).push({side, kind: 'berry', txt: `${name}'s ${item} +${v} HP`}); return n; } }
    const pb = PINCH_B[item];
    if (pb && h[side === 'me' ? 1 : 0] > 0 && h[side === 'me' ? 1 : 0] <= mx / 4) { used[side][id] = item; boost(side, id, {[pb]: 1}, `${name}'s ${item}`, '', out); }
    return h;
  };
  const sub = (h, lo, hi) => [Math.max(0, h[0] - hi), Math.max(0, h[1] - lo)];
  const meet = (x, j) => { if (!(myHP[x.k] && myHP[x.k][1] <= 0)) (part[j] || (part[j] = new Set())).add(x.k); };
  const award = (out, j) => {
    if (!cap || gone.has(j) || out.hf1[0] > 0) return;
    gone.add(j);
    const all = alive(), ks = [...(part[j] || [])].filter(k => !(myHP[k] && myHP[k][1] <= 0));
    if (!ks.length) return;
    // Gen 3: with an Exp Share held in the party, the mons that fought split half and the holders split the other half
    const hold = all.filter(y => y.party && /Exp\.? ?Share/i.test(y.m.item || '') && !(myHP[y.k] && myHP[y.k][1] <= 0)).map(y => y.k);
    const X = t.m[j].x, each = Math.max(1, Math.floor((hold.length ? X / 2 : X) / ks.length)), shr = hold.length ? Math.max(1, Math.floor(X / 2 / hold.length)) : 0, E = window.EKSav;
    out.xp = {each, n: ks.length, share: shr, nShare: hold.length, sure: out.hf1[1] <= 0, ups: []};
    for (const k of [...new Set(ks.concat(hold))]) {
      const y = all.find(z => z.k === k); if (!y) continue;
      const g = growthOf(y), lv0 = lvAt(y);
      if (!g) { out.xp.ups.push({name: label(y.m), unk: true}); continue; }
      const L2 = lvS[k] || (lvS[k] = {lv: lv0, exp: E.expFor(lv0 + 1, g) - 1});
      const gain = Math.floor(((ks.includes(k) ? each : 0) + (hold.includes(k) ? shr : 0)) * (/Lucky Egg/i.test(y.m.item || '') ? 1.5 : 1));
      L2.exp += gain; const from = L2.lv;
      while (L2.lv < 100 && L2.exp >= E.expFor(L2.lv + 1, g)) L2.lv++;
      const u = {k, name: label(y.m), from, to: L2.lv, gain, left: L2.lv < 100 ? E.expFor(L2.lv + 1, g) - L2.exp : 0};
      if (L2.lv > from) {
        let d = 0; try { d = maxAt(y, L2.lv) - maxAt(y, from); } catch (e) {}
        if (myHP[k]) myHP[k] = myHP[k].map(v => v > 0 ? v + d : v);
        u.learn = learnsBetween(y, from, L2.lv).map(q => q.mv);
        const sp = normSp(y.m.species); u.evo = (EVO[sp] || []).find(ev => ev.lv && ev.lv > from && ev.lv <= L2.lv) || null;
      }
      out.xp.ups.push(u);
    }
  };
  // a mon comes in: Intimidate, weather abilities; boosts of the one leaving are gone
  const enterMe = (x, j, out) => {
    const ab = meInput(x, t).ability;
    if (ab === 'Intimidate' && j != null) boost('foe', j, {atk: -1}, `${label(x.m)}'s Intimidate`, t.m[j].a, out);
    if (W_AB[ab]) { F.weather = W_AB[ab]; F.wt = 99; (out.fx = out.fx || []).push({side: 'field', kind: 'weather', txt: `${W_AB[ab] === 'Sand' ? 'Sandstorm' : W_AB[ab]} (${ab})`}); }
  };
  const enterFoe = (j, x, out) => {
    const ab = t.m[j].a;
    if (ab === 'Intimidate' && x) boost('me', x.k, {atk: -1}, `${t.m[j].s}'s Intimidate when it came in`, meInput(x, t).ability, out);
    if (W_AB[ab]) { F.weather = W_AB[ab]; F.wt = 99; (out.fx = out.fx || []).push({side: 'field', kind: 'weather', txt: `${W_AB[ab] === 'Sand' ? 'Sandstorm' : W_AB[ab]} (${t.m[j].s}'s ${ab})`}); }
  };
  // what a move does besides damage (user side 'me' or 'foe')
  const moveFx = (side, z, x, j, dealt, out, sure) => {
    if (!z) return;
    const n = L.fixMove(z.name), me = side === 'me', who = me ? label(x.m) : t.m[j].s, tag = sure === false ? ' (likely)' : '';
    const tSide = me ? 'foe' : 'me', tId = me ? j : x.k, tAb = me ? t.m[j].a : meInput(x, t).ability, tTy = me ? foeTypes(j) : myTypes(x), tIt = me ? t.m[j].i || '' : meInput(x, t).item || '';
    if (STAT_MV[n] && Object.keys(STAT_MV[n]).length) boost(side, me ? x.k : j, STAT_MV[n], `${who}'s ${n}${tag}`, '', out);
    if (SELF_FX[n] && dealt > 0) boost(side, me ? x.k : j, SELF_FX[n], `${who}'s ${n}`, '', out);
    const d = dropOf(z.name); if (d && (z.status || dealt > 0)) boost(tSide, tId, d, `${who}'s ${shortMv(z.name)}${tag}`, tAb, out);
    if (ST_MV[n] && !(n === 'Thunder Wave' && tTy.includes('Ground'))) setSt(tSide, tId, ST_MV[n], `${who}'s ${n}${tag}`, tTy, tAb, tIt, out);
    if (!me && HEAL_MV[n] && foeHP[j]) { const mx = foeMax(j), v = Math.floor(mx * HEAL_MV[n]); foeHP[j] = foeHP[j].map(q => q > 0 ? Math.min(mx, q + v) : q); (out.fx = out.fx || []).push({side, kind: 'heal', txt: `${who}'s ${n} +${v} HP${tag}`}); }
    if (!me && n === 'Rest' && foeHP[j] && foeHP[j][1] > 0) { const mx = foeMax(j); foeHP[j] = [mx, mx]; (out.fx = out.fx || []).push({side, kind: 'heal', txt: `${who}'s Rest: full HP, asleep 2 turns${tag}`}); restSleep('foe', j, t.m[j].i || '', out); }
    if (W_MV[n]) { F.weather = W_MV[n]; F.wt = 5; (out.fx = out.fx || []).push({side: 'field', kind: 'weather', txt: `${W_MV[n] === 'Sand' ? 'Sandstorm' : W_MV[n]} for 5 turns`, why: `${who}'s ${n}`}); }
    if (n === 'Reflect' || n === 'Light Screen') { const k = (me ? 'my' : 'foe') + (n === 'Reflect' ? 'Ref' : 'LS'); F[k] = 5; (out.fx = out.fx || []).push({side: 'field', kind: 'screen', txt: `${me ? 'Your' : 'Their'} ${n} for 5 turns`}); }
    if (n === 'Brick Break' && dealt > 0) { const a = me ? 'foe' : 'my'; if (F[a + 'Ref'] || F[a + 'LS']) { F[a + 'Ref'] = 0; F[a + 'LS'] = 0; (out.fx = out.fx || []).push({side: 'field', kind: 'screen', txt: 'Brick Break breaks the screens'}); } }
  };
  const endTurn = (x, j, out) => {
    turn++;
    const sides = [['me', x.k, myTypes(x), meInput(x, t).ability, () => myHP[x.k], v => { myHP[x.k] = v; }, maxAt(x, lvAt(x)), label(x.m), used.me[x.k] ? '' : meInput(x, t).item || ''],
      ['foe', j, foeTypes(j), t.m[j].a, () => foeHP[j], v => { foeHP[j] = v; }, foeMax(j), t.m[j].s, used.foe[j] ? '' : t.m[j].i || '']];
    for (const [side, id, ty, ab, get, set, mx, name, item] of sides) {
      let h = get(); if (!h || h[1] <= 0) continue;
      const chip = (fr, why) => { const v = Math.max(1, Math.floor(mx * fr)); h = sub(h, v, v); (out.eot = out.eot || []).push({side, txt: `${name} −${v} (${why})`}); };
      const heal = (fr, why) => { const v = Math.max(1, Math.floor(mx * fr)); h = h.map(q => q > 0 ? Math.min(mx, q + v) : q); (out.eot = out.eot || []).push({side, txt: `${name} +${v} (${why})`}); };
      if (F.weather === 'Sand' && !ty.some(q => ['Rock', 'Ground', 'Steel'].includes(q))) chip(1 / 16, 'sandstorm');
      if (F.weather === 'Hail' && !ty.includes('Ice')) chip(1 / 16, 'hail');
      if (F.weather === 'Rain' && ab === 'Rain Dish') heal(1 / 16, 'Rain Dish');
      if (/Leftovers/.test(item)) heal(1 / 16, 'Leftovers');
      const st2 = S[side][id];
      if (st2 === 'brn') chip(1 / 8, 'burn'); if (st2 === 'psn') chip(1 / 8, 'poison');
      if (st2 === 'tox') { chip((tox[side][id] || 1) / 16, 'toxic'); tox[side][id] = (tox[side][id] || 1) + 1; }
      if (st2 === 'slp' && --slp[side][id] <= 0) { S[side][id] = ''; (out.eot = out.eot || []).push({side, txt: `${name} wakes up${side === 'foe' ? ' (worst case)' : ''}`}); }
      if (ab === 'Speed Boost') boost(side, id, {spe: 1}, `${name}'s Speed Boost`, '', out);
      set(berries(side, id, h, mx, item, name, out));
    }
    if (F.wt > 0 && F.wt < 99 && --F.wt === 0) { (out.eot = out.eot || []).push({side: 'field', txt: `${F.weather === 'Sand' ? 'Sandstorm' : F.weather} ends`}); F.weather = f0.weather || ''; }
    for (const k of ['myRef', 'myLS', 'foeRef', 'foeLS']) if (F[k] > 0 && --F[k] === 0) (out.eot = out.eot || []).push({side: 'field', txt: `${k.startsWith('my') ? 'Your' : 'Their'} ${k.endsWith('Ref') ? 'Reflect' : 'Light Screen'} ends`});
  };
  // a foe step is that turn's foe move for ONE move step next to it: the one before it, or the one after it when it was added at a stage
  const pairOf = {};
  steps.forEach((s, i) => {
    if (s.kind !== 'foe') return;
    const k = (stepMon(s) || {}).k;
    for (const q of s.pair === 'next' ? [i + 1, i - 1] : [i - 1, i + 1]) {
      const o = steps[q];
      if (o && o.kind === 'move' && o.foe === s.foe && (stepMon(o) || {}).k === k && pairOf[q] == null) { pairOf[q] = i; pairOf[i] = q; break; }
    }
  });
  // status set in the calc before the plan (or on the mon in your save) carries into the plan; boosts set there stay a live layer on top
  const seeded = {me: new Set(), foe: new Set()};
  const seed = (side, id, o) => {
    if (seeded[side].has(id)) return; seeded[side].add(id);
    if (o.status && S[side][id] == null) { S[side][id] = o.status; if (o.status === 'tox') tox[side][id] = 1; if (o.status === 'slp') slp[side][id] = side === 'me' ? 4 : 1; }
  };
  const applyOv = (s, x, j) => {
    if (!s.ov) return;
    const a = s.ov.me || {}, b2 = s.ov.foe || {}, fo = s.ov.field || null;
    if (a.hp != null) myHP[x.k] = [a.hp, a.hp]; if (b2.hp != null) foeHP[j] = [b2.hp, b2.hp];
    if (a.b) B.me[x.k] = {b: Object.assign({}, a.b), src: Object.fromEntries(Object.entries(a.b).map(([k, v]) => [k, [`set to ${v > 0 ? '+' : ''}${v} in the calc at this step`]]))};
    if (b2.b) B.foe[j] = {b: Object.assign({}, b2.b), src: Object.fromEntries(Object.entries(b2.b).map(([k, v]) => [k, [`set to ${v > 0 ? '+' : ''}${v} in the calc at this step`]]))};
    if (a.st != null) S.me[x.k] = a.st || ''; if (b2.st != null) S.foe[j] = b2.st || '';
    if (fo) { if (fo.weather != null) { F.weather = fo.weather; F.wt = fo.weather ? 5 : 0; } for (const k of ['myRef', 'myLS', 'foeRef', 'foeLS']) if (fo[k] != null) F[k] = fo[k] ? 5 : 0; }
  };
  const BOOM = n => /^(Explosion|Self-Destruct|Selfdestruct)$/.test(n);
  // their worst damaging pick; an Explosion they might use counts once (if they used it, they'd be gone)
  const boomed = {};
  const worstOf = (picks, j) => { const d = picks.filter(p => !p.z.status && !p.z.err && !(boomed[j] && BOOM(L.fixMove(p.z.name)))).sort((a, b) => b.z.hi - a.z.hi)[0];
    if (d && picks.length > 1 && BOOM(L.fixMove(d.z.name))) boomed[j] = true; return d; };
  // [least, most] HP the target really lost, from the HP it had before the hit
  const lost = (h, z) => [Math.max(0, Math.min(z.lo, h[0])), Math.max(0, Math.min(z.hi, h[1]))];
  // gain lo to the low end, hi to the high end (worst case for you on your side; for them the high end is the worst case for you)
  const healR = (h, lo, hi, mx) => [h[0] > 0 ? Math.min(mx, h[0] + lo) : h[0], h[1] > 0 ? Math.min(mx, h[1] + hi) : h[1]];
  // what a hit does besides the damage: drain (Liquid Ooze turns it round), recoil (not with Rock Head), Volt/Water Absorb.
  // side = who attacked; h0 = target HP before the hit; sure = the move really used (not a worst-case guess)
  const afterHit = (side, z, x, j, h0, out, sure, mxMe, mxFoe) => {
    if (!z || z.err || z.status) return;
    const me = side === 'me', n = L.fixMove(z.name), tSide = me ? 'foe' : 'me';
    const uAb = me ? meInput(x, t).ability : t.m[j].a, tAb = me ? t.m[j].a : meInput(x, t).ability;
    const uName = me ? label(x.m) : t.m[j].s, tName = me ? t.m[j].s : label(x.m), mxU = me ? mxMe : mxFoe, mxT = me ? mxFoe : mxMe;
    const get = sd => sd === 'me' ? myHP[x.k] : foeHP[j], put = (sd, v) => { if (sd === 'me') myHP[x.k] = v; else foeHP[j] = v; };
    if ((tAb === 'Volt Absorb' && z.type === 'Electric') || (tAb === 'Water Absorb' && z.type === 'Water')) {
      const h = get(tSide); if (sure && h && h[1] > 0 && h[0] < mxT) { const v = Math.max(1, Math.floor(mxT / 4)); put(tSide, healR(h, v, v, mxT)); out.fx.push({side: tSide, kind: 'heal', txt: `${tName}'s ${tAb}: no damage, +${v} HP`}); }
      return;
    }
    if (!(z.hi > 0) || !h0) return;
    const d = lost(h0, z), u = get(side); if (!u || d[1] <= 0) return;
    if (DRAIN.includes(n)) {
      const lo = d[0] > 0 ? Math.max(1, Math.floor(d[0] / 2)) : 0, hi = Math.max(1, Math.floor(d[1] / 2));
      if (tAb === 'Liquid Ooze') { if (me || sure) { put(side, [Math.max(0, u[0] - hi), Math.max(0, u[1] - lo)]); out.fx.push({side, kind: 'recoil', txt: `${tName}'s Liquid Ooze: ${uName} −${lo === hi ? hi : lo + '–' + hi}`}); } }
      else { const nv = healR(u, lo, hi, mxU); put(side, nv); if (nv[0] !== u[0] || nv[1] !== u[1]) out.fx.push({side, kind: 'heal', txt: `${me ? '' : uName + ' '}drains +${lo === hi ? hi : lo + '–' + hi}${me ? '' : ' (worst case)'}`}); }
    }
    if (RECOIL[n] && uAb !== 'Rock Head' && (me || sure)) {
      const lo = d[0] > 0 ? Math.max(1, Math.floor(d[0] * RECOIL[n])) : 0, hi = Math.max(1, Math.floor(d[1] * RECOIL[n]));
      put(side, [Math.max(0, u[0] - hi), Math.max(0, u[1] - lo)]); out.fx.push({side, kind: 'recoil', txt: `${me ? '' : uName + ' '}recoil −${lo === hi ? hi : lo + '–' + hi}`});
    }
  };
  const pend = {};
  // one step's end state (fields already set by a paired turn are kept)
  const finish = (out, x, j, hx, hf) => {
    const dn = out.fx.find(e => e.kind === 'boost' && e.side === 'me' && /−/.test(e.txt)); if (dn) out.newDrop = {b: {}, mv: dn.why || '', sure: !/likely/.test(dn.why || ''), txt: dn.txt};
    // Secret Power's 30% effect (on Route 113's ash it cuts your accuracy, so your next moves can miss)
    const spz = out.foeMv && out.foeMv.sp ? out.foeMv : (out.picks || []).map(p => p.z).find(z => z && z.sp);
    if (spz && !out.foeDown && !out.meDown && !out.noReply) out.fx.push({side: 'me', kind: 'warn', txt: `30% risk: ${{acc: 'your accuracy −1, your moves start to miss', par: 'you get paralysed', fl: 'you flinch'}[spz.sp.k]}`, why: `${t.m[j].s}'s Secret Power`});
    out.berries = out.fx.filter(e => e.kind === 'berry').map(e => e.txt).concat((out.eot || []).filter(e => /Berry/.test(e.txt)).map(e => e.txt));
    if (!out.berries.length) delete out.berries;
    if (!out.hf1) { out.hf1 = foeHP[j] || hf; award(out, j); }
    if (!out.hx1) out.hx1 = myHP[x.k] || hx;
    if (!out.meB1) { out.meB1 = snapB('me', x.k); out.foeB1 = snapB('foe', j); out.myS1 = S.me[x.k]; out.foeS1 = S.foe[j]; out.field1 = Object.assign({}, F); }
    // KO risk: your mon can go down on this step (worst case)
    if (out.hx0 && out.hx1 && out.hx0[0] > 0 && out.hx1[0] <= 0) out.myRisk = true;
  };
  const res = steps.map((s, si) => {
    if (pend[si]) { const o = pend[si]; delete pend[si]; return o; }
    const x = s.me || s.mk ? stepMon(s) : null, j = s.foe != null && t.m[s.foe] ? s.foe : null;
    if (!x || j == null) return null;
    const out = {x, m: t.m[j], cap, fx: [], eot: []};
    // who's coming in: their mon on first sight (or after the last one fainted), yours on a switch or the lead
    const newFoe = !seen.has(j); if (newFoe) { seen.add(j); if (prev && prev.j !== j) delete B.foe[prev.j]; }
    const meIn = !prev || prev.x.k !== x.k;
    const prevUp = prev && prev.x.k !== x.k && (myHP[prev.x.k] || [1, 1])[1] > 0;
    if (newFoe) {
      enterFoe(j, prevUp && s.kind ? prev.x : x, out);
      // the mon on the field when it comes in has faced it: it shares the exp
      if (prev && (myHP[prev.x.k] || [1, 1])[1] > 0) meet(prev.x, j);
    }
    seed('me', x.k, meInput(x, t)); seed('foe', j, foeInput(t.m[j], t, j));
    if (meIn && prev && prev.x.k !== x.k) { delete B.me[prev.x.k]; }
    // your mon's entry (lead, switch-in or replacement): Intimidate etc. land before anything hits this turn
    if (meIn) enterMe(x, j, out);
    if (!s.kind) { prev = {x, j}; meet(x, j); return null; }
    applyOv(s, x, j);
    let hx = myHP[x.k] || startMe(x), hf = foeHP[j] || startFoe(j);
    Object.assign(out, {hx0: hx, hf0: hf, foeDown: hf[1] <= 0, meDown: hx[1] <= 0, lv: lvAt(x), gone0: {me: used.me[x.k] || '', foe: used.foe[j] || ''},
      meB0: snapB('me', x.k), foeB0: snapB('foe', j), myS0: S.me[x.k], foeS0: S.foe[j], field0: Object.assign({}, F), ov: s.ov || null, turn: turn + 1});
    // older names the calc and popups read
    out.drops = out.meB0 ? {b: out.meB0.b, why: [...new Set(Object.values(out.meB0.src).flat())]} : null; out.manB0 = null; out.foeB0b = out.foeB0 ? out.foeB0.b : null;
    if (!out.meDown) meet(x, j);
    if (out.foeDown || out.meDown) { out.hx1 = hx; out.hf1 = hf; prev = {x, j}; return out; }
    let r; try { r = runAt(x, hx, j, hf); } catch (e) { return null; }
    out.r = r; const tgt = aiTarget(x, t), mxMe = r.me.maxHP(), mxFoe = r.foe.maxHP();
    const myIt = () => used.me[x.k] ? '' : meInput(x, t).item || '', foeIt = () => used.foe[j] ? '' : t.m[j].i || '';
    const hitMe = (z, o) => { if (z && !z.status && !z.err && z.hi > 0) { myHP[x.k] = sub(myHP[x.k] || hx, z.lo, z.hi); myHP[x.k] = berries('me', x.k, myHP[x.k], mxMe, myIt(), label(x.m), o); } };
    const hitFoe = (z, o) => { if (z && !z.status && !z.err && z.hi > 0) { foeHP[j] = sub(foeHP[j] || hf, z.lo, z.hi); foeHP[j] = berries('foe', j, foeHP[j], mxFoe, foeIt(), t.m[j].s, o); } };
    myHP[x.k] = hx; foeHP[j] = hf;
    // the AI's picks against the mon on the field (the one leaving, on a switch): the worst damaging one lands on the mon coming in
    const switchHit = (o, from) => {
      const ph = myHP[from.k] || startMe(from); let pr; try { pr = runAt(from, ph, j, foeHP[j]); } catch (e) { pr = null; }
      const pp = pr ? L.aiPicks(pr.theirs, aiTarget(from, t), t.ai) : [];
      const picks = pp.map(p => ({why: p.why, p: p.p, z: r.theirs.find(z => z.name === p.z.name), zOut: p.z})).filter(p => p.z);
      const worst = worstOf(picks, j);
      if (worst) foeHit(worst.z, o, picks.length === 1);
      if (!worst && picks.length === 1) moveFx('foe', picks[0].z, x, j, 0, o, true);
      else if (worst && picks.length === 2) moveFx('foe', worst.z, x, j, worst.z.hi, o, false);
      return {picks, worst, vsMaybeDown: ph[0] <= 0};
    };
    // their move as it lands on your mon (sure = the move they really use, not a worst-case guess)
    const foeHit = (z, o, sure) => {
      if (!z) return; acted.foe = turn; const h0 = myHP[x.k]; hitMe(z, o); if (sure) moveFx('foe', z, x, j, z.hi, o, true);
      afterHit('foe', z, x, j, h0, o, sure, mxMe, mxFoe);
      const n = L.fixMove(z.name); if (sure && BOOM(n)) { foeHP[j] = [0, 0]; o.fx.push({side: 'foe', kind: 'ko', txt: `${t.m[j].s} faints (${n})`}); }
    };
    // your move
    const myMove = (mine, o) => {
      if (!mine || S.me[x.k] === 'slp') return;
      acted.me = turn;
      const n = L.fixMove(mine.name), dmg = !mine.status && !mine.err, h0 = foeHP[j];
      if (dmg) hitFoe(mine, o);
      moveFx('me', mine, x, j, dmg ? mine.lo : 0, o, true);
      const hl = HEAL_MV[n]; if (hl) { const v = Math.floor(mxMe * hl); myHP[x.k] = myHP[x.k].map(q => q > 0 ? Math.min(mxMe, q + v) : q); o.fx.push({side: 'me', kind: 'heal', txt: `${n} +${v} HP`}); }
      if (n === 'Rest') { myHP[x.k] = [mxMe, mxMe]; o.fx.push({side: 'me', kind: 'heal', txt: 'Rest: full HP, asleep 2 turns'}); restSleep('me', x.k, meInput(x, t).item || '', o); }
      afterHit('me', mine, x, j, h0, o, true, mxMe, mxFoe);
      if (BOOM(n)) { myHP[x.k] = [0, 0]; o.fx.push({side: 'me', kind: 'ko', txt: `${label(x.m)} faints (${n})`}); }
    };
    // no switch step, but your last mon is still up: switching still costs the turn and the mon coming in takes the hit
    if (s.kind !== 'switch' && prevUp) {
      const sh = switchHit(out, prev.x);
      out.implied = {txt: `No switch step: ${label(x.m)} comes in on ${label(prev.x.m)}${sh.worst ? ` and takes ${t.m[j].s}'s ${sh.worst.z.name}` : ''}. Counted here.`, z: sh.worst ? sh.worst.z : null};
      endTurn(x, j, out);
      hx = myHP[x.k]; hf = foeHP[j];
      if (hx[1] <= 0 || hf[1] <= 0) { out.meDown = hx[1] <= 0; out.foeDown = hf[1] <= 0; finish(out, x, j, hx, hf); prev = {x, j}; return out; }
      try { r = runAt(x, hx, j, hf); } catch (e) { return null; } out.r = r;
    }
    const foeAsleep = S.foe[j] === 'slp', meAsleep = S.me[x.k] === 'slp';
    if (pairOf[si] != null) {
      // a paired turn (your move + their move): whoever is faster goes first (priority first; a speed tie counts as them first)
      const p = pairOf[si], sP = steps[p], sM = s.kind === 'move' ? s : sP, sX = s.kind === 'foe' ? s : sP;
      const oP = {x, m: t.m[j], cap, fx: [], eot: [], paired: true, r};
      const outM = s.kind === 'move' ? out : oP, outX = s.kind === 'foe' ? out : oP; out.paired = true;
      const mine = r.mine.find(z => L.sameMove(z.name, sM.mv)), z = r.theirs.find(q => L.sameMove(q.name, sX.mv));
      Object.assign(outM, {mine, manual: true, picks: []}); outX.foeMv = z;
      const myPr = mine ? mine.prio || 0 : 0, thPr = z ? z.prio || 0 : 0, first = r.sMe > r.sFoe ? 'me' : r.sMe < r.sFoe ? 'them' : 'tie';
      const meFirst = myPr > thPr || (myPr === thPr && first === 'me');
      Object.assign(outM, {first, meFirst, prioThem: thPr > myPr}); outX.meFirst = meFirst;
      if (meAsleep) outM.meAsleep = true; if (foeAsleep) outX.asleep = 'foe';
      const snap0 = o => Object.assign(o, {hx0: myHP[x.k], hf0: foeHP[j], lv: lvAt(x), gone0: {me: used.me[x.k] || '', foe: used.foe[j] || ''}, meB0: snapB('me', x.k), foeB0: snapB('foe', j),
        myS0: S.me[x.k], foeS0: S.foe[j], field0: Object.assign({}, F), turn: turn + 1, foeDown: foeHP[j][1] <= 0, meDown: myHP[x.k][1] <= 0});
      const snap1 = o => { o.hf1 = foeHP[j]; award(o, j); o.hx1 = myHP[x.k]; o.meB1 = snapB('me', x.k); o.foeB1 = snapB('foe', j); o.myS1 = S.me[x.k]; o.foeS1 = S.foe[j]; o.field1 = Object.assign({}, F); };
      const order = meFirst ? [['me', outM, sM], ['foe', outX, sX]] : [['foe', outX, sX], ['me', outM, sM]];
      order.forEach(([who, o, so], n) => {
        if (n === 1 || o !== out) { if (so !== s) applyOv(so, x, j); snap0(o); o.ov = so.ov || null; }
        if (who === 'foe') { if (foeHP[j][1] <= 0) o.foeDown = true; else if (myHP[x.k][1] <= 0) o.meDown = true; else if (!foeAsleep) foeHit(z, o, true); }
        else { if (myHP[x.k][1] <= 0) o.meDown = true; else if (foeHP[j][1] <= 0) o.foeDown = true; else myMove(mine, o); }
        if (n === 1) { if (myHP[x.k][1] > 0 && foeHP[j][1] > 0) endTurn(x, j, o); else turn++; }
        snap1(o);
      });
      if (hx[0] > 0 && myHP[x.k][0] <= 0) outM.myRisk = true;
      finish(oP, x, j, hx, hf); pend[p] = oP;
    } else if (s.kind === 'foe') {
      const z = r.theirs.find(q => L.sameMove(q.name, s.mv)); out.foeMv = z;
      if (foeAsleep) out.asleep = 'foe'; else foeHit(z, out, true);
      endTurn(x, j, out);
    } else if (s.kind === 'switch') {
      const ph = prev ? (myHP[prev.x.k] || startMe(prev.x)) : null;
      // free only when your last mon went down (or Shift mode after their KO); otherwise the incoming mon takes the hit the AI aimed at the one leaving
      const shift = typeof solveOpts === 'function' && solveOpts().shift;
      const foeJustDown = prev && prev.j !== j && foeHP[prev.j] && foeHP[prev.j][1] <= 0;
      out.free = !prev || ph[1] <= 0 || (shift && foeJustDown);
      if (!out.free && prev.x.k !== x.k) {
        out.vs = prev.x;
        if (foeAsleep) { out.asleep = 'foe'; out.picks = []; }
        else { const sh = switchHit(out, prev.x); out.picks = sh.picks; out.vsMaybeDown = sh.vsMaybeDown; if (sh.worst) out.took = sh.worst.z; }
      } else out.picks = [];
      endTurn(x, j, out);
    } else {
      const mine = r.mine.find(z => L.sameMove(z.name, s.mv));
      out.manual = false;
      out.mine = mine; out.picks = foeAsleep ? [] : L.aiPicks(r.theirs, tgt, t.ai); if (foeAsleep) out.asleep = 'foe';
      if (meAsleep) out.meAsleep = true;
      const dmg = mine && !mine.status && !mine.err && !meAsleep;
      out.first = r.sMe > r.sFoe ? 'me' : r.sMe < r.sFoe ? 'them' : 'tie';
      const myPr = mine ? mine.prio || 0 : 0, thPr = Math.max(0, ...out.picks.map(p => p.z.prio || 0));
      const meFirst = myPr > thPr || (myPr === thPr && out.first === 'me');
      out.meFirst = meFirst; out.prioThem = thPr > myPr;
      const iKO = dmg && mine.lo >= hf[1];
      const theyKO = !meFirst && out.picks.length && out.picks.every(p => p.why === 'kill' && p.p === 1 && p.z.lo >= hx[1]);
      const protect = mine && /^(Protect|Detect)$/.test(L.fixMove(mine.name));
      const worst = (meFirst && iKO) || theyKO ? null : worstOf(out.picks, j);
      const theirsGo = () => {
        if (protect || !worst && !out.picks.length) return;
        const one = out.picks.length === 1 ? out.picks[0].z : null;
        if (worst) foeHit(worst.z, out, one === worst.z);
        acted.foe = turn; if (one && one !== (worst && worst.z)) moveFx('foe', one, x, j, 0, out, true);
        else if (!one && out.picks.length === 2 && worst) moveFx('foe', worst.z, x, j, worst.z.hi, out, false);
      };
      if (meFirst && iKO) { myMove(mine, out); foeHP[j] = [0, 0]; out.noReply = true; }
      else if (theyKO) { myHP[x.k] = [0, 0]; out.noMove = true; }
      else if (meFirst) { myMove(mine, out); if (foeHP[j][1] > 0 && myHP[x.k][1] > 0) theirsGo(); if (dmg && mine.hi >= hf[0]) out.mayKO = true; }
      else { theirsGo(); const h2 = myHP[x.k]; if (h2[1] > 0 && foeHP[j][1] > 0) { if (h2[0] <= 0) out.myRisk = true; myMove(mine, out); } }
      out.took = worst && !out.noReply && !out.noMove && !protect ? worst.z : null;
      if (!out.noReply && !out.noMove) endTurn(x, j, out); else turn++;
    }
    finish(out, x, j, hx, hf);
    prev = {x, j}; return out;
  });
  res.cap = cap; res.lvEnd = {}; for (const [k, v] of Object.entries(lvS)) res.lvEnd[k] = v.lv;
  res.endK = prev ? prev.x.k : null; res.endJ = prev ? prev.j : null; res.seen = seen;
  res.endB = prev && B.me[prev.x.k] && Object.keys(B.me[prev.x.k].b).length ? {k: prev.x.k, j: prev.j, b: Object.assign({}, B.me[prev.x.k].b), why: [...new Set(Object.values(B.me[prev.x.k].src).flat())], src: B.me[prev.x.k].src} : null;
  res.endFoeB = prev && B.foe[prev.j] ? snapB('foe', prev.j) : null; res.endS = {me: Object.assign({}, S.me), foe: Object.assign({}, S.foe)}; res.endF = Object.assign({}, F);
  res.myHP = myHP; res.foeHP = foeHP; res.usedMe = used.me; res.usedFoe = used.foe; res.B = B;
  return res;
}
const ST_NAME = {par: 'paralysed', brn: 'burned', psn: 'poisoned', tox: 'badly poisoned', slp: 'asleep', frz: 'frozen'};
// ---- the calc at a stage of the plan: tap a step and the calc shows the fight exactly as it stands before that step
// (HP worst case, berries, drops, boosts, status). Changes you make there are saved on that step and flow through the rest.
const stepSig = s => JSON.stringify([s.kind, s.me, s.mk, s.foe, s.mv, s.txt]);
function calcStage(c) {
  if (!c || !c.at) return null;
  const p = st.plans[c.t.n]; if (!p || !p.steps) { c.at = null; return null; }
  let i = c.at.i;
  if (!p.steps[i] || stepSig(p.steps[i]) !== c.at.sig) { i = p.steps.findIndex(q => stepSig(q) === c.at.sig); if (i < 0) { c.at = null; return null; } c.at.i = i; }
  if (!p.steps[i].kind) { c.at = null; return null; }
  // another of your mons picked at this step: simulated as if it came in here, never saved until you add its move
  const pk = c.at.peek && stepMon(c.at.peek) ? c.at.peek : null, all = pk ? [...p.steps.slice(0, i), pk, ...p.steps.slice(i)] : p.steps, s = all[i];
  const sim = simPlan(c.t, all), inf = sim[i]; if (!inf) { if (pk) { delete c.at.peek; return calcStage(c); } c.at = null; return null; }
  const down = new Set(); for (let q = 0; q < i; q++) if (sim[q] && sim[q].hf1 && sim[q].hf1[1] <= 0 && p.steps[q].foe != null) down.add(p.steps[q].foe);
  const kinds = p.steps.map((q, n) => q.kind ? n : -1).filter(n => n >= 0);
  return {i, s, inf, p, down, peek: pk, n: kinds.indexOf(i) + 1, of: kinds.length, prev: kinds[kinds.indexOf(i) - 1], next: kinds[kinds.indexOf(i) + 1]};
}
// redraw with the tapped plan step held where it is on screen, so you can tap from step to step
function keepStep(sel, draw) {
  const at = () => { const e = $('#cplan ' + sel); return e ? e.getBoundingClientRect().top : null; };
  const pn = $('#sheetPn'), y0 = at(), s0 = pn.scrollTop; draw(); pn.scrollTop = s0;
  if (y0 == null) return;
  // iPad: the plan scrolls on its own; phone: it's part of the sheet
  for (const el of [$('#cplan'), pn]) { const y1 = at(); if (y1 != null && Math.abs(y1 - y0) > 0.5) el.scrollTop += y1 - y0; }
}
function enterStage(t, i, keep) {
  const p = st.plans[t.n], s = p && p.steps[i]; if (!s || !s.kind) return false;
  const y = stepMon(s); if (!y || s.foe == null) return false;
  if (!mem.calc || mem.calc.t !== t) openCalc(s.foe, y.k, t);
  const c = mem.calc; if (!c) return false;
  c.at = {i, sig: stepSig(s)}; c.k = y.k; c.j = s.foe; c.lvAt = null; c.noPlanHP = false; st.active = y.k;
  if (keep) { keepStep(`[data-sx="${i}"]`, drawCalc); return true; }
  drawCalc(); const pn = $('#sheetPn'); if (pn) pn.scrollTop = 0; return true;
}
// the object a calc edit writes to: the step's own override at a stage, the live fight state otherwise
function calcEdit(t, c, side) {
  const stg = calcStage(c);
  if (!stg) return {o: sideState(t, side, side === 'me' ? calcMe().k : c.j), save: () => touchState()};
  const s = stg.peek || stg.p.steps[stg.i]; s.ov = s.ov || {}; const o = s.ov[side] || (s.ov[side] = {});
  if (stg.peek) return {o, stg, save: () => {}}; // kept with the look, saved if you add a move
  return {o, stg, save: () => { savePlanObj(t, stg.p); c.at.sig = stepSig(stg.p.steps[stg.i]); }};
}
// their mon is down at the end of the plan (worst case for you still KOs it): who the AI sends in next
function planNextFoe(t, j) {
  const steps = ((st.plans[t.n] || {}).steps || []).filter(s => s.kind || s.txt || s.me || s.foe != null); if (!steps.length) return null;
  const sim = simPlan(t, steps); if (!sim.foeHP[j] || sim.foeHP[j][1] > 0) return null;
  const down = new Set(Object.entries(sim.foeHP).filter(([, h]) => h[1] <= 0).map(([q]) => +q)); (st.fainted[t.n] || []).forEach(q => down.add(q));
  const y = sim.endK ? alive().find(z => z.k === sim.endK) : null, f = fieldOf(t);
  const nx = t.m.length > 1 ? L.nextMon(t.m, down, j, y ? {species: calcName(y.m.species), ability: y.m.ability} : {}, (sim.endF || {}).weather || f.weather) : null;
  return nx && !down.has(nx.idx) ? nx.idx : null;
}
// the plan's state for a matchup: at a tapped step (before it), or where the plan ends
function planView(t, x, j, stg) {
  if (stg) { const inf = stg.inf; return {my: inf.hx0, foe: inf.hf0, myGone: inf.gone0.me, foeGone: inf.gone0.foe, meB: inf.meB0, foeB: inf.foeB0, myS: inf.myS0, foeS: inf.foeS0, field: inf.field0, step: true, lv: inf.lv, down: stg.down}; }
  const steps = ((st.plans[t.n] || {}).steps || []).filter(s => s.kind || s.txt || s.me || s.foe != null);
  const sim = steps.length ? simPlan(t, steps) : null, v = {};
  if (sim) {
    Object.assign(v, {my: sim.myHP[x.k] || null, foe: sim.foeHP[j] || null, myGone: sim.usedMe[x.k] || '', foeGone: sim.usedFoe[j] || '', myS: sim.endS.me[x.k], foeS: sim.endS.foe[j], field: sim.endF,
      lv: sim.lvEnd[x.k] || null, down: new Set(Object.entries(sim.foeHP).filter(([, h]) => h[1] <= 0).map(([q]) => +q))});
    if (sim.endK === x.k && sim.B.me[x.k]) v.meB = JSON.parse(JSON.stringify(sim.B.me[x.k]));
    if (sim.endJ === j && sim.B.foe[j]) v.foeB = JSON.parse(JSON.stringify(sim.B.foe[j]));
  }
  // a foe that hasn't come out yet: its Intimidate hits whoever is in when it arrives
  const ab = x.m.ability;
  if (t.m[j] && t.m[j].a === 'Intimidate' && !(sim && sim.seen.has(j)) && (!sim || sim.endK === x.k) && !['Clear Body', 'White Smoke', 'Hyper Cutter'].includes(ab)) {
    v.meB = v.meB || {b: {}, src: {}}; v.meB.b.atk = Math.max(-6, (v.meB.b.atk || 0) - 1); (v.meB.src.atk = v.meB.src.atk || []).push(`−1 ${t.m[j].s}'s Intimidate when it comes in`);
  }
  if (!sim && meInput(x, t).ability === 'Intimidate' && !['Clear Body', 'White Smoke', 'Hyper Cutter'].includes(t.m[j].a)) { v.foeB = {b: {atk: -1}, src: {atk: [`−1 ${label(x.m)}'s Intimidate when it comes in`]}}; }
  return v;
}
// where the plan leaves this matchup: HP worst case for you (your min rolls on them, their max rolls on you), berries used, stat drops
function planState(t, x, j, at) {
  if (at && at.k === x.k && at.j === j && at.hx) return {my: at.hx, foe: at.hf, myGone: at.gone && at.gone.me, foeGone: at.gone && at.gone.foe, drops: at.drops || null, step: true};
  const steps = ((st.plans[t.n] || {}).steps || []).filter(s => s.kind || s.txt || s.me || s.foe != null);
  if (!steps.length) return {drops: planDrops(t, x, j, null)};
  const sim = simPlan(t, steps);
  return {my: sim.myHP[x.k] || null, foe: sim.foeHP[j] || null, myGone: sim.usedMe[x.k] || '', foeGone: sim.usedFoe[j] || '', drops: planDrops(t, x, j, null, sim)};
}
// the stat drops the plan has on this mon right now (end of the plan, or the step you opened), plus Intimidate from a foe that hasn't come out yet
function planDrops(t, x, j, at, sim0) {
  if (at && at.k === x.k && at.j === j) return at.drops || null;
  const steps = ((st.plans[t.n] || {}).steps || []).filter(s => s.kind || s.txt || s.me || s.foe != null);
  const sim = sim0 || (steps.length ? simPlan(t, steps) : null);
  if (sim && sim.endK && sim.endK !== x.k) return null;
  let d = sim && sim.endB ? {b: sim.endB.b, why: sim.endB.why} : null;
  const ab = x.m.ability;
  if (t.m[j] && t.m[j].a === 'Intimidate' && !(sim && sim.seen.has(j)) && !['Clear Body', 'White Smoke', 'Hyper Cutter'].includes(ab)) {
    d = d ? {b: addB(d.b, {atk: -1}), why: d.why.concat(`${t.m[j].s}'s Intimidate`)} : {b: {atk: -1}, why: [`${t.m[j].s}'s Intimidate`]};
  }
  return d;
}
function pickTxt(p) {
  const z = p.z; if (!z) return '';
  const k = !z.status && !z.err && z.kills > 0 ? 'k' : !z.status && !z.err && z.critKills > 0 ? 'c' : '';
  const why = p.why === 'kill' ? (p.p >= 1 ? 'sees kill' : `sees kill ${Math.round(p.p * 100)}%`) : p.why === 'best' ? 'top damage' : p.why === 'maybe' ? 'may roll top' : p.why === 'random' ? 'random AI' : '';
  const dmg = z.status || z.err ? (z.reactive ? 'reactive' : 'status') : `${pctR(z)}${k === 'k' ? ` · kills${z.kills === z.n ? '' : ' ' + killTxt(z)}` : k === 'c' ? ' · crit kills' : ''}`;
  return `<span class="tho ${k}"><span class="tn">${esc(shortMv(z.name))}</span> ${dmg}${why ? `<span class="why">${why}</span>` : ''}</span>`;
}
// tap a step: a popup with every number behind it, and prev/next to check the plan through
function stepPop(i) {
  const t = mem.calc ? mem.calc.t : D.trainers[st.ti], p = st.plans[t.n]; if (!p) return;
  const steps = p.steps, idx = steps.map((s, k) => s.kind ? k : -1).filter(k => k >= 0);
  if (!steps[i] || !steps[i].kind) return;
  const sim = simPlan(t, steps), s = steps[i], inf = sim[i], pos = idx.indexOf(i);
  mem.spop = i; mem.monPeek = false;
  const nav = `<div class="spnav"><button class="btn sm" data-spgo="${pos > 0 ? idx[pos - 1] : ''}" ${pos > 0 ? '' : 'disabled'}>‹ Prev</button><span class="mut">Step ${pos + 1} of ${idx.length}</span><button class="btn sm" data-spgo="${pos < idx.length - 1 ? idx[pos + 1] : ''}" ${pos < idx.length - 1 ? '' : 'disabled'}>Next ›</button></div>`;
  // no numbers for this step (a mon is already down, or one isn't picked): keep prev/next so it's not a dead end
  if (!inf || !inf.r) { const why = inf && inf.foeDown ? `${esc(t.m[s.foe].s)} is already down by this step in the plan.` : inf && inf.meDown ? `${esc(label(inf.x.m))} is already down by this step in the plan.` : 'Pick both mons for this step to see the numbers.'; openPeek(`Step ${pos + 1} of ${idx.length}`, `<div class="spop">${nav}${stepBody(t, s, inf)}<p class="mut sm">${why}</p></div>`); return; }
  const r = inf.r, me = r.me, fo = r.foe, f = fieldOf(t), who = label(inf.x.m), m = t.m[s.foe];
  const hr = h => h[0] === h[1] ? `${h[0]}` : `${h[0]}–${h[1]}`;
  const bar = (h0, h1, mx) => { const w = v => Math.max(0, Math.min(100, 100 * v / mx)); return `<div class="sphp"><i class="b" style="width:${w(h1[1])}%"></i><i class="a" style="width:${w(h1[0])}%"></i></div><div class="sphpt"><b>${hr(h1)}</b><span class="mut"> / ${mx} HP</span>${h0[0] !== h1[0] || h0[1] !== h1[1] ? `<span class="mut"> · was ${hr(h0)}</span>` : ''}</div>`; };
  const card = (side, p2, sp, h0, h1, spd, mvs) => `<div class="spm ${side}"><div class="spmh">${spr(sp, 40)}<div><b>${esc(side === 'you' ? who : p2.name)}</b><div class="mut sm2">Lv${p2.level} · ${esc(p2.nature || '')}</div></div></div>
    <div class="spmi">${esc(p2.ability || '—')}${p2.item ? ` · <span class="gi">◆ ${esc(p2.item)}</span>` : ''}</div>${bar(h0, h1, p2.maxHP())}
    <div class="spst">${['atk', 'def', 'spa', 'spd'].map((k, n) => `<span><i>${['Atk', 'Def', 'SpA', 'SpD'][n]}</i>${p2.stats[k]}</span>`).join('')}<span><i>Spe</i>${spd}</span></div></div>`;
  const tag = z => z.status || z.err ? '' : z.kills === z.n ? '<span class="kk">KILLS</span>' : z.kills ? `<span class="kk">kills ${killTxt(z)}</span>` : z.critKills ? `<span class="kc">crit kills ${killTxt(z, 1)}</span>` : (/(O|\d+)HKO/.exec(z.ko || '') ? `<span class="kn">${esc(koShort(z.ko))}</span>` : '');
  const mrow = (z, pill) => `<div class="smr"><div class="smr1">${mchip(shortMv(z.name))}<span class="grow"></span>${tag(z)}${pill || ''}</div>
    <div class="smr2">${z.status || z.err ? `<span class="mut">${z.err ? 'no calc' : z.reactive ? 'reactive' : 'status move'}</span>` : `<b>${z.lo}–${z.hi} HP</b><span class="dot">·</span>${pctR(z)}<span class="dot">·</span><span class="mut">crit ${z.clo}–${z.chi}</span>`}</div>${z.note ? `<div class="smr3">${esc(z.note)}</div>` : ''}</div>`;
  const pk = new Map((inf.picks || []).filter(q => q.z).map(q => [q.z.name, q]));
  const pill = q => !q ? '<span class="aip off">unlikely</span>' : `<span class="aip">${q.why === 'kill' ? (q.p >= 1 ? 'sees kill' : `sees kill ${Math.round(q.p * 100)}%`) : q.why === 'best' ? 'top damage' : q.why === 'maybe' ? 'may roll top' : q.why === 'random' ? 'random AI' : 'possible'}</span>`;
  const isMv = z => L.sameMove(z.name, s.mv);
  const title = s.kind === 'foe' ? `${esc(m.s)} uses ${esc(s.mv)} on ${esc(who)}` : s.kind === 'switch' ? `Switch to ${esc(who)} vs ${esc(m.s)}` : `${esc(who)} uses ${esc(s.mv)} on ${esc(m.s)}`;
  let h = `<div class="spop">${nav}
    <div class="sptitle">${title}</div>
    <div class="spvs">${card('you', me, inf.x.m.species, inf.hx0, inf.hx1, r.sMe)}${card('them', fo, m.s, inf.hf0, inf.hf1, r.sFoe)}</div>
    <div class="spspd ${r.sMe > r.sFoe ? 'f' : r.sMe < r.sFoe ? 's' : ''}">${r.sMe > r.sFoe ? 'You move first' : r.sMe < r.sFoe ? 'They move first' : 'Speed tie'} · ${r.sMe} vs ${r.sFoe}${f.weather ? ` · ${esc(f.weather)}` : ''}${t.d ? ' · doubles' : ''}</div>`;
  if (s.kind === 'move' && inf.mine) h += `<div class="sps"><h4>Your move</h4>${mrow(inf.mine, '')}${inf.noReply ? '<p class="spn good">You KO first, so they don\'t get to move.</p>' : ''}</div>`;
  const head = s.kind === 'foe' ? 'Their move' : s.kind === 'switch' ? (inf.free ? 'Free switch: nothing hits you coming in' : `What hits ${esc(who)} coming in`) : inf.manual ? 'Their moves (their move is its own step)' : 'Their reply';
  const sub = s.kind === 'switch' && inf.vs ? `<p class="spn">The AI picked its move against ${esc(label(inf.vs.m))}, before you switched.</p>` : '';
  const list = s.kind === 'foe' ? r.theirs.filter(isMv) : r.theirs;
  h += `<div class="sps"><h4>${head}</h4>${sub}${list.map(z => mrow(z, s.kind === 'foe' || inf.free || inf.manual ? '' : pill(pk.get(z.name)))).join('')}</div>`;
  if (s.kind === 'foe' && r.theirs.length > 1) h += `<details class="sps spo"><summary>Its other moves</summary>${r.theirs.filter(z => !isMv(z)).map(z => mrow(z, '')).join('')}</details>`;
  if (inf.xp) h += `<div class="sps"><h4>Exp</h4><div class="smr">${xpLine(inf.xp)}</div><p class="spn">Gym leader: everyone starts at Lv ${inf.cap}, 1 exp short of ${inf.cap + 1}. Exp from a KO is shared by the mons that faced it, and later steps use the new level.</p></div>`;
  h += `<p class="spn">Damage is worked out from the HP at the start of this step. The HP bars show what's left after it: dark = worst case (their max roll, your min roll), light = best case.</p>`;
  h += `<div class="spfoot"><button class="btn pri" data-spcalc="${i}">Open in calc</button></div></div>`;
  openPeek(`Battle plan`, h);
  $('#peekPn').scrollTop = 0;
}
function xpLine(xp) {
  const ups = xp.ups.map(u => u.unk ? `<span class="mut">${esc(u.name)}: growth rate unknown</span>`
    : u.to > u.from ? `<b class="lvu">${esc(u.name)} Lv ${u.from}→${u.to}</b>${u.evo ? `<span class="warn">evolves at ${u.evo.lv}</span>` : ''}${u.learn && u.learn.length ? `<span class="mut">learns ${u.learn.map(esc).join(', ')}</span>` : ''}`
    : `<span class="mut">${esc(u.name)} ${u.left.toLocaleString()} exp to Lv ${u.from + 1}</span>`).join('');
  return `<span class="xpl"><span class="xpg">${xp.sure ? '' : 'if it KOs: '}+${xp.each.toLocaleString()} exp${xp.n > 1 ? ` each (${xp.n} shared)` : ''}${xp.nShare ? ` · Exp Share +${xp.share.toLocaleString()}` : ''}</span>${ups}</span>`;
}
// one step of the plan as a turn card: who moves, what they use, and each target's HP bar (worst case) before → after
function hpBar(h0, h1, mx, worst) {
  if (!h0 || !h1 || !mx) return '';
  const p = v => Math.max(0, Math.min(100, 100 * v / mx)), w0 = h0[worst], w1 = h1[worst], o1 = h1[1 - worst];
  const col = p(w1) > 50 ? 'g' : p(w1) > 20 ? 'y' : 'r', lost = Math.max(0, p(w0) - p(w1)), gain = Math.max(0, p(w1) - p(w0));
  return `<div class="hpb"><i class="hb-${col}" style="width:${p(w1) - gain}%"></i>${gain ? `<i class="hb-gain" style="width:${gain}%"></i>` : ''}${lost ? `<i class="hb-lost" style="width:${lost}%"></i>` : ''}</div>`
    + `<span class="hpn">${w0}→<b class="${w1 <= 0 ? 'bad' : ''}">${w1 <= 0 ? 'KO' : w1}</b>${o1 !== w1 && w1 > 0 ? `<small> (${Math.min(o1, w1)}–${Math.max(o1, w1)})</small>` : ''}<small>/${mx}</small></span>`;
}
function stepBody(t, s, inf) {
  const m = s.foe != null ? t.m[s.foe] : null;
  const nm = inf ? label(inf.x.m) : (s.me || '?'), lvTag = inf && inf.cap && inf.lv > inf.cap ? ` <span class="lvt">Lv${inf.lv}</span>` : '';
  const kind = s.kind === 'foe' ? ['foe', 'Their move'] : s.kind === 'switch' ? ['sw', 'Switch'] : ['mv', 'Your move'];
  const order = inf && s.kind === 'move' && inf.r ? (inf.meFirst ? 'you first' : inf.prioThem ? 'they first (priority)' : inf.first === 'tie' ? 'speed tie' : 'they first') : '';
  let h = `<div class="tch"><span class="tck k-${kind[0]}">${kind[1]}</span><span class="tct">${s.kind === 'switch' && inf && inf.vs ? `${esc(label(inf.vs.m))} → ` : ''}<b>${esc(nm)}</b>${lvTag} <span class="mut">vs ${esc(m ? m.s : '?')}</span></span></div>`
    + (inf && (inf.turn || order) ? `<div class="tcs">${inf.turn ? `<span>Turn ${inf.turn}</span>` : ''}${order ? `<span>${order}</span>` : ''}${inf.myRisk ? `<span class="tcr">${inf.hx1 && inf.hx1[1] <= 0 ? 'Goes down' : 'KO risk'}</span>` : ''}</div>` : '');
  if (!inf) return h + (s.txt ? `<div class="nt">${esc(s.txt)}</div>` : '');
  if (inf.foeDown) return h + `<div class="tcw">${esc(m.s)} has already fainted by this step</div>`;
  if (inf.meDown) return h + `<div class="tcw">${esc(nm)} has fainted by this step (worst case)</div>`;
  const mxMe = inf.r ? inf.r.me.maxHP() : 0, mxFoe = inf.r ? inf.r.foe.maxHP() : 0;
  const barMe = () => hpBar(inf.hx0, inf.hx1, mxMe, 0), barFoe = () => hpBar(inf.hf0, inf.hf1, mxFoe, 1);
  const row = (who, sp, mv, extra, tgt, bar, cls) => `<div class="act ${cls}"><div class="aw">${spr(sp, 24)}<span><b>${esc(who)}</b> ${mv}${extra ? ` <span class="mut">${extra}</span>` : ''}</span></div><div class="at"><span class="atn">→ ${esc(tgt)}</span>${bar}</div></div>`;
  const alt = picks => picks.length > 1 ? `AI could also: ${picks.slice(1).map(p => shortMv(p.z.name)).join(', ')}` : '';
  const pk = (inf.picks || []).slice().sort((a, b) => (b.z.status ? -1 : b.z.hi) - (a.z.status ? -1 : a.z.hi));
  // lead with the move whose damage the plan applies (an Explosion already counted on an earlier turn drops back to 'could also')
  if (inf.took) { const ix = pk.findIndex(q => q.z === inf.took || q.z.name === inf.took.name); if (ix > 0) pk.unshift(pk.splice(ix, 1)[0]); }
  const theirMv = z => z ? `<span class="mvn them">${esc(shortMv(z.name))}</span>${!z.status && !z.err ? ` <span class="dm">${pctR(z)}</span>` : ''}` : '';
  let acts = [];
  if (s.kind === 'move') {
    const z = inf.mine;
    const mine = row(nm, inf.x.m.species, z ? `<span class="mvn you">${esc(shortMv(z.name))}</span>${!z.status && !z.err ? ` <span class="dm">${pctR(z)}</span>` : ''}` : esc(s.mv), inf.meAsleep ? 'asleep, can\'t move (worst case)' : inf.myRisk ? 'only if you survive their hit' : '', m.s, barFoe(), 'me');
    const theirs = inf.manual ? '' : inf.asleep === 'foe' ? row(m.s, m.s, '<span class="mut">is asleep</span>', '', nm, '', 'them')
      : inf.noReply ? row(m.s, m.s, '<span class="mut">doesn\'t get to move</span>', 'you KO first', nm, '', 'them')
      : pk.length ? row(m.s, m.s, theirMv(pk[0].z), alt(pk), nm, barMe(), 'them') : row(m.s, m.s, '<span class="mut">nothing that works</span>', '', nm, barMe(), 'them');
    acts = inf.noMove ? [theirs, row(nm, inf.x.m.species, '<span class="mut">doesn\'t get to move</span>', 'they KO you first', m.s, '', 'me')] : inf.meFirst ? [mine, theirs] : [theirs, mine];
  } else if (s.kind === 'switch') {
    if (inf.free) acts.push(`<div class="act sys">${spr(inf.x.m.species, 24)}<span><b>${esc(nm)}</b> comes in for free <span class="mut">(your last mon went down${inf.vs ? '' : ''})</span></span><div class="at">${barMe()}</div></div>`);
    else if (inf.asleep === 'foe') acts.push(row(m.s, m.s, '<span class="mut">is asleep</span>', '', nm, barMe(), 'them'));
    else acts.push(pk.length ? row(m.s, m.s, theirMv(pk[0].z), `aimed at ${label(inf.vs ? inf.vs.m : inf.x.m)}${inf.vsMaybeDown ? ' (if it survived)' : ''}${alt(pk) ? ' · ' + alt(pk) : ''}`, nm, barMe(), 'them')
      : row(m.s, m.s, '<span class="mut">nothing that works</span>', '', nm, barMe(), 'them'));
    if (pk.some(p => p.z && /Pursuit/.test(p.z.name))) acts.push('<div class="mut sm2">Pursuit hits the mon leaving at double power.</div>');
  } else {
    acts.push(inf.asleep === 'foe' ? row(m.s, m.s, '<span class="mut">is asleep</span>', '', nm, barMe(), 'them') : row(m.s, m.s, theirMv(inf.foeMv) || esc(s.mv), '', nm, barMe(), 'them'));
  }
  h += `<div class="acts">${acts.filter(Boolean).join('')}</div>`;
  if (s.kind === 'move' && inf.r && !inf.mine && s.mv) h += `<div class="tcw">${esc(nm)} doesn't know ${esc(s.mv)} now, so this step does nothing</div>`;
  // what changed: boosts and drops (with where from), status, berries, weather, heals, end of turn
  const chips = [];
  for (const e of inf.fx || []) chips.push(`<span class="fxc fx-${e.kind}${e.kind === 'boost' ? (/−/.test(e.txt) ? ' neg' : ' pos') : ''} s-${e.side}"><b>${esc(e.txt)}</b>${e.why ? ` <span>${esc(e.why)}</span>` : ''}</span>`);
  for (const e of inf.eot || []) chips.push(`<span class="fxc fx-eot s-${e.side}">${esc(e.txt)}</span>`);
  if (inf.meB0 && s.kind !== 'switch' && !(inf.fx || []).some(e => e.kind === 'boost' && e.side === 'me')) chips.unshift(`<span class="fxc fx-live s-me"><b>${esc(nm)}: ${fmtB(inf.meB0.b)}</b> <span>in play</span></span>`);
  if (inf.foeB0 && Object.keys(inf.foeB0.b || {}).length) chips.unshift(`<span class="fxc fx-live s-foe"><b>${esc(m.s)}: ${fmtB(inf.foeB0.b)}</b> <span>in play</span></span>`);
  if (inf.implied) chips.unshift(`<span class="fxc fx-warn s-me"><b>${esc(inf.implied.txt)}</b></span>`);
  if (chips.length) h += `<div class="fxs">${chips.join('')}</div>`;
  if (inf.xp) h += `<div class="sd">${xpLine(inf.xp)}</div>`;
  if (s.txt) h += `<div class="nt">${esc(s.txt)}</div>`;
  return h;
}
function drawCalcPlan() {
  const c = mem.calc, el = $('#cplan'); if (!c || !el) return;
  const t = c.t, p = st.plans[t.n], x = calcMe();
  const steps = p ? p.steps.filter(s => s.kind || s.txt || s.me || s.foe != null) : [];
  const sim = simPlan(t, steps);
  // you can switch to anyone except the mon that is out at the end of the plan
  const lastMon = [...steps].reverse().map(stepMon).find(Boolean) || null;
  const others = alive().filter(y => y.k !== (lastMon ? lastMon.k : x.k));
  const pall = plansOf(t.n);
  el.innerHTML = `<div class="cph"><b>Battle plan</b><span class="mut">${steps.length ? `${steps.length} step${steps.length > 1 ? 's' : ''}` : 'tap ＋ on a move'}</span>${steps.length ? '<button class="btn sm" data-planadd>New</button>' : ''}<button class="btn sm" data-openplan>Edit plan</button></div>
    ${pall.length > 1 ? `<div class="ptabs">${pall.map(z => `<button class="${z.active ? 'on' : ''}" data-plansw="${z.pid || 1}">${esc(planName(t.n, z))}</button>`).join('')}</div>` : ''}
    <div class="swr"><span class="mut">⇄ Add a switch${lastMon ? ` from ${esc(label(lastMon.m))}` : ''} to</span><div class="swl">${others.map(y => `<button data-addsw="${esc(y.k)}" class="${y.k === x.k ? 'cur' : ''}">${spr(y.m.species, 26)}${esc(label(y.m))}</button>`).join('')}</div></div>
    ${steps.length ? `<div class="psl" data-drag="${esc(t.n)}">${steps.map((s, i) => `<div class="pst${mem.calc && mem.calc.at && mem.calc.at.i === p.steps.indexOf(s) ? ' here' : ''}" data-dragi="${p.steps.indexOf(s)}"><span class="pnum">${i + 1}</span>${s.kind ? `<div class="pgo sxw" data-sx="${p.steps.indexOf(s)}" role="button" tabindex="0">${stepBody(t, s, sim[i])}</div>` : `<button class="pgo" data-pgo="${i}" aria-label="Open this step in the calc"><div class="sh1"><span>${s.foe != null && t.m[s.foe] ? `vs ${esc(t.m[s.foe].s)}` : ''}${s.me ? ` → <b>${esc(s.me)}</b>` : ''}</span></div>${s.txt ? `<div class="nt">${esc(s.txt)}</div>` : ''}</button>`}<button class="pdx" data-pdel="${i}" aria-label="Remove step">×</button></div>`).join('')}</div>` : ''}`;
  if (isBoss(t)) paintRings($$('[data-addsw]', el).map(b => [b, b.dataset.addsw]), t, [t.m[c.j]]);
}
// sprite picker popup (used instead of dropdowns)
function myPickItems(cur) { const t = mem.calc ? mem.calc.t : D.trainers[st.ti]; return alive().map(y => ({id: y.k, sp: y.m.species, name: label(y.m), sub: `Lv${fightLv(y, t)}`, on: y.k === cur, pty: y.party})); }
function openMonPick(title, items, cb, ring) {   // ring: {t, foes} = show medal rings for your mons (boss fights)
  mem.pickCb = cb; mem.pickAt = 0;
  let el = $('#mpick'); if (!el) { el = document.createElement('div'); el.id = 'mpick'; el.className = 'mpick'; document.body.appendChild(el); }
  el.innerHTML = `<div class="mpb" data-mpx></div><div class="mpp" role="dialog" aria-label="${esc(title)}"><div class="mph"><b>${esc(title)}</b><button class="xbtn" data-mpx aria-label="Close">×</button></div>
    <div class="mpg">${items.map(i => `<button class="mpi${i.on ? ' on' : ''}${i.dim ? ' dim' : ''}${i.pty ? ' pty' : ''}" data-mpi="${esc(i.id)}">${spr(i.sp, 44)}<span class="nm">${esc(i.name)}</span><span class="sub">${esc(i.sub || '')}</span></button>`).join('')}</div></div>`;
  el.classList.remove('out'); el.classList.add('on');
  el.classList.toggle('ringed', !!ring);
  if (ring) { $('.mph', el).insertAdjacentHTML('afterend', ringLegend(ring.t, ring.foes)); paintRings($$('[data-mpi]', el).map(b => [b, b.dataset.mpi]), ring.t, ring.foes); }
}
// held items: set one in the calc and it's used everywhere until you change it back
const ITEM_GROUPS = [
  ['Power', ['Choice Band', 'Black Belt', 'Black Glasses', 'Charcoal', 'Dragon Fang', 'Hard Stone', 'Magnet', 'Metal Coat', 'Miracle Seed', 'Mystic Water', 'Never-Melt Ice', 'Poison Barb', 'Sharp Beak', 'Silk Scarf', 'Silver Powder', 'Soft Sand', 'Spell Tag', 'Twisted Spoon', 'Sea Incense', 'Light Ball', 'Thick Club', 'Deep Sea Tooth', 'Soul Dew']],
  ['Crits & speed', ['Scope Lens', "King's Rock", 'Quick Claw', 'Lucky Punch', 'Stick']],
  ['Survive & heal', ['Leftovers', 'Shell Bell', 'Focus Band', 'Bright Powder', 'Lax Incense', 'Deep Sea Scale', 'White Herb']],
  ['Berries', ['Sitrus Berry', 'Oran Berry', 'Lum Berry', 'Cheri Berry', 'Chesto Berry', 'Pecha Berry', 'Rawst Berry', 'Persim Berry', 'Liechi Berry', 'Salac Berry', 'Petaya Berry', 'Ganlon Berry', 'Apicot Berry', 'Leppa Berry']],
];
const STAR = on => `<svg width="18" height="18" viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>`;
function allItems() { return [...new Set(ITEM_GROUPS.flatMap(([, its]) => its).concat(Object.keys(ITEM_INFO).filter(n => !/^[A-Z][a-z]+[A-Z]/.test(n) && !/Scarf$/.test(n))))].sort(); }
// type to find an item; starred ones sit at the top
function openItemPick(k) {
  const x = myMons().find(y => y.k === k); if (!x) return;
  const cur = x.m.item || '', saveIt = x.m.itemFrom != null ? x.m.itemFrom : cur;
  if (!Array.isArray(st.favItems)) st.favItems = ['Oran Berry', 'Lum Berry'];
  const items = allItems();
  const row = n => { const v = n ? infoFor('it', n) : null, fav = st.favItems.includes(n);
    return `<div class="mpr2${n === cur ? ' on' : ''}"><button class="mpr" data-mpi="${esc(n || '—')}"><b>${n ? esc(n) : 'No item'}</b><span>${n ? esc(v.d) : 'Hold nothing.'}</span></button>${n ? `<button class="fav${fav ? ' on' : ''}" data-fav="${esc(n)}" aria-label="${fav ? 'Unstar' : 'Star'} ${esc(n)}">${STAR(fav)}</button>` : ''}</div>`; };
  const list = q => {
    const ql = q.trim().toLowerCase();
    if (!ql) return `${x.m.itemFrom != null ? `<button class="mpr back" data-mpi="${esc(saveIt || '—')}"><b>Back to save item</b><span>${esc(saveIt || 'No item')}</span></button>` : ''}
      ${st.favItems.length ? `<div class="mpgh">Starred</div>${st.favItems.map(row).join('')}` : ''}${row('')}
      ${ITEM_GROUPS.map(([g, its]) => `<div class="mpgh">${g}</div>${its.filter(n => !st.favItems.includes(n)).map(row).join('')}`).join('')}`;
    const hits = items.filter(n => n.toLowerCase().includes(ql)).sort((a, b) => (st.favItems.includes(b) - st.favItems.includes(a)) || (b.toLowerCase().startsWith(ql) - a.toLowerCase().startsWith(ql)) || a.localeCompare(b));
    return hits.map(row).join('') || '<p class="mut sm" style="margin:6px 2px">No item matches</p>';
  };
  let el = $('#mpick'); if (!el) { el = document.createElement('div'); el.id = 'mpick'; el.className = 'mpick'; document.body.appendChild(el); }
  mem.pickCb = v => {
    const it = v === '—' ? '' : v;
    if (it === (x.m.itemFrom != null ? x.m.itemFrom : x.m.item || '')) delete st.itemOver[k]; else st.itemOver[k] = it;
    touchState();
    if (mem.monOpen && (mem.monPeek || $('#sheet').classList.contains('on'))) openMon(mem.monOpen);
    if (mem.calc) drawCalc(); else if (!mem.monOpen) rerender();
    toast(it ? `${label(x.m)} now holds ${it} everywhere in the app` : `${label(x.m)} holds nothing now`, 2200);
  };
  el.innerHTML = `<div class="mpb" data-mpx></div><div class="mpp" role="dialog" aria-label="Held item"><div class="mph"><b>${esc(label(x.m))}'s item</b><button class="xbtn" data-mpx aria-label="Close">×</button></div>
    <input type="search" id="itq" class="itq" placeholder="Type an item…" autocomplete="off" autocorrect="off" autocapitalize="words" enterkeyhint="done">
    <p class="mut sm" style="margin:6px 2px 8px">In your save: <b>${esc(saveIt || 'nothing')}</b>. What you pick is used everywhere in the app.</p>
    <div class="mpl" id="itl">${list('')}</div></div>`;
  el.classList.add('on');
  const inp = $('#itq'); inp.focus();
  inp.addEventListener('input', () => { $('#itl').innerHTML = list(inp.value); });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const first = $('#itl [data-mpi]'); if (first) first.click(); } });
  el.addEventListener('click', e => {
    const f = e.target.closest('[data-fav]'); if (!f) return;
    e.stopPropagation(); const n = f.dataset.fav;
    st.favItems = st.favItems.includes(n) ? st.favItems.filter(q => q !== n) : st.favItems.concat(n); touchState();
    $('#itl').innerHTML = list(inp.value);
  }, true);
}
function closeMonPick() { const el = $('#mpick'); if (el && el.classList.contains('on')) { el.classList.remove('on'); mem.pickCb = null; } }
function monPickClick(e) {
  const el = $('#mpick'); if (!el || !el.classList.contains('on') || !el.contains(e.target)) return false;
  if (Date.now() - (mem.pickAt || 0) < 350) return true; // the finger lifting after a long press
  const it = e.target.closest('[data-mpi]');
  if (it) { const cb = mem.pickCb; closeMonPick(); if (cb) cb(it.dataset.mpi); return true; }
  if (e.target.closest('[data-mpx]')) closeMonPick();
  return true;
}

// ================= plan editor
function openPlan() {
  const t = D.trainers[st.ti];
  const p = clone(st.plans[t.n] || {lead: '', team: [], steps: [], notes: ''});
  if (!p.steps.length) p.steps = [{foe: 0, me: '', txt: ''}];
  const save = () => {
    p.team = planMons(p).map(y => label(y.m));
    const clean = Object.assign({}, p, {steps: p.steps.filter(s => s.kind || s.txt || s.me || s.foe != null), upd: Date.now(), area: t.a});
    if (planEmpty(clean) && !(clean.alts || []).length && !clean.pid) { if (st.plans[t.n]) { delete st.plans[t.n]; st.planDel[t.n] = Date.now(); } }
    else { st.plans[t.n] = clean; delete st.planDel[t.n]; }
    touchPlan(t.n); const el = $('#psaved'); if (el) el.textContent = 'Saved ✓';
  };
  let sim = [];
  const leadMon = () => alive().find(x => label(x.m) === p.lead) || null;
  const pkBtn = (k, i, x, j, nm) => k === 'foe'
    ? `<button class="pkb" data-pk="foe" data-pi="${i}">${j != null && t.m[j] ? `${spr(t.m[j].s, 30)}<span>vs ${esc(t.m[j].s)}</span>` : '<span class="mut">their mon</span>'}<span class="wc">▾</span></button>`
    : `<button class="pkb" data-pk="${k}" data-pi="${i}">${x ? `${spr(x.m.species, 30)}<span>${esc(label(x.m))}</span>` : nm ? `<span>${esc(nm)}</span>` : `<span class="mut">${k === 'lead' ? '— no lead —' : 'your mon'}</span>`}<span class="wc">▾</span></button>`;
  const draw = () => {
    $('#pe').innerHTML = `
      ${plansOf(t.n).length > 1 || p.nm ? `<label class="f">Plan name</label><input type="text" id="pName" value="${esc(p.nm || '')}" placeholder="${esc(planName(t.n, {pid: p.pid || 1}))}">` : ''}
      <label class="f">Lead</label>${pkBtn('lead', -1, leadMon(), null)}
      ${(sim = simPlan(t, p.steps), '')}<label class="f">Mons in this plan</label>${planMonsRow(t, p, sim, true) || '<p class="mut sm" style="margin:2px">None yet. They show up here as you add steps.</p>'}${capNote(sim.cap)}
      <label class="f">Order & switches</label><div class="pesteps" data-drag="pe">${p.steps.map((s, i) => s.kind ? `<div class="stp2 k" data-i="${i}" data-dragi="${i}"><div class="r1"><b>${i + 1}</b><div class="grow skb sxw" data-sx="${i}">${stepBody(t, s, sim[i])}</div></div>
        <div class="r2"><input type="text" data-k="txt" value="${esc(s.txt)}" placeholder="Note (optional)"><button class="btn sm" data-calc>Calc</button><div class="ctl"><button data-mv="-1" aria-label="Move up">↑</button><button data-mv="1" aria-label="Move down">↓</button><button data-del aria-label="Delete">✕</button></div></div></div>` : `<div class="stp2" data-i="${i}" data-dragi="${i}"><div class="r1"><b>${i + 1}</b>
        ${pkBtn('foe', i, null, s.foe)}${pkBtn('me', i, stepMon(s), null, s.me)}</div>
        <div class="r2"><input type="text" data-k="txt" value="${esc(s.txt)}" placeholder="e.g. Brick Break x2, switch to Horsea on Sludge Bomb"><div class="ctl"><button data-mv="-1" aria-label="Move up">↑</button><button data-mv="1" aria-label="Move down">↓</button><button data-del aria-label="Delete">✕</button></div></div></div>`).join('')}</div>
      <div class="row wrap"><button class="btn sm pri" data-fromcalc>＋ Add from calc</button><button class="btn sm" data-add>＋ Note step</button><button class="btn sm" data-fill>One step per enemy</button></div>
      <p class="mut" style="font-size:12.5px;margin:6px 2px 0">In the calc, tap ＋ on a move or pick “Add a switch to”. Steps show the damage both ways for your current HP and levels.</p>

      <label class="f">Notes</label><textarea id="pNotes" placeholder="Items to buy, Rare Candy timing, what to do if they crit…">${esc(p.notes)}</textarea>
      <div class="row" style="margin-top:12px"><span class="saved grow" id="psaved">Changes save automatically</span>${st.plans[t.n] ? `<button class="btn sm" data-clear>Delete ${plansOf(t.n).length > 1 ? 'this plan' : 'plan'}</button>` : ''}<button class="btn pri" data-close>Done</button></div>`;
    const bx = $('#pe .pesteps'); if (bx) bx.dragCb = order => { p.steps = reorderSteps(p.steps, order); save(); draw(); };
  };
  openSheet(`Plan · ${esc(t.n)}`, '<div class="pe" id="pe"></div>', () => {
    draw();
    const pe = $('#pe');
    pe.addEventListener('input', e => {
      const tg = e.target;
      if (tg.id === 'pNotes') p.notes = tg.value;
      else if (tg.id === 'pName') p.nm = tg.value.trim();
      else if (tg.id === 'pLead') p.lead = tg.value;
      else if (tg.dataset.k) { const s = p.steps[+tg.closest('[data-i]').dataset.i]; s[tg.dataset.k] = tg.dataset.k === 'foe' ? (tg.value === '' ? null : +tg.value) : tg.value; }
      save();
    });
    pe.addEventListener('click', e => {
      const tg = e.target.closest('button'); if (!tg) return;
      const row = tg.closest('[data-i]'); const i = row ? +row.dataset.i : -1;
      if (tg.dataset.pk) {
        const k = tg.dataset.pk, si = +tg.dataset.pi;
        if (k === 'foe') openMonPick(`Their mon`, t.m.map((m, j) => ({id: String(j), sp: m.s, name: m.s, sub: `Lv${m.l}`, on: p.steps[si] && p.steps[si].foe === j})), v => { p.steps[si].foe = +v; save(); draw(); });
        else openMonPick(k === 'lead' ? 'Lead' : 'Your mon', myPickItems(k === 'lead' ? (leadMon() || {}).k : (stepMon(p.steps[si] || {}) || {}).k), v => {
          const y = alive().find(z => z.k === v); if (!y) return;
          if (k === 'lead') p.lead = label(y.m); else { p.steps[si].me = label(y.m); p.steps[si].mk = y.k; }
          save(); draw();
        });
        return;
      }
      if (tg.dataset.pmon) { peekMon(tg.dataset.pmon); return; }
      if (tg.dataset.mv) { const k = i + +tg.dataset.mv; if (k < 0 || k >= p.steps.length) return; [p.steps[i], p.steps[k]] = [p.steps[k], p.steps[i]]; }
      else if (tg.hasAttribute('data-del')) p.steps.splice(i, 1);
      else if (tg.hasAttribute('data-add')) { const pv = [...p.steps].reverse().find(x => x.foe != null || x.me); p.steps.push({foe: pv ? pv.foe : null, me: pv ? pv.me || '' : '', mk: pv ? pv.mk : undefined, txt: ''}); }
      else if (tg.hasAttribute('data-fill')) { const have = new Set(p.steps.map(s => s.foe)); t.m.forEach((_, j) => { if (!have.has(j)) p.steps.push({foe: j, me: '', txt: ''}); }); p.steps = p.steps.filter(s => s.foe != null || s.me || s.txt); }
      else if (tg.hasAttribute('data-calc') || tg.hasAttribute('data-fromcalc')) {
        save();
        const s = i >= 0 ? p.steps[i] : null;
        let j = s && s.foe != null ? s.foe : null;
        if (j == null) { const have = new Set(p.steps.map(x => x.foe)); j = t.m.findIndex((_, k) => !have.has(k)); if (j < 0) j = 0; }
        const y = s ? stepMon(s) : null;
        mem.afterClose = null; closeSheet();
        // a real step: open the calc at that step (its HP, boosts and level), not at the end of the plan
        if (s && s.kind) { const P = st.plans[t.n], k = P && P.steps ? P.steps.findIndex(q => stepSig(q) === stepSig(s)) : -1; if (k >= 0 && enterStage(t, k)) return; }
        openCalc(j, y ? y.k : null); return;
      }
      else if (tg.hasAttribute('data-clear')) { dropPlan(t); closeSheet(); renderBattle(); toast('Plan deleted'); return; }
      else return;
      save(); draw();
    });
  });
  mem.afterClose = () => { if (st.tab === 'battle') renderBattle(); if (st.tab === 'run') renderRun(); };
}

// ================= plan finder: the battle solver (runs in a web worker, falls back to the page)
const SOLVE_KEY = 'ekpocket.solve';
let SOLVER = null, solveSeq = 0;
const solveJobs = new Map();
function solveStore() { try { return JSON.parse(localStorage.getItem(SOLVE_KEY) || '{}'); } catch (e) { return {}; } }
function solveSave(o) {
  // keep the last few fights only: results are big and stay on this device
  const keys = Object.keys(o.res || {}).sort((a, b) => (o.res[b].at || 0) - (o.res[a].at || 0));
  keys.slice(5).forEach(k => delete o.res[k]);
  try { localStorage.setItem(SOLVE_KEY, JSON.stringify(o)); } catch (e) { try { o.res = {}; localStorage.setItem(SOLVE_KEY, JSON.stringify(o)); } catch (e2) {} }
}
// defaults: never lose a mon (no planned losses, no crit/roll risk), items as held, no relearns
function solveOpts() { const o = Object.assign({box: false, shift: false, risk: 'none', sac: 'none', sacKeys: [], items: 'held', relearn: false}, solveStore().opts || {}); delete o.mode; return o; }
function solveResult(n) { return (solveStore().res || {})[n] || null; }

function solverWorker() {
  if (SOLVER === false) return null;
  if (SOLVER) return SOLVER;
  try {
    SOLVER = new Worker('solverw.js');
    SOLVER.onmessage = e => solverMsg(e.data);
    SOLVER.onerror = () => { const jobs = [...solveJobs.entries()]; try { SOLVER.terminate(); } catch (e) {} SOLVER = false; jobs.forEach(([id, job]) => { if (!job.heard) solveInline(id, job); }); };
  } catch (e) { SOLVER = false; }
  return SOLVER || null;
}
function solverMsg(m) {
  const job = solveJobs.get(m.id); if (!job) return;
  job.heard = true;
  if (m.progress) { if (job.onProgress) job.onProgress(m.progress); return; }
  solveJobs.delete(m.id); clearTimeout(job.timer);
  if (m.error) job.reject(m.error); else job.resolve(m.res);
}
function loadSolverScript() {
  if (window.EKSolve) return Promise.resolve();
  return new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'solver.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
}
function solveInline(id, job) {
  loadSolverScript().then(() => setTimeout(() => {
    try {
      const X = window.EKSolve, q = job.payload, prog = p => job.onProgress && job.onProgress(p);
      const res = job.kind === 'run' ? X.run(q.req, prog) : job.kind === 'rate' ? X.rate(q.req, q.steps, q.v, prog) : X.alts(q.req, q.path, q.at, q.v, prog);
      solveJobs.delete(id); job.resolve(res);
    } catch (e) { solveJobs.delete(id); job.reject(String(e && e.message || e)); }
  }, 40)).catch(() => { solveJobs.delete(id); job.reject('Could not load the solver'); });
}
function solverCall(kind, payload, onProgress) {
  return new Promise((resolve, reject) => {
    const id = ++solveSeq, job = {kind, payload, resolve, reject, onProgress, heard: false};
    solveJobs.set(id, job);
    const w = solverWorker();
    if (!w) { solveInline(id, job); return; }
    try { w.postMessage(Object.assign({id, kind}, payload)); } catch (e) { solveInline(id, job); return; }
    // a worker that never answers (blocked by the page's sandbox): do it on the page instead
    job.timer = setTimeout(() => { if (!job.heard && solveJobs.has(id)) { try { w.terminate(); } catch (e) {} SOLVER = false; solveInline(id, job); } }, 4000);
  });
}

// held items you could have in vanilla Emerald, by the first trainer (D.trainers index) you'd fight with them
// [item, from trainer index, where, type it boosts]
const VAN_ITEMS = [
  ['Oran Berry', 0, 'Route 102 berry tree'], ['Pecha Berry', 0, 'Route 102 berry tree'],
  ['Cheri Berry', 14, 'Route 104 berry trees'], ['Chesto Berry', 14, 'Pretty Petal shop girl (Route 104) or the Rustboro Seedot trade'],
  ['Rawst Berry', 14, 'Pretty Petal shop girl (Route 104, random daily)'], ['Aspear Berry', 14, 'Pretty Petal shop girl (Route 104, random daily)'],
  ['Sitrus Berry', 142, 'Route 118 east berry trees (Surf)'], ['Lum Berry', 197, 'Lilycove man or Berry Master\'s wife (random daily)'],
  ['Quick Claw', 14, 'Rustboro Trainers\' School'], ['Miracle Seed', 18, 'Petalburg Woods (Cut)', 'Grass'],
  ['Silk Scarf', 29, 'Dewford, house north of the port', 'Normal'], ['Soft Sand', 38, 'Route 109 beach', 'Ground'],
  ['Black Glasses', 80, 'Route 116, hidden past Rusturf (Rock Smash)', 'Dark'], ['Hard Stone', 80, 'Trick House puzzle 3', 'Rock'],
  ['Charcoal', 125, 'Lavaridge Herb Shop', 'Fire'], ['Mystic Water', 167, 'Castform from the Weather Institute', 'Water'],
  ['Magnet', 177, 'Trick House puzzle 6', 'Electric'], ['King\'s Rock', 246, 'Mossdeep'], ['Shell Bell', 246, 'Shoal Cave'],
  ['Focus Band', 246, 'Shoal Cave'], ['Never-Melt Ice', 246, 'Shoal Cave', 'Ice'],
];
const RELEARN_FROM = 103;   // Pokémon Trainer Red #2 (Route 113): the Fallarbor Move Relearner is next door
const canRelearn = t => (TIDX[t.n] != null ? TIDX[t.n] : -1) >= RELEARN_FROM;
function itemPool(t, mode) {
  if (mode !== 'berries' && mode !== 'avail') return null;
  const ti = TIDX[t.n]; if (ti == null) return null;
  return VAN_ITEMS.filter(([n, from]) => ti >= from && (mode === 'avail' || /Berry$/.test(n))).map(([n, , src, ty]) => ({n, src, ty: ty || null, u: !/Berry$/.test(n)}));
}
// level-up moves the Move Relearner can teach it now (EK learnset, up to its level in this fight)
function relearnList(x, mi) {
  const dx = D.dex[normSp(mi.species)] || D.dex[normSp(x.m.species)];
  if (!dx) return [];
  const have = new Set(mi.moves.map(n => L.fixMove(n))), out = [];
  for (const [l, q] of dx.ls) { const n = mvName(q); if (l <= mi.level && !have.has(L.fixMove(n)) && !out.includes(n)) out.push(n); }
  return out;
}
// what the solver needs: your mons as the calc sees them in this fight, their team, EK move numbers
function solverReq(t, o, picked) {
  const mons = o.box ? alive() : alive().filter(x => x.party);
  const cap = leaderCap(t), rl = !!o.relearn && canRelearn(t);
  const team = mons.map(x => {
    const mi = meInput(x, t), lv = mi.level, g = growthOf(x);
    let expTab = null, exp0 = 0;
    if (cap && g && window.EKSav) { expTab = {}; for (let l = lv; l <= Math.min(100, lv + 8); l++) expTab[l] = EKSav.expFor(l, g); exp0 = EKSav.expFor(lv + 1, g) - 1; }
    return {k: x.k, name: label(x.m), species: mi.species, level: lv, nature: mi.nature, ivs: mi.ivs, ability: mi.ability, item: mi.item || '', moves: mi.moves, hp: null, status: '', expTab, exp0,
      relearn: rl ? relearnList(x, mi) : null};
  });
  const names = new Set(); team.forEach(m => m.moves.concat(m.relearn || []).forEach(n => names.add(n))); t.m.forEach(m => m.m.forEach(n => names.add(n)));
  const moveMeta = {};
  for (const n of names) { const mi = moveInfo(n); moveMeta[L.fixMove(n)] = {acc: mi.acc, pp: mi.pp, prio: mi.prio}; }
  const sacKeys = (o.sacKeys || []).filter(k => team.some(m => m.k === k));
  return {trainer: {n: t.n, w: t.w, b: t.b, ai: t.ai, d: t.d, m: t.m}, team, moveMeta, cap, picked: picked || null, itemPool: itemPool(t, o.items),
    opts: {risk: o.risk || 'none', sac: o.sac === 'some' && !sacKeys.length ? 'none' : o.sac || 'none', sacKeys, shift: !!o.shift, ms: o.ms || (o.box ? 9000 : 6000), tactics: true}};
}
function solveSig(req, o) {
  return hashStr(JSON.stringify([req.team.map(m => [m.k, m.species, m.level, m.moves, m.item, m.ability, m.nature, m.ivs, m.relearn]), !!o.box, !!o.shift, req.opts.risk, req.opts.sac, req.opts.sacKeys, o.items || 'held']));
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

function startSolve(t, extra) {
  if (mem.solving) return;
  const o = Object.assign(solveOpts(), extra || {});
  if (!curSave()) { toast('Load your .sav first so the solver knows your team.'); return; }
  const req = solverReq(t, o);
  if (!req.team.length) { toast('No mons to plan with.'); return; }
  mem.solving = {n: t.n, p: 0.01, msg: 'Starting'};
  renderSolveSlot(t);
  const t0 = Date.now();
  solverCall('run', {req}, p => { if (mem.solving && mem.solving.n === t.n) { mem.solving.p = p.p || mem.solving.p; mem.solving.msg = p.msg || mem.solving.msg; paintSolveProgress(); } })
    .then(res => {
      mem.solving = null;
      if (res && res.error) { toast(res.error); renderSolveSlot(t); return; }
      const store = solveStore(); store.res = store.res || {};
      store.res[t.n] = {sig: solveSig(req, o), at: Date.now(), opts: o, res, ms: Date.now() - t0, pick: 0};
      solveSave(store);
      renderSolveSlot(t);
    })
    .catch(err => { mem.solving = null; toast('Solver stopped: ' + String(err).slice(0, 80)); renderSolveSlot(t); });
}
function paintSolveProgress() {
  const el = $('#solvProg'); if (!el || !mem.solving) return;
  el.querySelector('i').style.width = Math.round(100 * Math.min(1, mem.solving.p)) + '%';
  const m = el.querySelector('.msg'); if (m) m.textContent = mem.solving.msg || '';
}
function renderSolveSlot(t) { const el = $('#solvSlot'); if (el) el.outerHTML = solverCard(t); else rerender(); }

const SOLVE_SAC = [['none', 'None'], ['some', 'Chosen mons'], ['any', 'Any']];
const SOLVE_RISK = [['none', '0%'], ['1', '1%'], ['5', '5%'], ['15', '15%'], ['any', 'Any']];
const SOLVE_ITEMS = [['held', 'As held'], ['berries', 'Berries'], ['avail', 'Any by now']];
// the settings: what you'll accept losing, items, Heart Scale moves, which mons
function solveSettings(t, o) {
  const seg = (k, list, cur, lab) => `<div class="fvt" role="group" aria-label="${lab}">${list.map(([v, n]) => `<button class="${cur === v ? 'on' : ''}" data-sopt="${k}:${v}">${n}</button>`).join('')}</div>`;
  const rl = canRelearn(t);
  let h = `<div class="solset">
    <span class="sk">Losses</span>${seg('sac', SOLVE_SAC, o.sac || 'none', 'Sacrifices allowed')}`;
  if (o.sac === 'some') {
    const mons = o.box ? alive() : alive().filter(x => x.party), keys = new Set(o.sacKeys || []);
    h += `<span class="sk"></span><div class="sacpick">${mons.map(x => `<button class="sacm ${keys.has(x.k) ? 'on' : ''}" data-sack="${x.k}">${spr(x.m.species, 26)}<span>${esc(label(x.m))}</span></button>`).join('')}</div>`;
  }
  h += `<span class="sk">Crit risk</span>${seg('risk', SOLVE_RISK, o.risk || 'none', 'Risk of losing a mon you will accept')}
    <span class="sk">Items</span>${seg('items', SOLVE_ITEMS, o.items || 'held', 'Held items')}
    <span class="sk">Moves</span><label class="soltog ${rl ? '' : 'dis'}"><input type="checkbox" data-sopt="relearn" ${o.relearn && rl ? 'checked' : ''} ${rl ? '' : 'disabled'}> Heart Scale moves${rl ? '' : ' <small>(from Red #2, Route 113)</small>'}</label>
    <span class="sk">Mons</span><div class="solrow">${seg('box', [['0', 'Party'], ['1', 'Whole box']], o.box ? '1' : '0', 'Which mons')}<label class="soltog"><input type="checkbox" data-sopt="shift" ${o.shift ? 'checked' : ''}> Shift mode</label></div>
  </div>`;
  const note = [];
  if (o.sac === 'some' && !(o.sacKeys || []).length) note.push('Tap the mons it may sacrifice.');
  if (o.items === 'berries') note.push('Berries you could have by now in vanilla Emerald (Sitrus from Route 118, Lum from Lilycove).');
  if (o.items === 'avail') note.push('Any held item you could have by now in vanilla Emerald, berries included.');
  if (note.length) h += `<p class="mut sm">${note.map(esc).join(' ')}</p>`;
  return h;
}
const SOLVE_RISK_TXT = r => r === 'any' ? 'any crit risk' : r && r !== 'none' ? `up to ${r}% risk` : 'no crit risk';
const SOLVE_SAC_TXT = (o, nm) => o.sac === 'any' ? 'sacrifices allowed' : o.sac === 'some' ? `may lose ${nm || 'chosen mons'}` : 'no losses';
const pctTxt = p => p < 0.0005 ? '0%' : p < 0.01 ? (100 * p).toFixed(2) + '%' : p < 0.1 ? (100 * p).toFixed(1) + '%' : Math.round(100 * p) + '%';
const TACTIC_HOW = {
  pre: (tc) => tc.st === 'slp' ? 'Get it put to sleep before the fight (a wild Pokémon\'s sleep move works). Asleep it can\'t be statused again, and the AI won\'t click status moves, Counter or Mirror Coat on it. Use it only as a pivot: it stays asleep as long as it never tries to attack.'
    : tc.st === 'brn' ? 'Get it burned before the fight (a wild Will-O-Wisp or Flame Body mon). Physical hits are halved, but the AI can\'t put it to sleep, paralyse or poison it, and it stops clicking those moves on it.'
      : 'Get it poisoned (not badly) before the fight. It loses 1/8 HP a turn, but can\'t be put to sleep, paralysed or burned, and the AI stops clicking those moves on it.',
  bait: () => 'Bring it to that HP before the fight (wild battles or poison steps). While it\'s in, the AI only sees a kill with that one move, so it clicks it every time: switch the absorber in to take it.',
  pinch: () => 'Bring it to that HP before the fight so its ability is already on (1.5x power on its type).',
};
function solverCard(t) {
  mem.solveT = t;   // step popups and buttons act on the fight this card is for (the Lab's boss may not be your current fight)
  const run = mem.solving && mem.solving.n === t.n ? mem.solving : null;
  const so = solveResult(t.n), o = solveOpts();
  let h = `<section class="card solv" id="solvSlot"><div class="solh"><b>Plan finder</b><span class="mut">the safest route through this fight</span></div>`;
  if (run) {
    h += `<div class="solprog" id="solvProg"><span class="sbar"><i style="width:${Math.round(100 * run.p)}%"></i></span><span class="msg mut">${esc(run.msg || '')}</span></div><p class="mut sm">Plays every turn against EK's AI with every damage roll and crit. Takes a few seconds; it won't redo itself unless you ask.</p>`;
    return h + '</section>';
  }
  const opts = solveSettings(t, o);
  if (!so) {
    h += opts + `<button class="btn pri solgo" data-act="solve">Find the best plan</button>
      <p class="mut sm">Uses AI baits, pivots, Intimidate, absorb abilities, pre-status and pre-set HP. By default it looks for a win with no losses and no crit risk, and tells you if that can't be done.</p>`;
    return h + '</section>';
  }
  const req = solverReq(t, so.opts), stale = solveSig(req, so.opts) !== so.sig;
  const R = so.res, pi = Math.min(so.pick || 0, R.plans.length - 1), P = R.plans[pi];
  if (stale) h += `<div class="solstale">Your team has changed since this was worked out. <button class="lnk" data-act="solve">Re-run</button></div>`;
  if (R.plans.length > 1) h += `<div class="soltabs">${R.plans.map((p, x) => `<button class="${x === pi ? 'on' : ''}" data-splan="${x}">${esc(p.label)}<small>${p.lost.length ? `${p.lost.length} lost` : pctTxt(p.pAny)}</small></button>`).join('')}</div>`;
  const won = P.result === 'win', safe = won && !P.lost.length && P.pAny < 0.0005;
  const V = P.verdict || {ok: safe, why: [], fix: []};
  const head = !won ? (P.result === 'loss' ? 'No win found with these mons' : 'Couldn\'t finish the fight') : P.lost.length ? `Wins, loses ${P.lost.map(esc).join(', ')}` : 'Wins with no losses';
  h += `<div class="solsum ${V.ok && safe ? 'good' : V.ok ? 'ok' : 'bad'}"><b>${head}</b>
    <span>${won ? `${pctTxt(P.pAny)} chance of losing a mon${P.crit > 0.0005 ? ` (crits ${pctTxt(P.crit)})` : ''}` : 'Try the whole box, Think longer, or more levels'}</span>
    <span class="mut">${P.turns} turns · ${P.steps.filter(s => s.kind === 'switch').length} switches${P.brk > 0.05 ? ` · goes off-script ${pctTxt(P.brk)}` : ''}</span>
    ${safe ? '<em class="cs">Crit-safe</em>' : ''}</div>`;
  // settings it couldn't meet: say what it needs, one tap to change them and re-run
  if (!V.ok && pi === 0) h += solveVerdict(t, so.opts, V);
  if (R.picked) h += `<div class="solteam"><span class="mut">Bring</span>${R.picked.map(k => { const x = myMons().find(y => y.k === k); return x ? spr(x.m.species, 32) : ''; }).join('')}</div>`;
  if (P.prep && P.prep.length) h += `<div class="soltac"><div class="tac prep"><b>Before the fight</b>${P.prep.map(pp => `<p>${pp.kind === 'item' ? `Give <b>${esc(pp.name)}</b> the ${esc(pp.item)}${pp.was ? ` (instead of ${esc(pp.was)})` : ''}${pp.src ? ` · <span class="mut">${esc(pp.src)}</span>` : ''}`
    : `Relearn <b>${esc(pp.move)}</b> on ${esc(pp.name)}${pp.drop ? `, forget ${esc(pp.drop)}` : ''} · <span class="mut">Heart Scale, Fallarbor Move Relearner</span>`}</p>`).join('')}</div></div>`;
  if (P.tactics && P.tactics.length) h += `<div class="soltac">${P.tactics.map(tc => `<div class="tac"><b>${esc(tc.label)}</b><p>${esc((TACTIC_HOW[tc.kind] || (() => ''))(tc))}</p></div>`).join('')}</div>`;
  h += `<ol class="solsteps">${P.steps.map((s, n) => solveStepRow(t, s, n)).join('')}</ol>`;
  h += `<div class="solact"><button class="btn sm pri" data-act="solveuse">Use as my plan</button><button class="btn sm" data-act="solve">Re-run</button>${!safe ? '<button class="btn sm" data-act="solvelong">Think longer</button>' : ''}<button class="btn sm" data-act="solveopts">Options</button></div>`;
  if (mem.solveOpts) h += opts;
  const sacNm = (so.opts.sacKeys || []).map(k => { const x = myMons().find(y => y.k === k); return x ? label(x.m) : ''; }).filter(Boolean).join(', ');
  h += `<p class="mut sm">${esc(SOLVE_SAC_TXT(so.opts, sacNm))} · ${SOLVE_RISK_TXT(so.opts.risk)} · items ${({held: 'as held', berries: 'berries', avail: 'any by now'})[so.opts.items || 'held']}${so.opts.relearn && canRelearn(t) ? ' · Heart Scale moves' : ''} · ${so.opts.shift ? 'Shift mode' : 'Set mode (no free switch when theirs faints)'} · ${so.opts.box ? 'whole box' : 'party only'} · worked out ${ago(so.at)}. Tap a turn for the AI's odds and your other options. "Off-script" is the chance of a miss, flinch, status or a lucky survive that means re-thinking from there.</p>`;
  return h + '</section>';
}
function solveVerdict(t, o, V) {
  const fix = (V.fix || []).slice();
  if (!o.box) fix.push({label: 'Try the whole box', set: {box: true}});
  if ((o.items || 'held') === 'held') fix.push({label: 'Try with items', set: {items: 'avail'}});
  if (!o.relearn && canRelearn(t)) fix.push({label: 'Try Heart Scale moves', set: {relearn: true}});
  return `<div class="solverd"><b>Doesn't meet your settings</b>${V.why.map(w => `<p>${esc(w)}</p>`).join('')}
    <p class="mut sm">Below is the best it found. Change a setting and it'll look again:</p>
    <div class="solfix">${fix.slice(0, 6).map(f => `<button class="btn sm" data-sfix="${esc(JSON.stringify(f.set))}"${f.long ? ' data-long="1"' : ''}>${esc(f.label)}</button>`).join('')}</div></div>`;
}
const deltaTxt = d => d <= 0.0005 ? '' : d < 1 ? `costs ${pctTxt(d)} of a mon` : `costs about ${Math.round(d * 10) / 10} mons`;
function ago(ts) { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; }
function solveStepRow(t, s, n) {
  const x = s.mk ? myMons().find(y => y.k === s.mk) : null;
  const sac = s.sac && s.sac.length, risk = s.pDie || 0;
  const cls = sac ? 'sac' : risk >= 0.05 ? 'r3' : risk >= 0.005 ? 'r2' : risk > 0.0005 ? 'r1' : 'r0';
  const tag = sac ? '<em class="t sac">sacrifice</em>' : s.bait ? `<em class="t bait">bait ${esc(s.bait)}</em>` : '';
  const ko = s.foeHp && s.foeHp.ko ? '<em class="t ko">KO</em>' : '';
  const lv = (s.lvup || []).length ? `<em class="t lv">Lv ${s.lvup.map(u => u.to).join('/')}</em>` : '';
  const nmx = esc(x ? label(x.m) : '');
  const what = s.kind === 'move' ? `<b>${nmx}</b> · ${esc(s.mv)}` : s.kind === 'send' ? `Send in <b>${nmx}</b>` : s.kind === 'switch' ? `Switch to <b>${nmx}</b>` : s.kind === 'stay' ? `Stay in` : esc(s.txt);
  return `<li class="sst ${cls}" data-sst="${n}"><span class="sn">${n + 1}</span>${x ? spr(x.m.species, 30) : ''}<span class="sw"><span>${what}</span><small class="mut">vs ${esc(s.foeName)}</small></span><span class="sr">${tag}${ko}${lv}${risk > 0.0005 ? `<em class="rk">${pctTxt(risk)}</em>` : ''}</span></li>`;
}
// one turn in detail: the AI's odds, what happens, the risks, and (on request) your other options
function solveStepPop(t, n) {
  const so = solveResult(t.n); if (!so) return;
  const P = so.res.plans[Math.min(so.pick || 0, so.res.plans.length - 1)], s = P.steps[n]; if (!s) return;
  const x = s.mk ? myMons().find(y => y.k === s.mk) : null;
  const hp = (v, mx) => `${v[0] === v[1] ? v[0] : v[0] + '–' + v[1]}/${mx}`;
  let h = `<div class="spop"><div class="spnav"><button class="btn sm" data-ssgo="${n - 1}" ${n ? '' : 'disabled'}>‹ Prev</button><b>Turn ${n + 1} of ${P.steps.length}</b><button class="btn sm" data-ssgo="${n + 1}" ${n + 1 < P.steps.length ? '' : 'disabled'}>Next ›</button></div>`;
  h += `<p class="sptitle">${esc(s.txt)} <span class="mut">vs ${esc(s.foeName)}</span></p>`;
  if (s.my) h += `<p class="sm">${esc(s.my.name)}: ${hp(s.my.hp0, s.my.mx)} → <b>${s.my.hp1[1] ? hp(s.my.hp1, s.my.mx) : 'down'}</b> HP · ${esc(s.foeHp.name)}: ${hp(s.foeHp.hp0, s.foeHp.mx)} → <b>${s.foeHp.ko ? 'KO' : hp(s.foeHp.hp1, s.foeHp.mx)}</b></p>`;
  if (s.ai && s.ai.length) h += `<div class="sps"><h4>What the AI clicks</h4>${s.ai.map(a => `<div class="aiodd"><span>${esc(a.mv)}</span><span class="sbar"><i style="width:${Math.round(100 * a.p)}%"></i></span><b>${Math.round(100 * a.p)}%</b></div>`).join('')}</div>`;
  if (s.lines.length) h += `<div class="sps"><h4>What happens</h4>${s.lines.map(l => `<p class="sl ${l.cls}">${esc(l.txt)}</p>`).join('')}</div>`;
  const deaths = s.risks.filter(r => r.kind !== 'brk' && r.p > 0.0005), brk = s.risks.filter(r => r.kind === 'brk' && r.p > 0.002);
  if (deaths.length || brk.length) h += `<div class="sps"><h4>Risks</h4>${deaths.map(r => `<p class="sl bad">${pctTxt(r.p)} · ${esc(r.txt)}${r.crit > r.p * 0.5 ? ' (crit)' : ''}</p>`).join('')}${brk.map(r => `<p class="sl warn">${pctTxt(r.p)} · ${esc(r.txt)}</p>`).join('')}</div>`;
  else h += `<p class="sl good">No way to lose a mon on this turn.</p>`;
  h += `<div class="sps" id="altBox"><button class="btn sm" data-salts="${n}">Other options here</button></div>`;
  h += `<div class="spfoot"><button class="btn sm" data-scalc="${n}">Open in calc</button></div></div>`;
  mem.monPeek = false; openPeek('Plan finder', h);
}
function solveAlts(t, n) {
  const so = solveResult(t.n); if (!so) return;
  const P = so.res.plans[Math.min(so.pick || 0, so.res.plans.length - 1)];
  const box = $('#altBox'); if (box) box.innerHTML = `<h4>Other options here</h4><div class="solprog" id="altProg"><span class="sbar"><i style="width:3%"></i></span></div>`;
  const req = solverReq(t, so.opts, so.res.picked);
  req.opts.ms = 4000;
  solverCall('alts', {req, path: P.steps.map(s => s.a), at: n, v: P.v || planV(P)}, p => { const b = $('#altProg i'); if (b) b.style.width = Math.round(100 * (p.p || 0)) + '%'; })
    .then(list => {
      const box2 = $('#altBox'); if (!box2) return;
      box2.innerHTML = `<h4>Other options here</h4>${list.slice(0, 8).map(o => `<div class="altrow"><span class="grd g-${o.grade.k}">${o.grade.n}</span><span>${esc(o.d.txt)}${o.mine ? ' <em class="pl">plan</em>' : ''}</span><small class="mut">${deltaTxt(o.delta)}${o.now > 0.0005 ? `${o.delta > 0.0005 ? ' · ' : ''}${pctTxt(o.now)} risk this turn` : ''}</small></div>`).join('')}
        <p class="mut sm">Graded like chess.com: how much worse each option leaves the rest of the fight, in "mons lost" (crits and rolls count by their odds).</p>`;
    }).catch(e => toast('Couldn\'t work out options: ' + String(e).slice(0, 60)));
}
function planV(P) { const v = {hp: {}, status: {}}; (P.tactics || []).forEach(tc => { if (tc.kind === 'pre') v.status[teamIndexOf(tc)] = tc.st; else v.hp[teamIndexOf(tc)] = tc.hp; }); return v; }
function teamIndexOf(tc) { return tc.i; }
// write the found plan into your plans as a new plan
function solveUse(t) {
  const so = solveResult(t.n); if (!so) return;
  const P = so.res.plans[Math.min(so.pick || 0, so.res.plans.length - 1)];
  const nameOf = k => { const x = myMons().find(y => y.k === k); return x ? label(x.m) : ''; };
  const steps = []; let lead = '';
  for (const s of P.steps) {
    if (s.kind === 'send') { if (!lead) { lead = nameOf(s.mk); continue; } steps.push({foe: s.foe, me: nameOf(s.mk), mk: s.mk, txt: `Send in ${nameOf(s.mk)}`}); }
    else if (s.kind === 'switch') steps.push({kind: 'switch', foe: s.foe, me: nameOf(s.mk), mk: s.mk, txt: s.bait ? `Baits ${s.bait}` : ''});
    else if (s.kind === 'move') steps.push({kind: 'move', foe: s.foe, me: nameOf(s.mk), mk: s.mk, mv: s.mv, txt: ''});
  }
  const notes = (P.prep || []).map(pp => 'Before the fight: ' + (pp.kind === 'item' ? `give ${pp.name} the ${pp.item}` : `relearn ${pp.move} on ${pp.name}${pp.drop ? ` (forget ${pp.drop})` : ''}`))
    .concat((P.tactics || []).map(tc => 'Before the fight: ' + tc.label)).join('\n');
  const plan = {lead, team: [], steps, notes, nm: 'Plan finder'};
  const cur = st.plans[t.n] ? clone(st.plans[t.n]) : null;
  if (!cur || planEmpty(cur)) savePlanObj(t, Object.assign(cur || {}, plan, {pid: (cur && cur.pid) || 1}));
  else {
    cur.pid = cur.pid || 1;
    const old = {}; PF.forEach(k => old[k] = cur[k]);
    cur.alts = (cur.alts || []).concat(old);
    Object.assign(cur, plan, {pid: Date.now()});
    savePlanObj(t, cur);
  }
  toast(st.tab === 'lab' ? `Saved as a plan for ${t.n.replace(/ @ .*$/, '')}: open it from the Battle page${cur && !planEmpty(cur) ? '. Your old plan is still there too' : ''}.` : 'Saved as a new plan. Your old plan is still there too.');
  rerender();
}
// grade your own plan, step by step
function rateMyPlan(t) {
  const p = st.plans[t.n]; if (!p) return;
  const keyOf = name => { const x = alive().find(y => label(y.m) === name); return x ? x.k : null; };
  const steps = [];
  if (p.lead && keyOf(p.lead)) steps.push({type: 'switch', k: keyOf(p.lead)});
  for (const s of p.steps || []) {
    const k = s.mk || keyOf(s.me);
    if (!k) continue;
    if (s.kind === 'move') steps.push({type: 'move', k, mv: s.mv});
    else if (s.kind === 'switch') steps.push({type: 'switch', k});
  }
  if (!steps.length) { toast('Add some steps to the plan first.'); return; }
  const o = solveOpts();
  // the best option at each point may use anyone you're taking: your party plus whoever the plan uses
  const party = alive().filter(x => x.party).map(x => x.k);
  const req = solverReq(t, Object.assign({}, o, {box: true}), [...new Set(party.concat(steps.map(x => x.k)))]);
  req.opts.ms = 9000;
  mem.monPeek = false;
  openPeek('Plan review', `<div class="spop"><p class="mut">Checking every step against the best option at that point…</p><div class="solprog" id="rateProg"><span class="sbar"><i style="width:3%"></i></span></div></div>`);
  solverCall('rate', {req, steps, v: {}}, pr => { const b = $('#rateProg i'); if (b) b.style.width = Math.round(100 * (pr.p || 0)) + '%'; })
    .then(r => {
      const rows = r.steps.map((o2, n) => o2.skip ? `<div class="altrow"><span class="grd g-skip">Skipped</span><span class="mut">step ${n + 1} doesn't fit here (mon down or not in)</span></div>`
        : `<div class="altrow"><span class="grd g-${o2.grade.k}">${o2.grade.n}</span><span>${esc(o2.mine.txt)}</span><small class="mut">${o2.grade.k === 'best' ? '' : `best: ${esc(o2.best ? o2.best.txt : '?')} · ${deltaTxt(o2.delta)}`}</small></div>`).join('');
      const head = r.accuracy == null ? '' : `<div class="acc"><b>${r.accuracy}</b><span>accuracy</span></div>`;
      const end = r.end || {};
      openPeek('Plan review', `<div class="spop">${head}<p class="sm">${end.done === 'win' ? 'Your plan wins' : 'Your plan doesn\'t finish the fight as written'}${end.done === 'win' ? `, with a ${pctTxt(end.pAny || 0)} chance of losing a mon${end.sac >= 0.5 ? ` and ${Math.round(end.sac)} planned loss${end.sac >= 1.5 ? 'es' : ''}` : ''}` : ''}.</p>${rows}
        <p class="mut sm">Each step is graded by how much it adds to the "mons lost" total versus the best option at that point: Best, Excellent, Good, Inaccuracy, Mistake, Blunder. Your plan's own steps are followed, the AI's moves are its odds.</p></div>`);
    }).catch(e => toast('Review failed: ' + String(e).slice(0, 60)));
}
// clicks for the finder (returns true when handled)
function solverClick(tg, t) {
  const so = tg.closest('[data-sopt]');
  if (so) {
    const store = solveStore(); const o = solveOpts(); const v = so.dataset.sopt;
    if (v === 'shift' || v === 'relearn') o[v] = !!so.checked; else { const [k, val] = v.split(':'); o[k] = k === 'box' ? val === '1' : val; }
    store.opts = o; solveSave(store); renderSolveSlot(t); return true;
  }
  const sk = tg.closest('[data-sack]');
  if (sk) {
    const store = solveStore(), o = solveOpts(), keys = new Set(o.sacKeys || []);
    if (keys.has(sk.dataset.sack)) keys.delete(sk.dataset.sack); else keys.add(sk.dataset.sack);
    o.sacKeys = [...keys]; store.opts = o; solveSave(store); renderSolveSlot(t); return true;
  }
  const fx = tg.closest('[data-sfix]');
  if (fx) {
    const store = solveStore(), o = Object.assign(solveOpts(), JSON.parse(fx.dataset.sfix));
    store.opts = o; solveSave(store); if (!fx.dataset.long) mem.solveOpts = true;
    startSolve(t, fx.dataset.long ? {ms: o.box ? 28000 : 22000} : null); return true;
  }
  const act = tg.closest('[data-act]'); const a = act && act.dataset.act;
  if (a === 'solve') { startSolve(t); return true; }
  if (a === 'solvelong') { startSolve(t, {ms: solveOpts().box ? 28000 : 22000}); return true; }
  if (a === 'solveuse') { solveUse(t); return true; }
  if (a === 'solveopts') { mem.solveOpts = !mem.solveOpts; renderSolveSlot(t); return true; }
  if (a === 'rateplan') { rateMyPlan(t); return true; }
  const sp = tg.closest('[data-splan]');
  if (sp) { const store = solveStore(); if (store.res && store.res[t.n]) { store.res[t.n].pick = +sp.dataset.splan; solveSave(store); } renderSolveSlot(t); return true; }
  const ss = tg.closest('[data-sst]'); if (ss) { solveStepPop(t, +ss.dataset.sst); return true; }
  const sg = tg.closest('[data-ssgo]'); if (sg && !sg.disabled) { solveStepPop(t, +sg.dataset.ssgo); return true; }
  const sa = tg.closest('[data-salts]'); if (sa) { solveAlts(t, +sa.dataset.salts); return true; }
  const sc = tg.closest('[data-scalc]');
  if (sc) {
    const so2 = solveResult(t.n); const P = so2 && so2.res.plans[Math.min(so2.pick || 0, so2.res.plans.length - 1)]; const s = P && P.steps[+sc.dataset.scalc];
    if (s) { closePeek(); openCalc(s.foe, s.mk || undefined); }
    return true;
  }
  return false;
}
// ================= Lab: theorycraft hub for boss fights
// Pick a boss and the mons you'd use. Every number here is worst case: YOUR minimum roll against THEIR maximum roll
// (and a crit where it matters), from full HP, with the AI's real picks. Paralysis is treated as a chain: it costs
// you speed and a 25% chance of losing each turn, so anything that only works while you're faster is flagged.
const LAB_KEY = 'ekpocket.lab';
const LAB_BOSS = /Leader|Maxie|Archie|Tabitha|Shelly|Matt|Courtney|Red #|Brendan|May #|Wally|Elite|Champion|Steven|Wallace|Keegan/;
const L_PARA = ['Thunder Wave', 'Stun Spore', 'Glare'], L_SLEEP = ['Hypnosis', 'Sleep Powder', 'Spore', 'Sing', 'Lovely Kiss', 'Grass Whistle', 'Yawn'];
const L_PARA_SEC = {'Thunderbolt': 0.1, 'Thunder Punch': 0.1, 'Thunder Shock': 0.1, 'Spark': 0.3, 'Body Slam': 0.3, 'Lick': 0.3, 'Thunder': 0.3, 'Zap Cannon': 1, 'Dragon Breath': 0.3, 'Dragonbreath': 0.3, 'Force Palm': 0.3, 'Wild Charge': 0.1};
const L_BOOM = ['Explosion', 'Self-Destruct', 'Selfdestruct'];
const L_SETUP = {'Swords Dance': {atk: 2}, 'Dragon Dance': {atk: 1, spe: 1}, 'Bulk Up': {atk: 1, def: 1}, 'Howl': {atk: 1}, 'Meditate': {atk: 1}, 'Sharpen': {atk: 1},
  'Curse': {atk: 1, def: 1}, 'Belly Drum': {atk: 6}, 'Growth': {spa: 1}, 'Calm Mind': {spa: 1, spd: 1}, 'Tail Glow': {spa: 2}, 'Agility': {spe: 2},
  'Amnesia': {spd: 2}, 'Iron Defense': {def: 2}, 'Acid Armor': {def: 2}, 'Barrier': {def: 2}, 'Cosmic Power': {def: 1, spd: 1}};
const L_HEAL = ['Synthesis', 'Morning Sun', 'Moonlight', 'Recover', 'Softboiled', 'Milk Drink', 'Slack Off', 'Rest', 'Wish'];
const L_NOCONTACT = ['Earthquake', 'Magnitude', 'Rock Slide', 'Rock Throw', 'Rock Tomb', 'Bone Club', 'Bonemerang', 'Bone Rush', 'Self-Destruct', 'Explosion', 'Egg Bomb',
  'Sludge Bomb', 'Sludge', 'Poison Sting', 'Pin Missile', 'Twineedle', 'Spike Cannon', 'Gust', 'Shadow Ball', 'Swift', 'Hyper Beam', 'Tri Attack', 'Mud Shot', 'Mud-Slap',
  'Sand Tomb', 'Gunk Shot', 'Air Slash', 'Earth Power', 'Smog', 'Acid', 'Barrage', 'Spit Up', 'Present', 'Night Shade', 'Sonic Boom', 'Shadow Sneak'];
const AI_FLAG_TXT = [[1, 'Avoids useless moves'], [2, 'Clicks a move it sees kill you (+4)'], [4, 'Weighs move viability (status, setup, heals)'], [8, 'Likes setup and status on turn 1'],
  [16, 'Takes risky moves (Explosion, OHKO moves, high-crit)'], [32, 'Prefers its strongest move'], [64, 'Baton Pass'], [256, 'HP-aware']];

function labStore() { try { return JSON.parse(localStorage.getItem(LAB_KEY)) || {}; } catch (e) { return {}; } }
function labSave(o) { try { localStorage.setItem(LAB_KEY, JSON.stringify(o)); } catch (e) {} }
function labBosses() {
  const out = []; D.trainers.forEach((t, i) => { if (LAB_BOSS.test(t.n)) out.push(i); });
  return out.sort((a, b) => (TPOS[a] || 0) - (TPOS[b] || 0));
}
function labNextBoss() { const here = TPOS[st.ti] || 0, nb = labBosses().find(i => (TPOS[i] || 0) >= here && !beaten(D.trainers[i].n)); return nb != null ? nb : st.ti; }
function labBoss() { const s = labStore(); return s.ti != null && D.trainers[s.ti] ? D.trainers[s.ti] : D.trainers[labNextBoss()]; }
// short name and role for the boss strip
function bossName(t) {
  const br = (t.n.match(/\[([^\]]+)\]/) || [])[1], base = t.n.replace(/\s*\[[^\]]+\]/, '');
  const role = /^Leaders? /.test(base) ? 'Gym leader' : /^Elite Four/.test(base) ? 'Elite Four' : /Champion/.test(base) ? 'Champion' : /Magma/.test(base) ? 'Team Magma' : /Aqua/.test(base) ? 'Team Aqua'
    : /May|Brendan|Wally/.test(base) ? 'Rival' : /Red/.test(base) ? 'Trainer Red' : 'Boss';
  const n = base.replace(/^(Leaders?|Elite Four|Pokémon Trainer|Magma Admin|Aqua Admin|Magma Leader|Aqua Leader|Expert|Champion) /, '').replace(/^#\d+ /, '');
  return {n, sub: br ? `${role} · ${br}` : role};
}
function labPool(t) {
  const s = labStore(), keys = (s.pool || {})[t.n], al = alive();
  const pool = keys ? al.filter(x => keys.includes(x.k)) : al.filter(x => x.party);
  return pool.length ? pool : al.slice(0, 6);
}
const pctOf = (n, d) => d ? Math.round(1000 * n / d) / 10 : 0;
const lpct = v => v >= 100 ? '100%+' : (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + '%';

// one matchup, worst case for you
function labCell(x, t, j, boosts) {
  const f = fieldOf(t), o = meInput(x, t); if (boosts) o.boosts = addB(o.boosts, boosts);
  const r = L.run(o, foeInput(t.m[j], t, j), f), myHP = r.me.maxHP(), fHP = r.foe.maxHP();
  const picks = L.aiPicks(r.theirs, aiTarget(x, t), t.ai).map(p => p.z);
  let best = null;
  for (const z of r.mine) {
    if (z.err || z.status || !(z.lo > 0)) continue;
    const acc = moveInfo(z.name).acc || 100, k = Math.ceil(fHP / z.lo);
    if (!best || k < best.k || (k === best.k && (acc > best.acc || (acc === best.acc && z.lo > best.z.lo)))) best = {z, k, acc};
  }
  let worst = null, boom = null;
  for (const z of picks) {
    if (z.err || z.status || !(z.hi > 0)) continue;
    if (L_BOOM.includes(L.fixMove(z.name))) { boom = z; continue; }
    if (!worst || z.hi > worst.hi) worst = z;
  }
  const prioMe = best && best.z.prio > 0, prioThem = picks.some(z => z.prio > 0 && !z.status && z.hi > 0);
  const first = !prioThem && (prioMe || r.sMe > r.sFoe);
  const k = best ? best.k : Infinity, hi = worst ? worst.hi : 0, chi = worst ? worst.chi : 0;
  const before = n => first ? n - 1 : n;
  const winAt = isFirst => { const b = k === Infinity ? Infinity : (isFirst ? k - 1 : k); return {b, win: b !== Infinity && b * hi < myHP, safe: b !== Infinity && (b === 0 || chi + (b - 1) * hi < myHP)}; };
  const w = winAt(first);
  // status: anything in their picks that paralyses or sleeps you
  const names = picks.map(z => L.fixMove(z.name));
  const paraMv = names.filter(n => L_PARA.includes(n));
  const paraSec = picks.filter(z => L_PARA_SEC[L.fixMove(z.name)] && z.hi > 0).map(z => [L.fixMove(z.name), L_PARA_SEC[L.fixMove(z.name)]]);
  const staticHit = t.m[j].a === 'Static' && best && best.z.cat === 'Physical' && !L_NOCONTACT.includes(L.fixMove(best.z.name)) && !o.status;
  const sleepMv = names.filter(n => L_SLEEP.includes(n));
  const paraAny = (paraMv.length || paraSec.some(p => p[1] >= 0.3) || staticHit) && !o.status && x.m.ability !== 'Limber';
  // paralysis quarters your speed: does the win only hold while you're faster?
  const sPara = Math.floor(r.sMe / 4), flip = paraAny && first && !prioMe && sPara <= r.sFoe && !winAt(false).win;
  const pFull = (n => 1 - Math.pow(0.75, n))(Math.max(1, k === Infinity ? 1 : k));
  let v = !best ? 'lose' : w.win && w.safe && best.acc >= 100 && !flip && !sleepMv.length && !(paraAny && k > 1) ? 'clean'
    : w.win ? 'win' : (k <= Math.ceil(myHP / Math.max(1, hi)) + 1 ? 'trade' : 'lose');
  return {x, j, k, q: hi ? Math.ceil(myHP / hi) : Infinity, myHP, fHP, best, worst, boom, picks: picks.map(z => z.name), first, tie: r.sMe === r.sFoe, sMe: r.sMe, sFoe: r.sFoe,
    prioThem, taken: w.b === Infinity ? null : w.b * hi, hpLeft: w.b === Infinity ? 0 : Math.max(0, myHP - w.b * hi), win: w.win, safe: w.safe,
    para: {mv: paraMv, sec: paraSec, stat: staticHit, any: !!paraAny, flip, pFull}, sleep: sleepMv, v, r};
}

// the whole fight for this pool: cells, roles, ideas
async function labAnalyse(t, pool, progress) {
  const cells = {}, n = pool.length * t.m.length; let done = 0;
  for (const x of pool) for (let j = 0; j < t.m.length; j++) {
    cells[x.k + '|' + j] = labCell(x, t, j);
    if (++done % 8 === 0) { progress && progress(done / n); await new Promise(r => setTimeout(r)); }
  }
  const roles = {};
  for (const x of pool) {
    const row = t.m.map((m, j) => cells[x.k + '|' + j]), R = [];
    const clean = row.filter(c => c.v === 'clean'), wins = row.filter(c => c.v === 'win');
    // worst-case sweep from their lead, carrying damage
    let hp = row[0].myHP, sweep = 0;
    for (const c of row) { const b = c.k === Infinity ? Infinity : (c.first ? c.k - 1 : c.k), dmg = b * (c.worst ? c.worst.hi : 0); if (b === Infinity || dmg >= hp) break; hp -= dmg; sweep++; }
    if (sweep >= 2) R.push({kind: 'sweep', n: sweep, hp: pctOf(hp, row[0].myHP), txt: `Sweeps ${sweep} in a row from their lead, worst case (ends on ${lpct(pctOf(hp, row[0].myHP))})`});
    if (clean.length) R.push({kind: 'answer', js: clean.map(c => c.j), txt: `Crit-safe answer to ${clean.map(c => t.m[c.j].s).join(', ')}`});
    // safe switch-in: their likely hits do 25% max or less and nothing that statuses you
    const sw = row.filter(c => c.worst && pctOf(c.worst.hi, c.myHP) <= 25 && pctOf(c.worst.chi, c.myHP) < 50 && !c.para.mv.length && !c.sleep.length && !c.boom);
    if (sw.length) R.push({kind: 'pivot', js: sw.map(c => c.j), txt: `Safe switch-in vs ${sw.map(c => `${t.m[c.j].s} (max ${lpct(pctOf(c.worst.hi, c.myHP))})`).join(', ')}`});
    const mv = meInput(x, t).moves.map(m => L.fixMove(m));
    const setup = mv.find(m => L_SETUP[m]), heal = mv.find(m => L_HEAL.includes(m));
    if (setup) {
      const win = row.filter(c => c.worst && pctOf(c.worst.hi, c.myHP) <= (heal ? 45 : 22) && !c.para.mv.length && !c.sleep.length && !c.boom);
      for (const c of win.slice(0, 2)) {
        const b1 = labCell(x, t, c.j, L_SETUP[setup]), b2 = labCell(x, t, c.j, addB(L_SETUP[setup], L_SETUP[setup]));
        R.push({kind: 'setup', j: c.j, mv: setup, txt: `Setup window: ${setup} on ${t.m[c.j].s} (its max is ${lpct(pctOf(c.worst.hi, c.myHP))} a turn${heal ? `, ${heal} to undo it` : ''}). At +1 it needs ${b1.k === Infinity ? '–' : b1.k} hit${b1.k === 1 ? '' : 's'} at min, at +2 ${b2.k === Infinity ? '–' : b2.k}.`,
          gain: (c.k - b2.k)});
      }
    }
    const ty = L.typesOf(meInput(x, t).species), ab = x.m.ability, it = meInput(x, t).item || '';
    const tw = t.m.some(m => m.m.some(n => L_PARA.includes(L.fixMove(n))));
    if (tw && (ty.includes('Ground') || ab === 'Limber' || /Lum|Cheri/.test(it))) R.push({kind: 'absorb', txt: ty.includes('Ground') ? 'Immune to Thunder Wave (Ground-type): your answer to their paralysis' : ab === 'Limber' ? "Limber: can't be paralysed" : `${it} cures the first paralysis`});
    if (t.m.some(m => m.m.some(n => L_SLEEP.includes(L.fixMove(n)))) && (['Insomnia', 'Vital Spirit'].includes(ab) || /Lum|Chesto/.test(it))) R.push({kind: 'absorb', txt: ['Insomnia', 'Vital Spirit'].includes(ab) ? `${ab}: can't be put to sleep` : `${it} wakes it from the first sleep`});
    if (ab === 'Intimidate') { const phys = row.filter(c => c.worst && c.worst.cat === 'Physical'); if (phys.length) R.push({kind: 'pivot', txt: `Intimidate pivot: cuts ${phys.map(c => t.m[c.j].s).join(', ')}'s physical hits by a third`}); }
    const absorbs = {'Volt Absorb': 'Electric', 'Water Absorb': 'Water', 'Flash Fire': 'Fire', 'Levitate': 'Ground'};
    if (absorbs[ab]) { const hit = row.filter(c => c.worst && c.worst.type === absorbs[ab]); if (hit.length) R.push({kind: 'pivot', txt: `${ab}: free switch into ${hit.map(c => `${t.m[c.j].s}'s ${shortMv(c.worst.name)}`).join(', ')}`}); }
    const cripple = mv.filter(m => L_PARA.includes(m) || L_SLEEP.includes(m));
    if (cripple.length) { const hard = row.filter(c => c.v !== 'clean' && !c.first); if (hard.length) R.push({kind: 'status', txt: `${cripple[0]} turns fights you'd lose on speed: try it on ${hard.slice(0, 3).map(c => t.m[c.j].s).join(', ')}`}); }
    if (!clean.length) {
      const rk = {clean: 0, win: 1, trade: 2, lose: 3}, mg = c => (c.k === Infinity ? 99 : c.k) - (c.q === Infinity ? 99 : c.q), b = row.slice().sort((a, c) => rk[a.v] - rk[c.v] || mg(a) - mg(c))[0];
      if (b && b.best) R.push({kind: 'best', txt: `Best shot: ${t.m[b.j].s} (${V_TXT[b.v].toLowerCase()}: ${b.k} hit${b.k === 1 ? '' : 's'} at your min, it needs ${b.q === Infinity ? 'more than you have' : b.q} at its max)`});
    }
    roles[x.k] = {R, clean: clean.length, wins: wins.length};
  }
  return {t, pool, cells, roles, ideas: labIdeas(t, pool, cells, roles)};
}

function labIdeas(t, pool, cells, roles) {
  const I = [], nm = j => t.m[j].s, rank = {clean: 0, win: 1, trade: 2, lose: 3};
  const col = j => pool.map(x => cells[x.k + '|' + j]).sort((a, b) => rank[a.v] - rank[b.v] || (b.hpLeft / b.myHP) - (a.hpLeft / a.myHP));
  // lead
  const lead = col(0)[0];
  if (lead) I.push({tone: lead.v === 'clean' ? 'good' : 'ok', title: `Lead ${label(lead.x.m)} into ${nm(0)}`, body: `${lead.first ? 'Moves first' : 'Moves second'}, ${shortMv(lead.best ? lead.best.z.name : '—')} needs ${lead.k === Infinity ? '—' : lead.k} hit${lead.k === 1 ? '' : 's'} at your min roll, and ${nm(0)}'s best hit does ${lead.worst ? lpct(pctOf(lead.worst.hi, lead.myHP)) : '0%'} at max${lead.worst ? ` (${lpct(pctOf(lead.worst.chi, lead.myHP))} on a crit)` : ''}.${lead.v === 'clean' ? ' Crit-safe.' : lead.safe ? '' : ' A crit could swing it, so plan a switch-out.'}`, cell: lead});
  // each foe: best answer, or what to do when there's none
  t.m.forEach((m, j) => {
    const c = col(j), top = c[0];
    if (!top) return;
    if (top.v !== 'clean') {
      const setups = pool.flatMap(x => roles[x.k].R.filter(r => r.kind === 'setup' && r.j === j).map(r => `${label(x.m)}: ${r.mv}`));
      const st2 = pool.filter(x => roles[x.k].R.some(r => r.kind === 'status'));
      I.push({tone: 'bad', title: `No crit-safe answer to ${m.s}`, body: `Closest is ${label(top.x.m)} (${top.v === 'win' ? 'wins, with crit or status risk' : top.v === 'trade' ? 'a trade' : 'loses'}). Ways round it: ${[
        setups.length && `set up first (${setups.join(', ')})`, st2.length && `cripple it with ${st2.map(x => label(x.m)).join(' or ')}`,
        'chip it with one mon and finish it with another (the finisher only needs your min roll on what\'s left)', 'or bait a move with a mon at low HP and switch to one that\'s immune'].filter(Boolean).join('; ')}.`, cell: top});
    } else if (c.filter(z => z.v === 'clean').length === 1) I.push({tone: 'ok', title: `Only one clean answer to ${m.s}: ${label(top.x.m)}`, body: `Keep ${label(top.x.m)} healthy for it. ${top.first ? 'It moves first' : 'It takes a hit first'} and ends on about ${lpct(pctOf(top.hpLeft, top.myHP))} worst case.`, cell: top});
    if (top.boom) I.push({tone: 'bad', title: `${m.s} has ${shortMv(top.boom.name)}`, body: `Max ${lpct(pctOf(top.boom.hi, top.myHP))} to ${label(top.x.m)}. Kill it before it gets a turn, or face it with a Ghost or a mon you can afford to lose.`});
  });
  // paralysis watch
  const twUsers = t.m.map((m, j) => [m, j]).filter(([m]) => m.m.some(n => L_PARA.includes(L.fixMove(n))));
  if (twUsers.length) {
    const fix = pool.filter(x => roles[x.k].R.some(r => r.kind === 'absorb' && /paral|Thunder Wave/.test(r.txt)));
    I.push({tone: 'bad', title: `Paralysis: ${twUsers.map(([m]) => m.s).join(', ')} carr${twUsers.length > 1 ? 'y' : 'ies'} ${[...new Set(twUsers.flatMap(([m]) => m.m.filter(n => L_PARA.includes(L.fixMove(n)))))].join('/')}`,
      body: `Paralysis chains: your speed drops to a quarter and you lose 25% of turns (58% chance of at least one full para over 3 turns, 76% over 5). Anything that only wins because it's faster stops working. ${fix.length ? `Your fix: ${fix.map(x => label(x.m)).join(', ')}.` : 'You have no Ground-type, Limber or Lum/Cheri Berry in this pool: kill the Thunder Wave users first, or give someone a Cheri Berry.'}`});
  }
  // hidden gems: mons that aren't sweepers but still have a job
  for (const x of pool) {
    const ro = roles[x.k]; if (ro.R.some(r => r.kind === 'sweep')) continue;
    const job = ro.R.find(r => r.kind === 'answer' || r.kind === 'setup' || r.kind === 'pivot' || r.kind === 'absorb');
    if (job) I.push({tone: 'gem', title: `Don't overlook ${label(x.m)}`, body: job.txt + '.'});
  }
  return I;
}

// ---------- UI ----------
function renderLab() {
  const el = $('#v-lab'); if (!el) return;
  if (!st.save && !alive().length) { el.innerHTML = `<div class="card"><b>Lab</b><p class="mut">Load your save to theorycraft boss fights with your own mons.</p><button class="btn pri" data-act="load">Load .sav</button></div>`; return; }
  const t = labBoss(), s = labStore(), sub = s.sub || 'grid', pool = labPool(t);
  const bosses = labBosses(), here = st.ti, pk = new Set(pool.map(x => x.k));
  // boss strip: swipe or use the arrows; next boss tagged, beaten ones faded
  const list = bosses.includes(here) ? bosses : [here].concat(bosses), nextI = labNextBoss();
  const ace = x => x.m.reduce((a, b) => (b.l > a.l ? b : a), x.m[0]);
  const f = fieldOf(t), cap = leaderCap(t), ti = TIDX[t.n];
  let h = `<div class="card labhd"><div class="bossbar"><button class="bnav" data-bossstep="-1" aria-label="Previous boss">‹</button><div class="bosses" id="bossScroll">${list.map(i => {
      const b = D.trainers[i], sn = bossName(b);
      return `<button class="bossc ${i === ti ? 'on' : ''} ${beaten(b.n) ? 'done' : ''}" data-boss="${i}">${i === nextI ? '<em>Next</em>' : beaten(b.n) ? '<em>Beaten</em>' : ''}${spr(ace(b).s, 46)}<b>${esc(sn.n)}</b><small>${esc(i === here && !bosses.includes(here) ? 'This fight' : sn.sub)}</small></button>`;
    }).join('')}</div><button class="bnav" data-bossstep="1" aria-label="Next boss">›</button></div>
    <div class="bossinfo"><h3>${esc(t.n)}</h3><span class="mut">${esc(t.a || '')}</span>
      <div class="bossteam">${t.m.map(m => `<span>${spr(m.s, 40)}Lv${m.l}</span>`).join('')}</div>
      <div class="bchips">${cap ? `<span>Cap Lv${cap}</span>` : ''}${f.weather ? `<span>${esc(f.weather)}</span>` : ''}${f.doubles || t.d ? '<span>Doubles</span>' : ''}${t.ai & 2 ? '<span>Sees kills</span>' : '<span>Random AI</span>'}${t.ai & 8 ? '<span>Setup turn 1</span>' : ''}${t.ai & 16 ? '<span>Risky</span>' : ''}${beaten(t.n) ? '<span>Beaten</span>' : ''}</div></div>
    <details class="labmons" ${s.monsOpen ? 'open' : ''}><summary data-labmons><span class="f">Your mons (${pool.length})</span>${pool.slice(0, 8).map(x => spr(x.m.species, 28)).join('')}${pool.length > 8 ? `<span class="mut sm">+${pool.length - 8}</span>` : ''}<em>Change</em></summary>
    <div class="labpool" style="margin-top:8px">${alive().map(x => `<button class="lpm ${pk.has(x.k) ? 'on' : ''}" data-labk="${x.k}">${spr(x.m.species, 26)}<span>${esc(label(x.m))}</span></button>`).join('')}</div>
    <div class="row wrap" style="margin-top:6px"><button class="btn sm" data-labset="party">Party</button><button class="btn sm" data-labset="all">Whole box</button></div></details></div>
    <div class="seg labsub">${[['grid', 'Matchups'], ['mons', 'Your mons'], ['ideas', 'Ideas'], ['finder', 'Plan finder'], ['learn', 'Learn']].map(([k, n]) => `<button class="${sub === k ? 'on' : ''}" data-labsub="${k}">${n}</button>`).join('')}</div>
    <div id="labBody"></div>`;
  el.innerHTML = h;
  const sc = $('#bossScroll'), on = sc && sc.querySelector('.bossc.on'); if (on) sc.scrollLeft = on.offsetLeft - (sc.clientWidth - on.offsetWidth) / 2;
  drawLabBody(t, pool, sub);
}
function labSig(t, pool) { return t.n + '|' + pool.map(x => x.k + ':' + meInput(x, t).level + ':' + meInput(x, t).moves.join(',') + ':' + (meInput(x, t).item || '')).join(';'); }
async function drawLabBody(t, pool, sub) {
  const box = $('#labBody'); if (!box) return;
  if (sub === 'finder') { box.innerHTML = `<div data-tix="${TIDX[t.n]}">${solverCard(t)}</div>`; return; }
  const sig = labSig(t, pool);
  if (!mem.lab || mem.lab.sig !== sig) {
    if (mem.labBusy === sig) return;
    mem.labBusy = sig; box.innerHTML = `<div class="card"><p class="mut">Working out ${pool.length * t.m.length} matchups…</p><div class="solprog"><i id="labProg" style="width:0%"></i></div></div>`;
    const A = await labAnalyse(t, pool, p => { const b = $('#labProg'); if (b) b.style.width = Math.round(100 * p) + '%'; });
    mem.labBusy = null; mem.lab = {sig, A};
    if (st.tab !== 'lab' || labBoss() !== t) return;
  }
  const A = mem.lab.A;
  box.innerHTML = sub === 'grid' ? labGrid(A) : sub === 'mons' ? labMons(A) : sub === 'ideas' ? labIdeasHtml(A) : labLearn(A);
}
const V_TXT = {clean: 'Crit-safe win', win: 'Wins, some risk', trade: 'Trade', lose: 'Loses'};
function labGrid(A) {
  const {t, pool, cells} = A;
  let h = `<div class="card"><p class="sm mut" style="margin:0 0 8px">Each square: <b>your hits to KO at your min roll</b> / <b>their hits to KO you at their max</b>. ▲ you move first. Tap a square for the numbers.</p>
    <div class="lgrid" style="grid-template-columns:76px repeat(${t.m.length},minmax(0,1fr))"><span></span>${t.m.map((m, j) => `<span class="lgh">${spr(m.s, 34)}<small>${esc(m.s)}</small></span>`).join('')}`;
  for (const x of pool) {
    h += `<span class="lgr">${spr(x.m.species, 30)}<small>${esc(label(x.m))}</small></span>`;
    t.m.forEach((m, j) => { const c = cells[x.k + '|' + j]; h += `<button class="lc v-${c.v}" data-labc="${x.k}|${j}"><b>${c.k === Infinity ? '–' : c.k}/${c.q === Infinity ? '∞' : c.q}</b><i>${c.first ? '▲' : ''}${c.para.any ? ' P' : ''}${c.sleep.length ? ' S' : ''}</i></button>`; });
  }
  h += `</div><div class="lleg"><span class="v-clean">Crit-safe win</span><span class="v-win">Wins, some risk</span><span class="v-trade">Trade</span><span class="v-lose">Loses</span><span class="mut">P paralysis risk · S sleep risk</span></div></div>`;
  return h;
}
function labCellPop(A, key) {
  const c = A.cells[key]; if (!c) return;
  const t = A.t, m = t.m[c.j], nm = label(c.x.m);
  const b = c.best, w = c.worst;
  const lines = [];
  lines.push(`<p><b>Speed:</b> ${c.sMe} vs ${c.sFoe}. ${c.prioThem ? 'They have priority, so they hit first.' : c.first ? `${esc(nm)} moves first.` : c.tie ? 'Speed tie: count it as moving second.' : `${esc(m.s)} moves first.`}</p>`);
  lines.push(b ? `<p><b>Your best:</b> ${esc(shortMv(b.z.name))} ${b.z.lo}–${b.z.hi} HP (${lpct(pctOf(b.z.lo, c.fHP))}–${lpct(pctOf(b.z.hi, c.fHP))}). At your <b>min roll</b> that's ${c.k} hit${c.k === 1 ? '' : 's'}.${b.acc < 100 ? ` ${b.acc}% accurate: ${lpct(100 * (1 - Math.pow(b.acc / 100, c.k)))} chance of a miss somewhere.` : ''}</p>` : `<p><b>You can't damage it</b> with this moveset.</p>`);
  lines.push(w ? `<p><b>Their worst:</b> ${esc(shortMv(w.name))} max ${w.hi} HP (${lpct(pctOf(w.hi, c.myHP))}), crit ${w.chi} (${lpct(pctOf(w.chi, c.myHP))}). At <b>max roll</b> it needs ${c.q} hit${c.q === 1 ? '' : 's'}.</p>` : `<p><b>None of its likely moves damage you.</b></p>`);
  lines.push(`<p><b>The AI picks from:</b> ${c.picks.map(n => esc(shortMv(n))).join(', ') || '–'}</p>`);
  if (c.taken != null) lines.push(`<p><b>Worst case:</b> you take ${c.taken} (${lpct(pctOf(c.taken, c.myHP))}) before it goes down, ending on ${lpct(pctOf(c.hpLeft, c.myHP))}. ${c.safe ? 'A crit along the way still doesn\'t kill you.' : '<b>A crit along the way could kill you.</b>'}</p>`);
  if (c.para.any) lines.push(`<p class="warn"><b>Paralysis:</b> ${[c.para.mv.length && c.para.mv.join('/'), ...c.para.sec.filter(p => p[1] >= 0.1).map(p => `${p[0]} ${Math.round(100 * p[1])}%`), c.para.stat && 'Static on contact (30%)'].filter(Boolean).join(', ')}. Paralysed you're at ${Math.floor(c.sMe / 4)} speed and lose 25% of turns (${lpct(100 * c.para.pFull)} chance of at least one full para over ${Math.max(1, c.k === Infinity ? 1 : c.k)} turn${c.k === 1 ? '' : 's'}).${c.para.flip ? ' <b>This win only works while you\'re faster: paralysis flips it.</b>' : ''}</p>`);
  if (c.sleep.length) lines.push(`<p class="warn"><b>Sleep:</b> ${c.sleep.join('/')} can put you out for 2–5 turns.</p>`);
  if (c.boom) lines.push(`<p class="warn"><b>${esc(shortMv(c.boom.name))}:</b> max ${lpct(pctOf(c.boom.hi, c.myHP))}.</p>`);
  openSheet(`${nm} vs ${m.s}`, `<div class="lpop"><div class="solsum ${c.v === 'clean' ? 'good' : c.v === 'win' ? 'ok' : 'bad'}"><b>${V_TXT[c.v]}</b></div>${lines.join('')}
    <div class="row wrap"><button class="btn sm pri" data-labcalc="${key}">Open in calc</button></div></div>`);
}
function labMons(A) {
  const {t, pool, roles} = A;
  const sorted = pool.slice().sort((a, b) => (roles[b.k].clean * 2 + roles[b.k].wins) - (roles[a.k].clean * 2 + roles[a.k].wins));
  return sorted.map(x => {
    const ro = roles[x.k], row = t.m.map((m, j) => A.cells[x.k + '|' + j]);
    return `<div class="card lmon"><div class="lmh">${spr(x.m.species, 44)}<div><b>${esc(label(x.m))}</b> <span class="mut">Lv${meInput(x, t).level}</span><div class="lmr">${row.map(c => `<span class="lc v-${c.v}" title="${esc(t.m[c.j].s)}">${spr(t.m[c.j].s, 22)}</span>`).join('')}</div></div></div>
      ${ro.R.some(r => r.kind !== 'best') || ro.R.length ? `<ul class="lroles">${ro.R.map(r => `<li class="r-${r.kind}">${esc(r.txt)}</li>`).join('')}</ul>` : `<p class="mut sm">No clear job in this fight with its current moves. Check its Heart Scale moves, or use it as a pivot after a KO.</p>`}</div>`;
  }).join('');
}
function labIdeasHtml(A) {
  if (!A.ideas.length) return `<div class="card"><p class="mut">Nothing stands out. Try more mons, or the Plan finder.</p></div>`;
  return A.ideas.map(i => `<div class="card lidea t-${i.tone}"><b>${esc(i.title)}</b><p>${esc(i.body)}</p>${i.cell ? `<button class="btn sm" data-labc="${i.cell.x.k}|${i.cell.j}">See the numbers</button>` : ''}</div>`).join('')
    + `<div class="card"><p class="sm mut" style="margin:0">These come from worst-case 1v1 numbers. The Plan finder plays the whole fight out, switches and AI included.</p><button class="btn sm" data-labsub="finder">Open the Plan finder</button></div>`;
}
function labLearn(A) {
  const {t, cells, pool} = A;
  const tw = t.m.filter(m => m.m.some(n => L_PARA.includes(L.fixMove(n)))), crit = n => lpct(100 * (1 - Math.pow(15 / 16, n)));
  const flags = AI_FLAG_TXT.filter(([b]) => t.ai & b).map(([, s]) => s);
  const L2 = [
    ['Plan on min vs max', `Damage rolls run from 85% to 100%. A 2HKO on your best roll can be a 3HKO on your worst, so everything in the Lab uses your minimum and their maximum. If it works there, it works every time.`],
    ['Crits', `Each hit has a 1 in 16 crit chance (high-crit moves 1 in 8). A crit does double damage and ignores your Defense boosts and their Attack drops. Over 2 of their hits that's ${crit(2)} for at least one, over 4 it's ${crit(4)}, over 6 it's ${crit(6)}. Fewer turns in front of them is the best crit protection.`],
    [`How ${t.n.replace(/^Leader /, '')}'s AI picks`, `${flags.length ? flags.join('. ') + '.' : 'Picks randomly from moves that work.'} ${t.ai & 2 ? 'Because a kill it can see gets +4, you can choose which move it clicks.' : ''}`],
    ['Switching costs a hit', `When you switch, the incoming mon takes the move the AI picked against the mon leaving. Switch into a mon that resists or is immune to that move, and the switch is close to free.`],
    ['Baiting the AI', `Leave a mon at an HP where only one of their moves kills it. The AI sees the kill and clicks it, so switch to a mon that's immune (Ground vs Electric, Ghost vs Normal and Fighting, Flying or Levitate vs Ground, Flash Fire, Volt and Water Absorb).`],
    ['Setup windows', `A Growth or Swords Dance turn is only free if their max hit times the turns you spend is less than your HP, and they can't status you. The "Your mons" tab marks each window and how many hits you'd need after +1 and +2.`],
    ['Speed', `Speed ties are 50/50, so count them as moving second. Quick Claw gives a 20% chance to go first. Paralysis cuts speed to a quarter. Priority moves (Quick Attack, Mach Punch, Extreme Speed, Fake Out) go first whatever the speed.`],
    ['When to sacrifice', `A planned sacrifice gets you a free switch into their next mon and you choose who goes. A 15% crit roll you didn't plan for chooses for you. If no line is safe, losing your least useful mon on purpose often beats risking your best one.`],
  ];
  if (tw.length) L2.splice(1, 0, ['Paralysis chains', `${tw.map(m => m.s).join(', ')} can paralyse you. Paralysed, you lose 25% of turns and your speed drops to a quarter, so one Thunder Wave can turn a clean sweep into a chain of lost turns: ${lpct(100 * (1 - Math.pow(0.75, 3)))} chance of at least one full para over 3 turns. Ground-types and Limber can't be Thunder Waved, a mon that already has a status can't be paralysed, and Lum or Cheri cures it once.`]);
  // test yourself: a random matchup from this fight
  const keys = Object.keys(cells), qk = mem.labQ && cells[mem.labQ] ? mem.labQ : (mem.labQ = keys[Math.floor(Math.random() * keys.length)]);
  const q = cells[qk], sc = labStore().score || {right: 0, total: 0};
  return `<div class="card lquiz"><b>Test yourself</b><span class="mut sm"> ${sc.right}/${sc.total} right so far</span>
      <p>${esc(label(q.x.m))} vs ${esc(t.m[q.j].s)}, 1v1 from full HP. What happens, worst case?</p>
      <div class="lqa">${['clean', 'win', 'trade', 'lose'].map(v => `<button class="btn sm" data-labq="${v}">${V_TXT[v]}</button>`).join('')}</div><div id="labQA"></div></div>`
    + L2.map(([h, b]) => `<details class="card llearn"><summary><b>${esc(h)}</b></summary><p>${esc(b)}</p></details>`).join('')
    + (((st.plans[t.n] || {}).steps || []).length ? `<div class="card"><p class="sm" style="margin:0 0 8px">Grade your own plan for this fight, move by move.</p><button class="btn sm pri" data-act="rateplan" data-tix="${TIDX[t.n]}">Rate my plan</button></div>` : '');
}
function labClick(tg) {
  const s = labStore(), t = labBoss();
  if (tg.closest('[data-labmons]')) { s.monsOpen = !tg.closest('details').open; labSave(s); return false; }
  const bc = tg.closest('[data-boss]');
  if (bc) { s.ti = +bc.dataset.boss; labSave(s); mem.labQ = null; renderLab(); return true; }
  const bst = tg.closest('[data-bossstep]');
  if (bst) { const here = st.ti, bl = labBosses(), list = bl.includes(here) ? bl : [here].concat(bl), i = list.indexOf(TIDX[t.n]); const ni = list[Math.max(0, Math.min(list.length - 1, i + +bst.dataset.bossstep))];
    if (ni != null) { s.ti = ni; labSave(s); mem.labQ = null; renderLab(); } return true; }
  const k = tg.closest('[data-labk]');
  if (k) { const pool = labPool(t).map(x => x.k), i = pool.indexOf(k.dataset.labk); if (i >= 0) pool.splice(i, 1); else pool.push(k.dataset.labk); s.pool = Object.assign(s.pool || {}, {[t.n]: pool}); labSave(s); renderLab(); return true; }
  const set = tg.closest('[data-labset]');
  if (set) { s.pool = Object.assign(s.pool || {}, {[t.n]: (set.dataset.labset === 'all' ? alive() : alive().filter(x => x.party)).map(x => x.k)}); labSave(s); renderLab(); return true; }
  const sb = tg.closest('[data-labsub]');
  if (sb) { s.sub = sb.dataset.labsub; labSave(s); renderLab(); window.scrollTo({top: 0}); return true; }
  const c = tg.closest('[data-labc]');
  if (c && mem.lab) { labCellPop(mem.lab.A, c.dataset.labc); return true; }
  const lc = tg.closest('[data-labcalc]');
  if (lc) { const v = lc.dataset.labcalc, i = v.lastIndexOf('|'); openCalc(+v.slice(i + 1), v.slice(0, i), t); return true; }
  const qa = tg.closest('[data-labq]');
  if (qa && mem.lab) {
    const q = mem.lab.A.cells[mem.labQ]; if (!q) return true;
    const ok = qa.dataset.labq === q.v, sc = s.score || {right: 0, total: 0}; sc.total++; if (ok) sc.right++; s.score = sc; labSave(s);
    const b = q.best, w = q.worst;
    $('#labQA').innerHTML = `<div class="solsum ${ok ? 'good' : 'bad'}"><b>${ok ? 'Right' : 'Not quite'}: ${V_TXT[q.v]}</b><span>${b ? `${esc(shortMv(b.z.name))} needs ${q.k} at your min` : "You can't damage it"}; ${w ? `${esc(shortMv(w.name))} needs ${q.q} at their max (crit ${lpct(pctOf(w.chi, q.myHP))})` : 'it can\'t hurt you'}; ${q.first ? 'you move first' : 'it moves first'}${q.para.flip ? '; paralysis flips it' : ''}.</span></div>
      <button class="btn sm" data-labnext>Next one</button>`;
    $$('.lqa button').forEach(x => x.disabled = true); return true;
  }
  if (tg.closest('[data-labnext]')) { mem.labQ = null; renderLab(); return true; }
  return false;
}
// ================= doubles calc: both of their mons against both of yours, at once
// One fight = one trainer (Twins, Norman, Tate & Liza...) or a tag pair (two trainers who see you together, each sending only
// their own mons), plus Steven on your side at the Space Center. Slots, HP, boosts and status are kept per fight.
const DX_NODROP = ['Clear Body', 'Hyper Cutter', 'White Smoke'];
const DX_RULES = [
  ['Spread moves', 'Rock Slide, Surf, Heat Wave, Icy Wind, Razor Leaf and the like hit both foes at half damage while both are up, and full damage on a lone mon.'],
  ['Hits everyone', 'Earthquake, Magnitude, Explosion and Self-Destruct also hit the user\'s partner, at full damage.'],
  ['Screens', 'Reflect and Light Screen cut damage by a third, not half, while both mons on that side are up.'],
  ['AI targets', 'Each foe scores its moves against each of your mons separately, with fresh rolls, then hits the mon where its best score is highest. A kill it can see beats everything. With no kill on either, the target is a coin flip.'],
  ['AI kill check', 'It sees kills with spread moves at the halved damage, and never counts crits.'],
  ['Retargeting', 'If its target faints before it moves, the hit goes to your other mon instead.'],
  ['Lightning Rod', 'Draws single-target Electric moves from the other side, Thunder Wave included. No immunity in Gen 3: the Lightning Rod mon takes the hit. The AI doesn\'t see this coming.'],
  ['Intimidate', 'Lowers the Attack of both mons on the other side when it comes in.'],
  ['Plus and Minus', 'A Plus mon next to a Minus mon gets 1.5x Special Attack (counted here as +1 SpA, the same multiplier).'],
  ['Follow Me', 'Moves at +3 priority; that turn, every single-target move from your side hits the Follow Me user.'],
  ['Next mon', 'After a KO, the switch-in AI checks a random one of your two mons, so who comes in can depend on which it looked at. Shown as "if it reads X".'],
  ['Tag battles', 'Each trainer only sends their own mons into their own slot. When one runs out, the other fights on alone.'],
];

function dblFight(t) {
  if (t.tp == null) return {home: t, foes: [t], sides: null, ally: t.ally || null};
  const i = TIDX[t.n], a = D.trainers[Math.min(i, t.tp)], b = D.trainers[Math.max(i, t.tp)];
  const sw = !!((st.battle[a.n] || {}).dbl || {}).sw;
  return {home: a, foes: [a, b], sides: sw ? [b, a] : [a, b], ally: a.ally || b.ally || null};
}
const dxDead = tt => new Set(st.fainted[tt.n] || []);
const dxRef = (tt, j) => `${TIDX[tt.n]}:${j}`;
function dxCfg(F) { const b = bat(F.home, true); return b.dbl || (b.dbl = {}); }
// Steven's mons on your side (Space Center): treated like your own in the calc, but he picks his own moves
function dxAlly(F, i) {
  const m = F.ally && F.ally[i]; if (!m) return null;
  return {k: 'ally:' + i, ally: true, m: {species: m.s, level: m.l, nature: m.n, ability: m.a, item: '', moves: m.m.slice(), status: ''}};
}
function dxMon(F, k) { if (!k) return null; if (k.startsWith('ally:')) return dxAlly(F, +k.slice(5)); return alive().find(x => x.k === k) || null; }
// their two slots: what's stored, or the leads the first time; a slot whose mon fainted waits for you to say who came in
function dxFoeSlots(F) {
  const cfg = dxCfg(F);
  if (!cfg.foe) {
    if (F.sides) cfg.foe = F.sides.map(tt => { const dd = dxDead(tt), j = tt.m.findIndex((_, q) => !dd.has(q)); return j < 0 ? null : dxRef(tt, j); });
    else { const tt = F.home, dd = dxDead(tt), al = tt.m.map((_, q) => q).filter(q => !dd.has(q)); cfg.foe = [al[0], al[1]].map(j => j == null ? null : dxRef(tt, j)); }
  }
  return [0, 1].map(s => {
    const r = cfg.foe[s]; if (!r) return null;
    const [ti, j] = r.split(':').map(Number), tt = D.trainers[ti];
    if (!tt || !tt.m[j] || !F.foes.includes(tt) || (F.sides && F.sides[s] !== tt)) return null;
    return {tt, ti, j, m: tt.m[j], dead: dxDead(tt).has(j)};
  });
}
function dxMySlots(F) {
  const cfg = dxCfg(F);
  if (!cfg.me) {
    const am = activeMon(), all = alive();
    const k0 = am ? am.k : all[0] ? all[0].k : null;
    const k1 = F.ally ? 'ally:0' : ((all.find(x => x.party && x.k !== k0) || all.find(x => x.k !== k0)) || {}).k || null;
    cfg.me = [k0, k1];
  }
  return cfg.me.map(k => dxMon(F, k));
}
// who comes in when slot s loses its mon: the Gen 3 switch AI, once per mon of yours it might be reading (it picks one at random)
function dxNext(F, fs, ms, s) {
  const cur = fs[s]; if (!cur) return null;
  const tt = cur.tt, dd = dxDead(tt), other = fs[1 - s];
  const excl = new Set(dd); excl.delete(cur.j);
  if (other && other.tt === tt && !other.dead) excl.add(other.j);
  const left = tt.m.map((_, q) => q).filter(q => q !== cur.j && !excl.has(q));
  if (!left.length) return {none: true, tt};
  const w = fieldOf(F.home).weather, out = new Map();
  const readers = ms.filter(Boolean);
  for (const x of readers) {
    const o = meInput(x, F.home);
    const nx = L.nextMon(tt.m, excl, cur.j, {species: o.species, ability: o.ability}, w);
    const j = nx && !excl.has(nx.idx) && nx.idx !== cur.j ? nx.idx : left[0];
    const e = out.get(j) || {j, p: 0, reads: [], move: nx && nx.move};
    e.p += 1 / readers.length; e.reads.push(label(x.m)); out.set(j, e);
  }
  return {tt, list: [...out.values()].sort((a, b) => b.p - a.p), left};
}
function dxInputs(F, fs, ms) {
  const home = F.home, cfg = dxCfg(F), intim = cfg.intim !== false;
  const foeI = fs.filter(s => s && !s.dead && s.m.a === 'Intimidate').length;
  const meO = ms.map(x => x ? meInput(x, home) : null);
  const myI = meO.filter(o => o && o.ability === 'Intimidate').length;
  meO.forEach(o => { if (!o) return; o.src = {}; if (intim && foeI && !DX_NODROP.includes(o.ability)) { o.boosts = addB(o.boosts, {atk: -foeI}); o.src.atk = 'Intimidate'; } });
  const plusMinus = arr => { const ab = arr.map(o => o && o.ability); arr.forEach((o, i) => { if (!o) return; const p = ab[1 - i]; if ((o.ability === 'Plus' && p === 'Minus') || (o.ability === 'Minus' && p === 'Plus')) { o.boosts = addB(o.boosts, {spa: 1}); o.src.spa = o.ability; } }); };
  plusMinus(meO);
  const foeO = fs.map(s => {
    if (!s || s.dead) return null;
    const o = foeInput(s.m, s.tt, s.j); o.src = {};
    if (intim && myI && !DX_NODROP.includes(o.ability)) { o.boosts = addB(o.boosts, {atk: -myI}); o.src.atk = 'Intimidate'; }
    return o;
  });
  plusMinus(foeO);
  return {meO, foeO};
}
function dxField(F) {
  const f = fieldOf(F.home), pf = bat(F.home).f;
  if (pf.weather != null) f.weather = pf.weather || undefined;
  return f;
}
// every move both ways for each of your mons against each of theirs. Your moves are halved as spread moves only while both of
// theirs are up, and theirs only while both of yours are (Gen 3 checks the defending side). Same for screens.
function dxRun(F, meO, foeO) {
  const f0 = dxField(F), nF = foeO.filter(Boolean).length, nM = meO.filter(Boolean).length;
  const R = [[null, null], [null, null]];
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
    if (!meO[a] || !foeO[b]) continue;
    try {
      const r1 = L.run(meO[a], foeO[b], Object.assign({}, f0, {doubles: nF === 2}));
      const r2 = nF === nM ? r1 : L.run(meO[a], foeO[b], Object.assign({}, f0, {doubles: nM === 2}));
      R[a][b] = {mine: r1.mine, theirs: r2.theirs, sMe: r1.sMe, sFoe: r1.sFoe, me: r1.me, foe: r1.foe};
    } catch (e) { R[a][b] = {err: e.message}; }
  }
  return {R, f0, nF, nM};
}
// damage to the user's own partner (Earthquake, Explosion...): both sides of the field are that side
function dxAllyHit(attO, defO, name, f0, theirSide) {
  try {
    const fl = L.fields({weather: f0.weather, badges: theirSide ? 0 : f0.badges, myReflect: f0.myReflect, myLightScreen: f0.myLightScreen, foeReflect: f0.foeReflect, foeLightScreen: f0.foeLightScreen});
    const side = theirSide ? fl.foe.attackerSide : fl.me.attackerSide;
    const fld = new window.calc.Field({weather: f0.weather || undefined, gameType: 'Singles', attackerSide: side, defenderSide: side});
    return L.moveLine(L.mkMon(attO), L.mkMon(defO), name, fld, theirSide ? {theirs: true} : {});
  } catch (e) { return null; }
}
// the trainer AI for each of their mons: EK's AI scripts (same scoring as the Plan finder), run once per target
function dxAI(F, fs, ms, meO, foeO, run) {
  const X = window.EKSolve;
  if (!X) { if (!mem.dblSolverLoading) { mem.dblSolverLoading = true; loadSolverScript().then(() => { mem.dblSolverLoading = false; if (mem.dbl) drawDoubles(); }).catch(() => { mem.dblSolverLoading = false; }); } return null; }
  const cfg = dxCfg(F), first = cfg.first !== false, f0 = run.f0;
  const mine = [0, 1].filter(a => meO[a]);
  if (!mine.length) return [null, null];
  const team = mine.map(a => { const o = meO[a]; return {k: ms[a].k, name: label(ms[a].m), species: o.species, level: o.level, nature: o.nature, ivs: o.ivs, ability: o.ability, item: o.item || '', moves: o.moves, hp: null, status: ''}; });
  const names = new Set(); team.forEach(m => m.moves.forEach(n => names.add(n)));
  return [0, 1].map(b => {
    const s = fs[b], fo = foeO[b]; if (!s || !fo) return null;
    s.m.m.forEach(n => names.add(n));
    const moveMeta = {}; for (const n of names) { const mi = moveInfo(n); moveMeta[L.fixMove(n)] = {acc: mi.acc, pp: mi.pp, prio: mi.prio}; }
    try {
      const M = X.build({trainer: {n: s.tt.n, w: f0.weather, b: s.tt.b, ai: s.tt.ai, d: 1, m: s.tt.m}, team, moveMeta, opts: {}});
      const S0 = X.start(M, {}), dd = dxDead(s.tt);
      const fmx = L.mkMon(Object.assign({}, fo, {curHP: undefined, hpPct: 100})).maxHP(), fh = fo.curHP != null ? Math.min(fmx, fo.curHP) : fmx;
      const leads = fs.every(q => q && (F.sides ? q.j === 0 : q.j <= 1));
      const tgs = mine.map((a, i) => {
        const mo = meO[a], mx = L.mkMon(Object.assign({}, mo, {curHP: undefined})).maxHP(), h = mo.curHP != null ? Math.min(mx, mo.curHP) : mx;
        const U = X.matchup(M, i, mo.level, s.j, {mb: mo.boosts || {}, fb: fo.boosts || {}, ms: mo.status || '', fs: fo.status || '', mR: !!f0.myReflect, mL: !!f0.myLightScreen,
          fR: !!f0.foeReflect, fL: !!f0.foeLightScreen, dbl: run.nM === 2, mp: h <= mx / 3, fp: fh <= fmx / 3, sig: 'dbl'});
        const S = Object.assign({}, S0, {stg: Object.assign({}, mo.boosts || {}), fstg: Object.assign({}, fo.boosts || {}), fs: S0.fs.slice(), fh: S0.fh.slice(), ms: S0.ms.slice(),
          fd: s.tt.m.map((_, q) => dd.has(q)), fturn: first ? 0 : 1, bturn: first && leads ? 0 : 1, flock: -1, lastPhys: 0,
          scr: {mR: f0.myReflect ? 5 : 0, mL: f0.myLightScreen ? 5 : 0, fR: f0.foeReflect ? 5 : 0, fL: f0.foeLightScreen ? 5 : 0}});
        S.ms[i] = mo.status || ''; S.fs[s.j] = fo.status || ''; S.fh[s.j] = [[fh, 1]];
        return {i, a, h, U, S};
      });
      const d = X.aiPair(M, s.j, tgs);
      // chance per (their move, your mon)
      const P = {}; for (const o of d) { const g = tgs[o.t], nm = g.U.theirs[o.k].name; (P[nm] = P[nm] || [0, 0])[g.a] += o.p; }
      return P;
    } catch (e) { return {err: e.message}; }
  });
}
const dxPct = (v, mx) => Math.round(100 * v / mx);
function dxCell(z, mine) {
  if (!z || z.err) return {t: '?', c: ''};
  if (z.status) return {t: z.reactive ? 'reactive' : 'status', c: 'mut'};
  if (z.immune) return {t: 'no effect', c: 'mut'};
  const a1 = dxPct(z.lo, z.mx), a2 = dxPct(z.hi, z.mx), r = a1 === a2 ? `${a1}%` : `${a1}–${a2}%`;
  if (z.kills > 0) return {t: r, k: z.kills === z.n ? (mine ? 'OHKO' : 'KILLS') : `kills ${killTxt(z)}`, c: mine ? 'kg' : 'kr'};
  if (z.critKills > 0) return {t: r, k: 'crit kills', c: mine ? '' : 'kc'};
  const ko = (/(\d+)HKO/.exec(z.ko || '') || [])[1];
  return {t: r, k: ko ? `${ko}HKO` : '', c: ''};
}
const dxLR = (arr) => arr.findIndex(o => o && /^Lightning ?rod$/i.test(o.ability || ''));
function dxIsElec(z) { return z && !z.err && (z.type === 'Electric' || z.hpType === 'Electric'); }

function openDoubles(t, focus) {
  const F = dblFight(t);
  mem.calc = null; if (st.calcOpen) st.calcOpen = null;
  mem.dbl = {t: F.home, ed: null, info: null};
  if (focus != null) {
    const cfg = dxCfg(F), fs = dxFoeSlots(F), tt = focus.tt || t, ref = dxRef(tt, focus.j);
    if (!fs.some(s => s && !s.dead && dxRef(s.tt, s.j) === ref) && !dxDead(tt).has(focus.j)) {
      const s = F.sides ? F.sides.indexOf(tt) : fs.findIndex(q => !q || q.dead) >= 0 ? fs.findIndex(q => !q || q.dead) : 0;
      if (s >= 0) cfg.foe[s] = ref;
    }
  }
  touchState();
  openSheet('Doubles calc', '<div id="db"></div>', () => drawDoubles());
}
function drawDoubles(partial) {
  const d = mem.dbl; if (!d || !$('#db')) return;
  const F = dblFight(d.t), cfg = dxCfg(F), fs = dxFoeSlots(F), ms = dxMySlots(F);
  const {meO, foeO} = dxInputs(F, fs, ms), run = dxRun(F, meO, foeO), R = run.R;
  const ai = dxAI(F, fs, ms, meO, foeO, run);
  const myMax = meO.map(o => o ? L.mkMon(Object.assign({}, o, {curHP: undefined})).maxHP() : 0);
  const foeMax = foeO.map(o => o ? L.mkMon(Object.assign({}, o, {curHP: undefined, hpPct: 100})).maxHP() : 0);
  const myHP = meO.map((o, a) => o ? Math.min(myMax[a], o.curHP != null ? o.curHP : myMax[a]) : 0);
  const foeHP = foeO.map((o, b) => o ? Math.min(foeMax[b], o.curHP != null ? o.curHP : foeMax[b]) : 0);
  const spMe = [0, 1].map(a => { for (const b of [0, 1]) if (R[a][b] && R[a][b].sMe != null) return R[a][b].sMe; return null; });
  const spFoe = [0, 1].map(b => { for (const a of [0, 1]) if (R[a][b] && R[a][b].sFoe != null) return R[a][b].sFoe; return null; });
  const myName = a => ms[a] ? label(ms[a].m) : '';
  const bar = (v, mx) => { const p = mx ? Math.max(0, Math.min(100, 100 * v / mx)) : 0; return `<div class="hpm"><i class="hb-${p > 50 ? 'g' : p > 20 ? 'y' : 'r'}" style="width:${p}%"></i></div>`; };
  const chips = (o, side) => {
    if (!o) return '';
    const out = Object.entries(o.boosts || {}).filter(([, v]) => v).map(([k, v]) => `<span class="bch ${v < 0 ? 'neg' : 'pos'}">${STATN[STATK.indexOf(k)]} ${v > 0 ? '+' : '−'}${Math.abs(v)}${o.src && o.src[k] ? ` <small>${o.src[k]}</small>` : ''}</span>`);
    if (o.status) out.push(`<span class="bch st">${esc(ST_NAME[o.status] || o.status)}</span>`);
    const f0 = run.f0, scr = side === 'me' ? [['myReflect', 'Reflect'], ['myLightScreen', 'Light Screen']] : [['foeReflect', 'Reflect'], ['foeLightScreen', 'Light Screen']];
    for (const [k, n] of scr) if (f0[k]) out.push(`<span class="bch scr">${n}</span>`);
    return out.length ? `<div class="bchs">${out.join('')}</div>` : '';
  };

  // ---- results (redrawn alone while you type an HP)
  const lrMe = dxLR(meO), lrFoe = dxLR(foeO);
  const RB = b => R[0][b] && R[0][b].theirs ? R[0][b] : R[1][b] && R[1][b].theirs ? R[1][b] : {theirs: []};
  let res = '';
  // turn order
  const ord = [];
  [0, 1].forEach(a => { if (meO[a] && spMe[a] != null) ord.push({n: myName(a), s: spMe[a], me: 1}); });
  [0, 1].forEach(b => { if (foeO[b] && spFoe[b] != null) ord.push({n: fs[b].m.s, s: spFoe[b], me: 0}); });
  ord.sort((x, y) => y.s - x.s);
  if (ord.length > 1) res += `<div class="dxord"><span class="mut">Turn order</span>${ord.map((o, i) => `<span class="dxo ${o.me ? 'me' : 'th'}">${esc(o.n)} <b>${o.s}</b></span>${i < ord.length - 1 ? `<i>${ord[i + 1].s === o.s ? '=' : '›'}</i>` : ''}`).join('')}</div>`;

  // their side
  let th = '';
  [0, 1].forEach(b => {
    const s = fs[b], fo = foeO[b]; if (!s || !fo) return;
    const P = ai && ai[b] && !ai[b].err ? ai[b] : null;
    const mvs = s.m.m.map(n => String(n).replace(/[*?]$/, ''));
    const rows = mvs.map((n, k) => {
      const sp = L.spreadOf(n), zAny = RB(b).theirs[k];
      const name = zAny ? zAny.name : n;
      const pp = P ? (P[name] || [0, 0]) : [0, 0], all = pp[0] + pp[1];
      const cells = [0, 1].map(a => {
        if (!meO[a]) return '<td class="mut">—</td>';
        let z = R[a][b] && R[a][b].theirs && R[a][b].theirs[k], redir = '';
        if (!sp && lrMe >= 0 && lrMe !== a && dxIsElec(z)) { z = R[lrMe][b] && R[lrMe][b].theirs[k]; redir = `<div class="dxr">drawn to ${esc(myName(lrMe))}</div>`; }
        const c = dxCell(z, false), p = sp ? 0 : pp[a];
        return `<td class="${c.c}${p >= 0.05 ? ' on' : ''}">${p > 0 ? `<b class="dxp">${p < 0.01 ? '<1' : Math.round(100 * p)}% likely</b>` : ''}<span>${c.t}</span>${c.k ? `<em>${c.k}</em>` : ''}${redir}</td>`;
      }).join('');
      let extra = '';
      if (sp === 'all') {
        const pb = 1 - b; if (foeO[pb]) { const z = dxAllyHit(fo, foeO[pb], n, run.f0, true); if (z && !z.status && !z.err) extra = `<tr class="dxx"><td colspan="3">Also hits ${esc(fs[pb].m.s)} ${z.immune ? '(no effect)' : `${dxPct(z.lo, z.mx)}–${dxPct(z.hi, z.mx)}%${z.kills ? `, ${z.kills === z.n ? 'KO' : 'kills ' + killTxt(z)}` : ''}`}</td></tr>`; }
      }
      return `<tr class="${all >= 0.05 ? 'lk' : ''}"><th>${mchip(shortMv(n))}${sp ? `<small>${sp === 'all' ? 'hits all' : 'both'}${sp && all > 0 ? ` · <b>${all < 0.01 ? '<1' : Math.round(100 * all)}%</b>` : ''}</small>` : ''}</th>${cells}</tr>${extra}`;
    }).join('');
    // the two most likely things it does
    let lik = '';
    if (P) {
      const outs = [];
      mvs.forEach((n, k) => { const zA = RB(b).theirs[k], nm = zA ? zA.name : n, pp = P[nm] || [0, 0], sp = L.spreadOf(n);
        if (sp) { if (pp[0] + pp[1] > 0) outs.push({t: `${shortMv(nm)} (${sp === 'all' ? 'hits all' : 'both'})`, p: pp[0] + pp[1]}); }
        else [0, 1].forEach(a => { if (pp[a] > 0) { const rd = lrMe >= 0 && lrMe !== a && dxIsElec(zA); outs.push({t: `${shortMv(nm)} → ${myName(a)}${rd ? ` (drawn to ${myName(lrMe)})` : ''}`, p: pp[a]}); } }); });
      outs.sort((x, y) => y.p - x.p);
      lik = outs.length ? `<div class="dxlik"><span class="mut">Likely</span> ${outs.slice(0, 3).map(o => `<b>${esc(o.t)}</b> ${Math.round(100 * o.p)}%`).join(' · ')}</div>` : '';
    } else if (ai && ai[b] && ai[b].err) lik = `<div class="dxlik mut">AI odds unavailable here</div>`;
    else lik = `<div class="dxlik mut">Working out their AI…</div>`;
    th += `<div class="dxt"><div class="dxth">${spr(s.m.s, 28)}<b>${esc(s.m.s)}</b><span class="mut">${F.sides ? esc(s.tt.n.replace(/ \[Tag\]$/, '').replace(/ @ .*$/, '')) : b ? 'right' : 'left'}</span></div>${lik}
      <table class="dxg"><thead><tr><th></th>${[0, 1].map(a => `<th>${ms[a] ? `vs ${esc(myName(a))}` : '—'}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  });
  // your side
  let mi = '';
  [0, 1].forEach(a => {
    const x = ms[a], mo = meO[a]; if (!x || !mo) return;
    const mvs = mo.moves;
    const rows = mvs.map((n, k) => {
      const sp = L.spreadOf(n);
      const cells = [0, 1].map(b => {
        if (!foeO[b]) return '<td class="mut">—</td>';
        let z = R[a][b] && R[a][b].mine && R[a][b].mine[k], redir = '';
        if (!sp && lrFoe >= 0 && lrFoe !== b && dxIsElec(z)) { z = R[a][lrFoe] && R[a][lrFoe].mine[k]; redir = `<div class="dxr">drawn to ${esc(fs[lrFoe].m.s)}</div>`; }
        const c = dxCell(z, true);
        return `<td class="${c.c}" ${x.ally ? '' : `data-dsingle="${a}:${b}"`}><span>${c.t}</span>${c.k ? `<em>${c.k}</em>` : ''}${redir}</td>`;
      }).join('');
      let extra = '';
      if (sp === 'all' && meO[1 - a]) { const z = dxAllyHit(mo, meO[1 - a], n, run.f0, false); if (z && !z.status && !z.err) extra = `<tr class="dxx"><td colspan="3">Also hits your ${esc(myName(1 - a))} ${z.immune ? '(no effect)' : `${dxPct(z.lo, z.mx)}–${dxPct(z.hi, z.mx)}%${z.kills ? `, <b class="bad">${z.kills === z.n ? 'KOs it' : 'kills ' + killTxt(z)}</b>` : ''}`}</td></tr>`; }
      return `<tr><th>${mchip(shortMv(n))}${sp ? `<small>${sp === 'all' ? 'hits all' : 'both'}</small>` : ''}</th>${cells}</tr>${extra}`;
    }).join('');
    mi += `<div class="dxt mine"><div class="dxth">${spr(x.m.species, 28)}<b>${esc(myName(a))}</b>${x.ally ? '<span class="mut">Steven picks his own moves</span>' : ''}</div>
      <table class="dxg"><thead><tr><th></th>${[0, 1].map(b => `<th>${foeO[b] ? `vs ${esc(fs[b].m.s)}` : '—'}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  });
  // partner moves that change who gets hit or how hard
  const pn = [];
  [0, 1].forEach(b => {
    const s = fs[b]; if (!s || s.dead) return;
    const P = ai && ai[b] && !ai[b].err ? ai[b] : null, ch = n => { const v = P && P[n]; const p = v ? v[0] + v[1] : 0; return p > 0 ? ` (${Math.round(100 * p)}% this turn)` : ''; };
    const mv = s.m.m.map(n => String(n).replace(/[*?]$/, ''));
    if (mv.includes('Follow Me')) pn.push(`<b>${esc(s.m.s)}</b> has Follow Me${ch('Follow Me')}: it goes first (+3) and your single-target moves all hit it that turn.`);
    if (mv.includes('Helping Hand')) pn.push(`<b>${esc(s.m.s)}</b> has Helping Hand${ch('Helping Hand')}: goes first (+5) and its partner hits 1.5x harder that turn.`);
  });
  if (lrFoe >= 0) pn.push(`<b>${esc(fs[lrFoe].m.s)}</b> has Lightning Rod: your single-target Electric moves at its partner go to it instead (already shown below).`);
  if (lrMe >= 0) pn.push(`Your <b>${esc(myName(lrMe))}</b> has Lightning Rod: their Electric moves at your other mon go to it (already shown below).`);
  if (pn.length) res += `<div class="dxnote">${pn.map(x => `<div>${x}</div>`).join('')}</div>`;
  res += `<div class="dxcols"><div><div class="rh">What they'll do <span class="mut">AI chance · damage to you</span></div>${th || '<div class="empty">No foe on the field</div>'}</div>
    <div><div class="rh">What you can do <span class="mut">tap a cell for the full calc</span></div>${mi || '<div class="empty">Pick your mons</div>'}</div></div>`;
  // who comes in next
  let nx = '';
  [0, 1].forEach(s => {
    if (!fs[s] || fs[s].dead) return;
    const r = dxNext(F, fs, ms, s); if (!r) return;
    const who = esc(fs[s].m.s);
    if (r.none) { const o = fs[1 - s]; nx += `<div class="nxc"><span class="mut">If you KO ${who} →</span><span>${F.sides ? `${esc(r.tt.n.replace(/ \[Tag\]$/, ''))} is out of mons${o && !o.dead ? `: ${esc(o.m.s)} fights on alone` : ''}` : 'nobody left to send: that slot stays empty'}</span></div>`; return; }
    nx += `<div class="nxc"><span class="mut">If you KO ${who} →</span>${r.list.map(e => `${spr(r.tt.m[e.j].s, 26)}<b>${esc(r.tt.m[e.j].s)}</b>${r.list.length > 1 ? `<span class="mut">if it reads ${esc(e.reads.join(' / '))}</span>` : ''}`).join('<span class="mut">or</span>')}</div>`;
  });
  if (!F.sides && fs[0] && fs[1] && !fs[0].dead && !fs[1].dead) {
    const tt = fs[0].tt, dd = dxDead(tt), w = run.f0.weather, readers = ms.filter(Boolean), pairs = new Map();
    for (const x0 of readers) for (const x1 of readers) {
      const o0 = meInput(x0, F.home), o1 = meInput(x1, F.home), ex = new Set(dd); ex.add(fs[1].j);
      const n0 = L.nextMon(tt.m, ex, fs[0].j, {species: o0.species, ability: o0.ability}, w); if (!n0 || ex.has(n0.idx) || n0.idx === fs[0].j) continue;
      const ex2 = new Set(dd); ex2.add(fs[0].j); ex2.add(n0.idx);
      const n1 = L.nextMon(tt.m, ex2, fs[1].j, {species: o1.species, ability: o1.ability}, w);
      const k = n0.idx + ':' + (n1 && !ex2.has(n1.idx) && n1.idx !== fs[1].j ? n1.idx : -1);
      pairs.set(k, (pairs.get(k) || 0) + 1 / (readers.length * readers.length));
    }
    if (pairs.size) nx += `<div class="nxc"><span class="mut">KO both in one turn →</span>${[...pairs.entries()].sort((a, b) => b[1] - a[1]).map(([k, p]) => { const [a, b] = k.split(':').map(Number);
      return `<b>${esc(tt.m[a].s)}</b><span class="mut">left</span>${b >= 0 ? ` + <b>${esc(tt.m[b].s)}</b><span class="mut">right</span>` : ''}${pairs.size > 1 ? ` <span class="mut">${Math.round(100 * p)}%</span>` : ''}`; }).join('<span class="mut">or</span>')}</div>`;
  }
  if (nx) res += `<div class="rh">Who comes in next</div>${nx}`;
  res += `<details class="mods dxrules"><summary>Doubles rules this calc uses <span class="mut">▾</span></summary><dl>${DX_RULES.concat(F.ally ? [['Steven', 'Steven\'s mons are on your side. The AI can target them, and the switch-in AI can read them.']] : []).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></details>`;
  if (partial) {
    $('#dxres').innerHTML = res;
    $$('#db [data-dbar]').forEach(el => { const [side, i] = el.dataset.dbar.split(':'); el.outerHTML = side === 'm' ? bar(myHP[+i], myMax[+i]) : bar(foeHP[+i], foeMax[+i]); });
    return;
  }

  // ---- the field: their two on top, yours below
  const card = (side, s) => {
    if (side === 'f') {
      const q = fs[s];
      if (!q || q.dead) {
        const r = q ? dxNext(F, fs, ms, s) : null;
        const own = F.sides ? [F.sides[s]] : F.foes, other = fs[1 - s];
        const cands = [];
        for (const tt of own) { const dd = dxDead(tt); tt.m.forEach((m, j) => { if (!dd.has(j) && !(other && !other.dead && other.tt === tt && other.j === j)) cands.push({tt, j, m}); }); }
        const pred = r && r.list ? r.list : [];
        cands.sort((x, y) => (pred.findIndex(e => e.j === y.j && r.tt === y.tt) >= 0) - (pred.findIndex(e => e.j === x.j && r.tt === x.tt) >= 0));
        return `<div class="dxc thm empty2"><div class="dxwho">${q ? `${esc(q.m.s)} fainted. Who came in?` : 'Empty slot'}</div>
          ${cands.length ? `<div class="dxch">${cands.map(c => { const pe = pred.find(e => e.j === c.j && r.tt === c.tt); return `<button class="dxpick${pe ? ' pr' : ''}" data-dfill="${s}|${dxRef(c.tt, c.j)}">${spr(c.m.s, 30)}<span>${esc(c.m.s)}</span>${pe ? `<em>${pe.p >= 0.99 ? 'next' : Math.round(100 * pe.p) + '%'}</em>` : ''}</button>`; }).join('')}</div>`
            : `<div class="mut sm2">${F.sides ? 'This trainer is out of mons.' : 'No one left.'}</div>`}</div>`;
      }
      const o = foeO[s], ed = d.ed === 'f' + s;
      return `<div class="dxc thm${ed ? ' ed' : ''}"><div class="dxh"><button class="whob" data-dpick="f${s}" aria-label="Change their mon">${spr(q.m.s, 32)}<span class="wn">${esc(q.m.s)} <span class="mut">${q.m.l}</span></span></button>
          <button class="kobtn" data-dko="${s}" aria-label="Mark fainted">${SKULL}</button></div>
        ${F.sides ? `<div class="dxown">${esc(q.tt.n.replace(/ \[Tag\]$/, '').replace(/ @ .*$/, ''))}</div>` : ''}
        <div class="dxia"><button class="lnk" data-dia="it|${esc(q.m.i || '')}">${q.m.i ? esc(q.m.i) : 'No item'}</button> · <button class="lnk" data-dia="ab|${esc(q.m.a)}">${esc(q.m.a)}</button></div>
        <div class="hpr"><span class="mut">HP</span><input class="hpin" type="number" inputmode="numeric" min="1" max="${foeMax[s]}" value="${foeHP[s]}" data-dhp="f${s}" aria-label="Their HP"><span class="mut">/ ${foeMax[s]}</span></div><div data-dbar="f:${s}">${bar(foeHP[s], foeMax[s])}</div>
        ${chips(o, 'foe')}<button class="dxed" data-ded="f${s}">${ed ? 'Done' : 'Boosts & status'}</button></div>`;
    }
    const x = ms[s];
    if (!x) return `<div class="dxc empty2"><button class="btn sm" data-dpick="m${s}">Pick your mon</button></div>`;
    const o = meO[s], ed = d.ed === 'm' + s, lv = o.level, cap = leaderCap(F.home);
    return `<div class="dxc mine${ed ? ' ed' : ''}"><div class="dxh"><button class="whob" data-dpick="m${s}" aria-label="Change your mon">${spr(x.m.species, 32)}<span class="wn">${esc(label(x.m))}</span></button></div>
      ${x.ally ? `<div class="dxown">Steven's · Lv${lv}</div>` : `<div class="lvr"><span class="mut">Lv</span><button class="sb" data-dlv="${s}:-1" aria-label="Level down" ${cap && lv <= cap ? 'disabled' : ''}>−</button><b class="dxlv">${lv}</b><button class="sb" data-dlv="${s}:1" aria-label="Level up">+</button></div>`}
      <div class="dxia">${o.item ? `<button class="lnk" data-dia="it|${esc(o.item)}">${esc(o.item)}</button> · ` : ''}<button class="lnk" data-dia="ab|${esc(o.ability || '')}">${esc(o.ability || '')}</button></div>
      <div class="hpr"><span class="mut">HP</span><input class="hpin" type="number" inputmode="numeric" min="1" max="${myMax[s]}" value="${myHP[s]}" data-dhp="m${s}" aria-label="Your HP"><span class="mut">/ ${myMax[s]}</span></div><div data-dbar="m:${s}">${bar(myHP[s], myMax[s])}</div>
      ${chips(o, 'me')}<button class="dxed" data-ded="m${s}">${ed ? 'Done' : 'Boosts & status'}</button></div>`;
  };
  // boosts and status editor for the card you opened
  let edH = '';
  if (d.ed) {
    const side = d.ed[0], s = +d.ed[1], o = side === 'f' ? foeO[s] : meO[s];
    if (o) {
      const man = side === 'f' ? (bat(fs[s].tt).foe[fs[s].j] || {}) : (bat(F.home).me[ms[s].k] || {}), mb = man.b || {};
      edH = `<div class="dxedp"><b>${esc(side === 'f' ? fs[s].m.s : myName(s))}</b>
        <div class="dxbs">${['atk', 'def', 'spa', 'spd', 'spe'].map(k => `<span>${STATN[STATK.indexOf(k)]}</span><div class="stp"><button data-dbst="${d.ed}:${k}:-1">−</button><b>${mb[k] ? (mb[k] > 0 ? '+' : '') + mb[k] : 0}</b><button data-dbst="${d.ed}:${k}:1">+</button></div>`).join('')}</div>
        <div class="seg">${['', 'par', 'brn', 'psn', 'tox', 'slp'].map(v => `<button class="${(man.st != null ? man.st : (o.status || '')) === v ? 'on' : ''}" data-dsts="${d.ed}:${v}">${v ? v.toUpperCase() : 'OK'}</button>`).join('')}</div>
        ${o.src && o.src.atk ? '<p class="mut sm2">Intimidate is counted on top of these (turn it off under Field).</p>' : ''}</div>`;
    }
  }
  const info = d.info ? (() => { const v = infoFor(d.info.k, d.info.n); return `<div class="infob"><div class="ih"><span class="mut">${v.kind}</span><b>${esc(v.title)}</b><button class="pdx" data-dia="x" aria-label="Close">×</button></div><p>${esc(v.d)}</p>${(v.ek || []).map(t => `<p class="mut">${esc(t)}</p>`).join('')}</div>`; })() : '';
  // their whole team (both trainers in a tag battle), so nothing is hidden
  const roster = F.foes.map(tt => { const dd = dxDead(tt); return `<div class="dxros">${F.sides ? `<span class="mut">${esc(tt.n.replace(/ \[Tag\]$/, '').replace(/ @ .*$/, ''))}${F.sides.indexOf(tt) === 0 ? ' · left' : ' · right'}</span>` : ''}${tt.m.map((m, j) => {
    const on = fs.some(q => q && q.tt === tt && q.j === j && !q.dead);
    return `<button class="dxrm${on ? ' on' : ''}${dd.has(j) ? ' dead' : ''}" data-dput="${dxRef(tt, j)}" aria-label="${esc(m.s)}">${spr(m.s, 30)}<span>${esc(m.s)}</span></button>`; }).join('')}</div>`; }).join('');
  const f0 = run.f0, wNow = f0.weather || '';
  $('#db').innerHTML = `<div class="dxtop">
    <div class="dxroster">${roster}</div>
    <div class="dxlab"><span>Them</span>${F.sides ? '<button class="lnk" data-dswap>Swap sides</button>' : ''}</div>
    <div class="dxf">${card('f', 0)}${card('f', 1)}</div>
    <div class="dxlab"><span>You</span></div>
    <div class="dxf">${card('m', 0)}${card('m', 1)}</div>${edH}${info}</div>
    <div id="dxres">${res}</div>
    <details class="mods"><summary>Field <span class="mut">▾</span></summary>
      <label class="f">Weather</label><div class="seg">${['', 'Sun', 'Rain', 'Sand', 'Hail'].map(w => `<button class="${w === wNow ? 'on' : ''}" data-dw="${w}">${w || 'Clear'}</button>`).join('')}</div>
      <label class="f">Screens</label><div class="seg">${[['myRef', 'myReflect', 'Your Reflect'], ['myLS', 'myLightScreen', 'Your Light Screen'], ['foeRef', 'foeReflect', 'Their Reflect'], ['foeLS', 'foeLightScreen', 'Their Light Screen']].map(([k, fk, n]) => `<button class="${f0[fk] ? 'on' : ''}" data-dscr="${k}">${n}</button>`).join('')}</div>
      <label class="f">Their mons this turn</label><div class="seg"><button class="${cfg.first !== false ? 'on' : ''}" data-dfirst="1">First turn out</button><button class="${cfg.first === false ? 'on' : ''}" data-dfirst="0">Been out a turn</button></div>
      <label class="f">Intimidate on entry</label><div class="seg"><button class="${cfg.intim !== false ? 'on' : ''}" data-dint="1">Count it</button><button class="${cfg.intim === false ? 'on' : ''}" data-dint="0">Ignore</button></div>
      <p class="mut" style="font-size:12.5px">First turn out matters for Fake Out and set-up-first-turn AI. Badge boosts for this point in the game are applied automatically.</p></details>`;
}
function dblEvents(e) {
  const d = mem.dbl; if (!d) return false;
  const tg = e.target, F = dblFight(d.t), cfg = dxCfg(F), redraw = () => { touchState(); drawDoubles(); };
  const fs = () => dxFoeSlots(F), ms = () => dxMySlots(F);
  const q = s => tg.closest(s);
  let el;
  if ((el = q('[data-dko]'))) {
    const s = +el.dataset.dko, cur = fs()[s]; if (!cur) return true;
    const arr = (st.fainted[cur.tt.n] || []).filter(x => x !== cur.j); arr.push(cur.j); st.fainted[cur.tt.n] = arr;
    redraw(); return true;
  }
  if ((el = q('[data-dfill]'))) { const [s, ref] = el.dataset.dfill.split('|'); cfg.foe[+s] = ref; redraw(); return true; }
  if ((el = q('[data-dput]'))) {
    const ref = el.dataset.dput, [ti, j] = ref.split(':').map(Number), tt = D.trainers[ti], cur = fs();
    if (cur.some(x => x && !x.dead && x.ti === ti && x.j === j)) return true;
    if (dxDead(tt).has(j)) { st.fainted[tt.n] = (st.fainted[tt.n] || []).filter(x => x !== j); }
    const s = F.sides ? F.sides.indexOf(tt) : (cur.findIndex(x => !x || x.dead) >= 0 ? cur.findIndex(x => !x || x.dead) : 1);
    cfg.foe[s] = ref; redraw(); return true;
  }
  if ((el = q('[data-dpick]'))) {
    const v = el.dataset.dpick, s = +v[1];
    if (v[0] === 'f') {
      const own = F.sides ? [F.sides[s]] : F.foes, other = fs()[1 - s], items = [];
      for (const tt of own) { const dd = dxDead(tt); tt.m.forEach((m, j) => items.push({id: dxRef(tt, j), sp: m.s, name: m.s, sub: `Lv${m.l}`, dim: dd.has(j) || !!(other && !other.dead && other.tt === tt && other.j === j), on: cfg.foe[s] === dxRef(tt, j)})); }
      openMonPick(F.sides ? `${F.sides[s].n.replace(/ \[Tag\]$/, '')}'s team` : 'Their mon', items, ref => { const [ti, j] = ref.split(':').map(Number); const tt = D.trainers[ti]; if (dxDead(tt).has(j)) st.fainted[tt.n] = (st.fainted[tt.n] || []).filter(x => x !== j); cfg.foe[s] = ref; redraw(); });
    } else {
      const other = cfg.me[1 - s], t0 = F.home;
      let items = alive().map(y => ({id: y.k, sp: y.m.species, name: label(y.m), sub: `Lv${fightLv(y, t0)}`, on: y.k === cfg.me[s], pty: y.party, dim: y.k === other}));
      if (F.ally) { const al = F.ally.map((m, i) => ({id: 'ally:' + i, sp: m.s, name: m.s, sub: `Steven's · Lv${m.l}`, on: cfg.me[s] === 'ally:' + i, dim: other === 'ally:' + i})); items = s === 1 ? al : items; }
      openMonPick(s === 1 && F.ally ? "Steven's mon" : 'Your mon', items, k => { if (k === cfg.me[1 - s]) cfg.me[1 - s] = cfg.me[s]; cfg.me[s] = k; if (!k.startsWith('ally:')) st.active = k; redraw(); },
        (s === 1 && F.ally) || !F.foes.some(isBoss) || !fs().some(f => f && !f.dead) ? null : {t: F.home, foes: fs().filter(f => f && !f.dead).map(f => f.tt.m[f.j])});
    }
    return true;
  }
  if ((el = q('[data-dlv]'))) { const [s, dv] = el.dataset.dlv.split(':').map(Number), x = ms()[s]; if (x && !x.ally) setLevel(x, lvOf(x) + dv, () => drawDoubles()); return true; }
  if ((el = q('[data-ded]'))) { d.ed = d.ed === el.dataset.ded ? null : el.dataset.ded; drawDoubles(); return true; }
  if ((el = q('[data-dbst]'))) {
    const [who, k, dv] = el.dataset.dbst.split(':'), s = +who[1];
    const ss = who[0] === 'f' ? (fs()[s] && sideState(fs()[s].tt, 'foe', fs()[s].j)) : (ms()[s] && sideState(F.home, 'me', ms()[s].k)); if (!ss) return true;
    const b = Object.assign({}, ss.b || {}); b[k] = Math.max(-6, Math.min(6, (b[k] || 0) + +dv)); if (!b[k]) delete b[k]; ss.b = b; redraw(); return true;
  }
  if ((el = q('[data-dsts]'))) {
    const [who, v] = el.dataset.dsts.split(':'), s = +who[1];
    const ss = who[0] === 'f' ? (fs()[s] && sideState(fs()[s].tt, 'foe', fs()[s].j)) : (ms()[s] && sideState(F.home, 'me', ms()[s].k)); if (!ss) return true;
    ss.st = v; redraw(); return true;
  }
  if ((el = q('[data-dia]'))) { const v = el.dataset.dia; if (v === 'x') d.info = null; else { const [k, n] = v.split('|'); d.info = n && !(d.info && d.info.n === n && d.info.k === k) ? {k, n} : null; } drawDoubles(); return true; }
  if ((el = q('[data-dswap]'))) { cfg.sw = !cfg.sw; if (cfg.foe) cfg.foe = [cfg.foe[1], cfg.foe[0]]; redraw(); return true; }
  if ((el = q('[data-dw]'))) { bat(F.home, true).f.weather = el.dataset.dw; redraw(); return true; }
  if ((el = q('[data-dscr]'))) { const ff = bat(F.home, true).f, k = el.dataset.dscr; ff[k] = !fieldOf(F.home)[{myRef: 'myReflect', myLS: 'myLightScreen', foeRef: 'foeReflect', foeLS: 'foeLightScreen'}[k]]; redraw(); return true; }
  if ((el = q('[data-dfirst]'))) { cfg.first = el.dataset.dfirst === '1'; redraw(); return true; }
  if ((el = q('[data-dint]'))) { cfg.intim = el.dataset.dint === '1'; redraw(); return true; }
  if ((el = q('[data-dsingle]'))) {
    const [a, b] = el.dataset.dsingle.split(':').map(Number), x = ms()[a], s = fs()[b];
    if (x && s && !x.ally) { st.active = x.k; touchState(); const home = d.t; mem.dbl = null; openCalc(s.j, x.k, s.tt); if (mem.calc) mem.calc.dblHome = home; }
    return true;
  }
  return false;
}
function dblHP(tg) {
  const d = mem.dbl; if (!d || !tg.dataset.dhp) return false;
  const F = dblFight(d.t), v = parseInt(tg.value, 10); if (isNaN(v)) return true;
  const hp = Math.max(1, Math.min(+tg.max, v)), s = +tg.dataset.dhp[1];
  if (tg.dataset.dhp[0] === 'f') { const q = dxFoeSlots(F)[s]; if (q) sideState(q.tt, 'foe', q.j).hp = hp; }
  else { const x = dxMySlots(F)[s]; if (x) sideState(F.home, 'me', x.k).hp = hp; }
  touchState(); drawDoubles(true); return true;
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
  let h = `<div class="phd"><h2>Party <span class="mut phint">hold to swap${st.partyOver.length ? ' · <button class="lnk" data-act="resetparty">reset</button>' : ''}</span></h2><button class="btn sm" data-act="lvbox">Level up…</button></div><div class="boxg" id="partyg">${myMons().filter(x => x.party).map(x => monTileT(x, false)).join('')}</div>`;
  for (const b of s.boxes) {
    const dead = b.box === st.deadBox;
    h += `<h2>${dead ? 'Graveyard' : esc(b.name || 'Box ' + b.box)} <span class="mut" style="font-size:14px;font-family:inherit">${dead ? `Box ${b.box}` : ''}</span></h2><div class="boxg">`;
    for (const m0 of b.mons) { const x = myMons().find(y => y.id === `b${b.box}-${m0.slot}`) || {k: monKey(m0), m: m0, id: `b${b.box}-${m0.slot}`}; h += monTileT(x, dead); }
    h += `</div>`;
  }
  h += `<h2>Settings</h2><div class="card"><label class="f" style="margin-top:0">Your starter (hides the other rival teams)</label>
    <div class="seg" data-starter>${['auto', 'Treecko', 'Torchic', 'Mudkip'].map(x => `<button class="${st.starter === x ? 'on' : ''}" data-v="${x}">${x === 'auto' ? 'Auto' + (st.starter === 'auto' && starterPick() ? ` (${starterPick()})` : '') : x}</button>`).join('')}</div>
    <label class="f">Graveyard box</label><div class="seg" data-dead>${[12, 13, 14].map(x => `<button class="${st.deadBox === x ? 'on' : ''}" data-v="${x}">Box ${x}</button>`).join('')}</div>
    <label class="f">Saving</label><p class="mut" style="font-size:13.5px;margin:0">Everything you change is kept: your trainer, KOs, HP and boosts per fight, levels, your save and plans. ${Sync.refs ? 'It is stored on this device and backed up to your Claude account.' : 'It is stored on this device.'}</p></div>`;
  h += `<h2>Save</h2><div class="card"><div class="row"><div class="grow"><b style="font-size:17px">${st.save ? 'Your save' : 'Last save from chat'}</b>
    <div class="meta2"><span>Trainer ${esc(s.trainer)}</span><span>Save #${s.save_index}</span>${nb != null ? `<span>${nb} badge${nb === 1 ? '' : 's'}</span>` : ''}</div>
    ${s.badges ? `<div class="badges">${s.badges.map(b => `<i class="${b ? 'on' : ''}"></i>`).join('')}</div>` : ''}</div>
    <button class="btn gold" data-act="load">Load .sav</button></div>
    <p class="mut" style="font-size:13px;margin:10px 0 0">In Delta: save in-game, long-press the game → Manage Save File → Export Save File, then load it here. Your boxes, levels and moves are kept until you load a newer save.</p>
    ${st.save ? `<div class="row wrap" style="margin-top:8px"><button class="btn sm" data-act="jump">Jump to my progress</button>${saveHist().length ? `<button class="btn sm" data-act="savehist">Restore an earlier save (${saveHist().length})</button>` : ''}</div>` : ''}</div>`;
  $('#v-team').innerHTML = h;
}
// the last 3 saves you replaced, kept on this device so a bad .sav (or a mistake) can be undone
const HIST_KEY = 'ekpocket.saveHist';
function saveHist() { try { return JSON.parse(localStorage.getItem(HIST_KEY)) || []; } catch (e) { return []; } }
function pushSaveHist(sv) {
  if (!sv) return; const j = JSON.stringify(sv);
  const h = saveHist().filter(e => JSON.stringify(e.s) !== j); h.unshift({at: st.saveUpd || Date.now(), s: sv});
  try { localStorage.setItem(HIST_KEY, JSON.stringify(h.slice(0, 3))); } catch (e) {}
}
function openSaveHist() {
  const h = saveHist();
  const when = ts => new Date(ts).toLocaleString(undefined, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  const row = (e, i) => { const nb = badgesOf(e.s); return `<div class="card shist"><div class="row"><div class="grow"><b>Loaded ${esc(when(e.at))}</b>
      <div class="meta2"><span>Save #${e.s.save_index}</span>${nb != null ? `<span>${nb} badge${nb === 1 ? '' : 's'}</span>` : ''}<span>${e.s.boxes.reduce((n, b) => n + b.mons.length, 0) + e.s.party.length} mons</span></div>
      <div class="shp">${e.s.party.map(m => `<span>${spr(m.species, 34)}Lv${m.level}</span>`).join('')}</div></div>
      <button class="btn sm" data-restore="${i}">Restore</button></div></div>`; };
  openSheet('Earlier saves', `<p class="mut sm" style="margin:0 0 10px">The last 3 saves you replaced, on this device. Restoring swaps it in for your current save, which goes into this list, so you can switch back.</p>${h.map(row).join('') || '<p class="mut">None yet.</p>'}`);
}
// faint wash of the mon's type colours (both for dual types) behind Team cards
function tyTint(sp) { const ty = typesOf(sp); const a = TYPE_C[ty[0]] || '#888', b = ty[1] ? TYPE_C[ty[1]] || a : ''; return `--t1:${a};--t2:${b || 'var(--card)'}`; }
function evoReady(x) { const lv = lvOf(x); return (EVO[normSp(x.m.species)] || []).find(e => e.lv && lv >= e.lv) || null; }
// one tile size for party and boxes
function monTileT(x, dead) {
  const m = x.m, lv = lvOf(x), hp = x.party && lv === m.level && m.curHP != null && m.stats ? m.curHP / m.stats.hp : null;
  return `<button class="bm tint${dead ? ' dead' : ''}${x.party && !String(x.id).startsWith('p') ? ' inp' : ''}${evoReady(x) && !dead ? ' evo' : ''}" style="${tyTint(m.species)}" data-mon="${x.id}">${spr(m.species, 48)}<span>${esc(label(m))}</span><span class="lv">Lv${lv === m.level ? (m.level_note || '') : ''}${lv}${lv !== m.level ? '<b class="up">↑</b>' : ''}</span>${hp != null ? `<span class="hpb"><i class="${hp < .2 ? 'r' : hp < .5 ? 'y' : ''}" style="width:${Math.round(hp * 100)}%"></i></span>` : ''}</button>`;
}
function partyCard(x) {
  const m = x.m, lv = lvOf(x); const hp = lv === m.level && m.curHP != null && m.stats ? m.curHP / m.stats.hp : 1;
  const er = evoReady(x);
  return `<button class="pm tint" style="${tyTint(m.species)}" data-mon="${x.id}">${spr(m.species, 56)}<div><div class="nm">${esc(label(m))}${er ? '<span class="evr">can evolve</span>' : ''}</div><div class="sub"><span class="nn">Lv${lv}</span>${lv !== m.level ? '<b class="up">↑</b>' : ''} · ${esc(m.nature)}${m.item ? ` · <span class="gi">◆ ${esc(m.item)}</span>` : ''}</div>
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
    return `<div class="s"><span>${STATN[i]}${mark}</span><b>${S[k] != null ? S[k] : '?'}</b><span class="ivb" data-ivk="${k}">IV ${m.ivs[k]}</span></div>`;
  }).join('');
  const ls = dx ? dx.ls.filter(([l]) => l > lv).slice(0, 8) : [];
  const evos = x.dead ? [] : EVO[normSp(m.species)] || [];
  mem.monOpen = id;
  const body = `<div class="card"><div class="row"><span class="evs" id="evspr">${spr(m.species, 72)}</span><div class="grow"><div style="font-weight:800;font-size:19px">${esc(label(m))}</div>
      <div class="mut">${esc(m.species)} · <span class="nn">Lv${over ? '' : (m.level_note || '')}${lv}</span> · ${esc(m.nature)}</div>
      <div style="margin-top:4px">${typesOf(m.species).map(tyb).join(' ')}</div></div></div>
    ${m.evoFrom ? `<div class="evnote">Evolved in the app from ${esc(m.evoFrom)} <button class="lnk" data-unevolve="${x.id}">Undo</button></div>` : ''}
    <div class="meta2"><span>${esc(m.ability)}</span>${x.dead ? (m.item ? `<span>@ ${esc(m.item)}</span>` : '') : `<button class="ia it mine${m.itemFrom != null ? ' chg' : ''}" data-myitem="${esc(x.k)}">${m.item ? '◆ ' + esc(m.item) : '＋ Item'}</button>`}${!over && m.exp_to_next != null ? `<span>${m.exp_to_next.toLocaleString()} exp to Lv${m.level + 1}</span>` : ''}${x.party && !over && m.curHP != null && m.stats ? `<span>HP ${m.curHP}/${m.stats.hp}</span>` : ''}${m.status ? `<span>${m.status.toUpperCase()}</span>` : ''}</div>
    ${x.dead ? '' : `<div class="row" style="margin-top:10px"><span class="mut" style="font-size:14px">Level</span><div class="stp" data-lv="${x.id}" style="width:132px"><button data-d="-1" aria-label="Level down">−</button><b>${lv}</b><button data-d="1" aria-label="Level up">+</button></div>${over ? `<button class="btn sm" data-lvreset="${x.id}">Back to save (${m.level})</button>` : ''}</div>
    ${evos.length ? `<div class="evb">${evos.map(e => `<button class="btn sm${e.lv && lv >= e.lv ? ' pri' : ''}" data-evolve="${x.id}" data-to="${esc(e.to)}">${spr(e.to, 28)}Evolve into ${esc(e.to)}<span class="mut sm2">${e.lv ? `Lv ${e.lv}` : esc(e.txt.replace(/^Evolves into \S+ /, ''))}</span></button>`).join('')}</div>` : ''}

    <p class="mut" style="font-size:12.5px;margin:6px 0 0">Levelled up since your last save? Set it here and every calc uses the new level until you load a newer save.</p>`}</div>
    <h3>Moves${x.dead ? '' : ' <span class="mut phint">hold to swap</span>'}</h3><div class="mvs">${m.moves.map((mv, i) => mchip(mv, x.dead ? '' : `data-swmv="${i}"`)).join('')}</div>
    ${m.movesFrom ? `<div class="evnote">Moves changed in the app <button class="lnk" data-unmoves="${x.id}">Back to save</button></div>` : ''}
    <h3>Stats${over ? ` at Lv${lv}` : ''}</h3><div class="card stats">${stats}</div>
    ${x.dead ? '' : `<h3>IV medals</h3><div id="ivhl" class="ivhl"><div class="ivprog"><span class="spin"></span></div></div>`}
    ${evoCompare(normSp(m.species)) || (ls.length ? `<h3>Next level-up moves</h3><div class="card ls">${ls.map(([l, mv]) => `<div class="r ${cap && cap.cap && l <= cap.cap ? 'up' : ''}"><span class="lvv">${l}</span>${mchip(mv)}</div>`).join('')}</div>` : '')}
    ${x.dead ? '' : `<div class="row" style="margin-top:14px"><button class="btn pri grow" data-useme="${esc(x.k)}">Use in battle</button><button class="btn" data-dex="${esc(m.species)}">Dex</button></div>`}`;
  if (mem.monPeek) openPeek(esc(label(m)), body);
  else {
    const top = $('#sheet').classList.contains('on') ? $('#sheetPn').scrollTop : 0;
    openSheet(esc(label(m)), body);
    if (top) $('#sheetPn').scrollTop = top;
    mem.afterClose = () => { mem.monOpen = null; if (st.tab === 'team') renderTeam(); };
  }
  if (!x.dead) {
    const sig = [id, lvOf(x), x.m.species, x.m.item, x.m.moves.join(), st.ti].join('|');
    if (mem.ivhl && mem.ivhl.sig === sig) { $('#ivhl').innerHTML = mem.ivhl.html; paintIVs(mem.ivhl.medals); }
    else runHighlights(id, sig);
  }
}
// evolve inside the app: stats, ability and default name follow; a small evolution flash
function evolveMon(id, to) {
  const x = myMons().find(y => y.id === id); if (!x || !D.dex[to]) return;
  const from = x.m.species, el = $('#evspr'), tok = mem.evoTok = Date.now();
  const done = () => {
    if (mem.evoTok !== tok) return;   // undone or another evolution started meanwhile
    mem.evoTok = null;
    const orig = (curSave().party.concat(...curSave().boxes.map(b => b.mons))).find(m => monKey(m) === x.k);
    if (orig && orig.species === to) delete st.evoOver[x.k]; else st.evoOver[x.k] = to;
    touchState(); mem.ivhl = null;
    // only reopen the card if it's still the one showing (you may have closed it mid-animation)
    if ($('#evspr') && $('#sheet.on')) openMon(id); else rerender();
    const e2 = $('#evspr'); if (e2) e2.classList.add('evdone');
    toast(`${label(x.m)} evolved into ${to}!`, 2400);
  };
  if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
  el.classList.add('evolving');
  setTimeout(() => { el.innerHTML = spr(to, 72); }, 900);
  setTimeout(done, 1250);
}

// ================= IV highlights: what this mon's IVs let it do vs boss mons that a 0-IV copy can't
function formAt(sp, lv) {
  let s = normSp(sp); const path = [s];
  for (let n = 0; n < 3; n++) { const e = (EVO[s] || []).find(v => v.lv && v.lv <= lv); if (!e) break; s = e.to; path.push(s); }
  return {sp: s, path};
}
function bossesAhead() {
  const p = TPOS[st.ti];
  return order().filter(i => visible(i) && isBoss(D.trainers[i]) && TPOS[i] >= p && !beaten(D.trainers[i].n));
}
// Gen 3 accuracy of damaging moves that can miss (EK changes from moves.txt applied on top)
const ACC0 = {Thunder: 70, Blizzard: 70, 'Fire Blast': 85, 'Hydro Pump': 80, Megahorn: 85, 'Cross Chop': 80, 'Dynamic Punch': 50, 'Zap Cannon': 50, 'Rock Slide': 90,
  'Rock Throw': 90, 'Rock Tomb': 80, 'Rock Blast': 80, 'Mega Punch': 85, 'Mega Kick': 75, Slam: 75, 'Sky Uppercut': 90, 'Iron Tail': 75, Crabhammer: 85, 'Hyper Fang': 90,
  'High Jump Kick': 90, 'Jump Kick': 95, 'Rolling Kick': 85, Submission: 80, Aeroblast: 95, 'Sky Attack': 90, Fly: 95, Bounce: 85, 'Air Cutter': 95, 'Mud Shot': 95,
  Octazooka: 85, 'Muddy Water': 85, 'Hyper Beam': 90, 'Blast Burn': 90, 'Hydro Cannon': 90, 'Frenzy Plant': 90, Overheat: 90, 'Psycho Boost': 90, 'Steel Wing': 90,
  'Metal Claw': 95, 'Meteor Mash': 85, 'Crush Claw': 95, 'Bone Club': 85, Bonemerang: 90, 'Bone Rush': 80, 'Ice Ball': 90, Rollout: 90, 'Fury Cutter': 95, 'Pin Missile': 85,
  'Sand Tomb': 70, Whirlpool: 70, 'Fire Spin': 70, Wrap: 85, Bind: 75, Clamp: 75, 'Razor Leaf': 95, 'Take Down': 85, 'Egg Bomb': 75, Psywave: 80, Present: 90,
  'Super Fang': 90, Smog: 70, 'Sacred Fire': 95, 'Heat Wave': 90, 'Icy Wind': 95, 'Dragon Rage': 100, 'Sonic Boom': 90, 'Poison Sting': 100, Twineedle: 100};
const NEVER_MISS = ['Swift', 'Feint Attack', 'Faint Attack', 'Aerial Ace', 'Shock Wave', 'Magical Leaf', 'Vital Throw', 'Shadow Punch'];
const HICRIT = ['Slash', 'Crabhammer', 'Karate Chop', 'Razor Leaf', 'Cross Chop', 'Aeroblast', 'Air Cutter', 'Blaze Kick', 'Leaf Blade', 'Poison Tail', 'Sky Attack', 'Razor Wind', 'X-Scissor', 'X-scissors', 'Drill Run'];
function accOf(n) {
  if (NEVER_MISS.includes(n)) return 1;
  const ek = ((D.moves[n] || {}).ek || []).map(String).find(x => /^Accuracy/.test(x));
  const v = ek ? +((ek.match(/->\s*(\d+)/) || [])[1] || 100) : (ACC0[n] || 100);
  return v / 100;
}
// chance one click of this move KOs from full: rolls x crits x accuracy x their Focus Band
function koChance(z, att, def, abil) {
  const n = L.fixMove(z.name); let acc = accOf(n);
  if (abil === 'Compound Eyes' || abil === 'Compoundeyes') acc = Math.min(1, acc * 1.3);
  if (abil === 'Hustle' && z.cat === 'Physical') acc *= .8;
  const it = def.item || ''; if (/Bright ?Powder/i.test(it)) acc *= .9; if (/Lax Incense/i.test(it)) acc *= .95;
  if (NEVER_MISS.includes(n)) acc = 1;
  let stg = HICRIT.includes(n) ? 1 : 0; if (/Scope Lens/i.test(att.item || '')) stg++;
  const c = ['Battle Armor', 'Shell Armor'].includes(def.ability) ? 0 : [1 / 16, 1 / 8, 1 / 4, 1 / 3, 1 / 2][Math.min(stg, 4)];
  const pn = z.kills / z.n, pc = z.critKills / z.n;
  return acc * ((1 - c) * pn + c * pc) * (/Focus Band/i.test(it) ? .9 : 1);
}
const pctS = p => p >= .995 ? '' : ` ${Math.floor(p * 100)}%`;
// type-boost items the guides say you can always pick up, and from which split (index in D.splits) onward
const SURE_ITEMS = [['Silk Scarf', 'Normal', 1, 'Dewford, before Brawly'], ['Black Glasses', 'Dark', 3, 'Flannery split'], ['Charcoal', 'Fire', 3, 'Lavaridge'], ['Soft Sand', 'Ground', 3, 'by Flannery']];
const MEDAL = {gold: 6, silver: 5, bronze: 4, silverx: 3, bronzex: 2, punt: 1};
const MTAG = {gold: '<i class="mdl gold"></i>', silver: '<i class="mdl silver"></i>', bronze: '<i class="mdl bronze"></i>', silverx: '<i class="mdl risk"></i>', bronzex: '<i class="mdl risk"></i>', punt: '<i class="mdl punt"></i>'};
const MTXT = {gold: 'Outspeeds, OHKOs', silver: 'Tanks all (crits too), OHKOs', bronze: 'Outspeeds, tanks all (crits too), 2HKOs', silverx: 'Tanks a hit, OHKOs · crit kills', bronzex: 'Outspeeds, 2HKOs · crit kills', punt: 'Tanks all (crits too), OHKO'};
// what a mon will be at a level: its form, ability and moves (now + everything its line learns on the way)
function medalForm(m, lv0, lv) {
  const fm = formAt(m.species, lv), ab = evolvedAbility(normSp(m.species), fm.sp, m.ability), mv = new Map(m.moves.map(q => [mvName(q), null]));
  fm.path.forEach((sp, i) => {
    const inAt = i ? ((EVO[fm.path[i - 1]] || []).find(e => e.to === sp) || {}).lv || 0 : 0;
    const outAt = i < fm.path.length - 1 ? ((EVO[sp] || []).find(e => e.to === fm.path[i + 1]) || {}).lv || 999 : 999;
    for (const [l, q] of (D.dex[sp] || {ls: []}).ls) { const n = mvName(q); if (l <= lv0 || l > lv || l < inAt || mv.has(n)) continue; mv.set(n, {l, sp, delay: l > outAt}); }
  });
  return {fm, ab, mv};
}
// THE medal rule, shared by the IV medals and the calc's picker rings: one calc mon vs one foe, both at full HP.
// others = the rest of their side in doubles: surviving means surviving everyone's biggest hits together
function medalLook(me, foe, names, F, w, bSpe, ab, others = []) {
  // their Intimidate counts (the calc shows it too)
  me.boosts.atk = foe.ability === 'Intimidate' && !['Clear Body', 'White Smoke', 'Hyper Cutter'].includes(me.ability) ? -1 : 0;
  const sp = L.speedOf(me, bSpe, w), first = sp > L.speedOf(foe, false, w);
  const hs = names.map(n => { try { return L.moveLine(me, foe, n, F.me); } catch (e) { return null; } })
    .filter(z => z && !z.status && !z.err && !z.immune && !/Explosion|Self-Destruct/.test(z.name)).map(z => Object.assign(z, {p: koChance(z, me, foe, ab)}));
  const ko = hs.slice().sort((a, b) => b.p - a.p || b.lo - a.lo)[0] || null;
  const two = hs.find(z => z.kills === z.n || /guaranteed (O|2)HKO/.test(z.ko || '')) || null;
  const hits = f => f._moves.map(n => { try { return L.moveLine(f, me, n, F.foe, {theirs: true}); } catch (e) { return null; } }).filter(z => z && !z.status && !z.err);
  const top = (th, k) => th.slice().sort((a, b) => b[k] - a[k])[0], th = hits(foe), oth = others.map(hits);
  const hp = me.maxHP(), big = top(th, 'hi'), bigC = top(th, 'chi'), add = k => oth.reduce((n, q) => n + ((top(q, k) || {})[k] || 0), 0);
  const survN = (big ? big.hi : 0) + add('hi') < hp, survC = (bigC ? bigC.chi : 0) + add('chi') < hp, p = ko ? ko.p : 0;
  // a 2HKO leaves it alive once: Counter / Mirror Coat send that hit back doubled
  const back = two && foe._moves.some(n => L.fixMove(n) === (two.cat === 'Physical' ? 'Counter' : 'Mirror Coat')) ? k => 2 * Math.min(two[k], foe.maxHP() - 1) : () => 0;
  const two1 = survN && back('hi') + add('hi') < hp, twoC = survC && back('chi') + add('chi') < hp;
  const tier = first && p >= .95 ? 'gold' : !first && survC && p >= .95 ? 'silver' : first && twoC && two ? 'bronze'
    : !first && survN && p >= .95 ? 'silverx' : first && two1 && two ? 'bronzex' : survC && p >= .85 ? 'punt' : null;
  return {first, ko, two, p, survN, survC, big, bigC, tier, sp, hp};
}
// ================= rings in the calc's mon picker (boss fights): the medal each of your mons earns against the foe on the calc.
// Solid = right now, exactly what the calc will show (its moves and item, never above the level cap).
// Dashed = only at the cap: more levels, an evolution or a level-up move, or an item you can always get by then.
const RINGS = ['gold', 'silver', 'bronze'];
function ringOf(x, t, foes) {
  const bi = TIDX[t.n], m = x.m, w = fieldOf(t).weather, cap = (capFor(bi) || {}).cap || null, lv0 = lvOf(x);
  const at = cap || Math.max(lv0, ...t.m.map(q => q.l)), now = cap ? Math.min(fightLv(x, t), cap) : fightLv(x, t);
  const sig = [t.n, foes.map(f => f.s + f.l).join('+'), x.k, m.species, m.item || '', m.moves.join(), now, at, w || ''].join('~');
  const C = mem.ringC || (mem.ringC = new Map()); if (C.has(sig)) return C.get(sig); if (C.size > 800) C.clear();
  const F = L.fields({weather: w, badges: t.b, doubles: foes.length > 1}), FO = foes.map(f => L.mkMon(foeInput(f, null, 0)));
  const best = (o, names, ab) => {
    let r = null; const me = L.mkMon(Object.assign({nature: m.nature, ivs: m.ivs, item: m.item, ability: ab, moves: names}, o));
    FO.forEach((foe, i) => { const q = medalLook(me, foe, names, F, w, t.b >= 2, ab, FO.filter((_, k) => k !== i)); if (RINGS.includes(q.tier) && (!r || MEDAL[q.tier] > MEDAL[r.kind])) r = {kind: q.tier, foe: foes[i].s, hit: q.tier === 'bronze' ? q.two : q.ko}; });
    return r;
  };
  const rank = r => r ? MEDAL[r.kind] : 0;
  let out = null;
  try {
    out = best({species: calcName(m.species), level: now}, m.moves.map(mvName), m.ability);
    if (rank(out) < MEDAL.gold) {
      const {fm, ab, mv} = medalForm(m, lv0, at), sp = calcName(fm.sp), names = [...mv.keys()], need = extra => `Lv${at}${fm.sp !== normSp(m.species) ? ' ' + fm.sp : ''}${extra ? ' + ' + extra : ''}`, c = best({species: sp, level: at}, names, ab);
      if (rank(c) > rank(out)) out = Object.assign(c, {soon: need(mv.get(c.hit.name) ? shortMv(c.hit.name) : '')});
      const sk = splitIdx(bi);
      if (rank(out) < MEDAL.gold) for (const [it, ty, from] of SURE_ITEMS) {
        if (sk < from || it === m.item || (sk === 3 && from === 3 && TPOS[bi] < TPOS[D.splits[3].leader])) continue;
        const q = best({species: sp, level: at, item: it}, names, ab); if (q && q.kind === 'gold' && q.hit.type === ty) { out = Object.assign(q, {soon: need(it)}); break; }
      }
    }
  } catch (e) { out = null; }
  if (out) { out.lv = out.soon ? at : now; out.cap = cap; }
  C.set(sig, out); return out;
}
// paint rings on buttons already on screen (els: [button, mon key]); works in short bursts so the picker opens at once
function paintRings(els, t, foes) {
  if (!t || !foes.length) return;
  const mons = new Map(alive().map(x => [x.k, x])); let i = 0;
  const step = () => {
    const t0 = performance.now();
    while (i < els.length && performance.now() - t0 < 24) {
      const [el, k] = els[i++], x = mons.get(k); if (!x || !el.isConnected) continue;
      const r = ringOf(x, t, foes); if (!r) continue;
      el.classList.add('rg', 'rg-' + r.kind); if (r.soon) el.classList.add('soon');
      el.setAttribute('aria-label', `${label(x.m)}, ${r.kind} medal${foes.length > 1 ? ' vs ' + r.foe : ''}${r.soon ? ' at ' + r.soon : ''}`);
      const sub = el.querySelector('.sub'); if (sub && (r.soon || foes.length > 1)) sub.textContent = r.soon || `→ ${r.foe}`;
    }
    if (i < els.length && els[i][0].isConnected) setTimeout(step, 0);
  };
  step();
}
function ringLegend(t, foes) {
  const c = (capFor(TIDX[t.n]) || {}).cap;
  return `<div class="rgl"><b>Medals vs ${esc(foes.map(f => f.s).join(' + '))}${c ? `, at or under the Lv${c} cap` : ''}</b><span><i class="mdl gold"></i>faster, OHKOs</span><span><i class="mdl silver"></i>slower, survives even a crit, OHKOs</span><span><i class="mdl bronze"></i>faster, survives even a crit, 2HKOs</span><span><i class="mdl dash"></i>not yet: needs what's written under it</span></div>`;
}
function runHighlights(id, sig) {
  const x = myMons().find(y => y.id === id), box = $('#ivhl'); if (!x || !box) return;
  const bosses = bossesAhead();
  if (!bosses.length) { box.innerHTML = '<p class="mut sm">No bosses left ahead.</p>'; return; }
  const m = x.m, lv0 = lvOf(x), zero = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
  const feats = []; let k = 0, firstInfo = null;
  const one = bi => {
    const t = D.trainers[bi], cap = capFor(bi), sk = splitIdx(bi);
    const lv = Math.max(lv0, cap && cap.cap ? cap.cap : Math.max(...t.m.map(q => q.l)));
    const {fm, ab, mv} = medalForm(m, lv0, lv);
    const base = {species: calcName(fm.sp), level: lv, nature: m.nature, ability: ab, item: m.item, moves: [...mv.keys()]};
    const mk = (ivs, item) => L.mkMon(Object.assign({}, base, {ivs}, item != null ? {item} : {}));
    const R = mk(m.ivs), Z = mk(zero);
    const F = L.fields({weather: t.w, badges: t.b, doubles: !!t.d});
    const spOf = mon => L.speedOf(mon, t.b >= 2, t.w);
    if (!firstInfo) firstInfo = {t, lv, fm, R, Z};
    const aceLv = Math.max(...t.m.map(q => q.l));
    const items = SURE_ITEMS.filter(([, , from]) => sk >= from && !(sk === 3 && TPOS[bi] < TPOS[D.splits[3].leader]));
    t.m.forEach((q, j) => {
      let foe; try { foe = L.mkMon(foeInput(q, null, j)); } catch (e) { return; }
      const sF = L.speedOf(foe, false, t.w);
      const names = [...mv.keys()], look = me => medalLook(me, foe, names, F, t.w, t.b >= 2, ab);
      const r = look(R), z = look(Z);
      let use = r, item = null;
      if ((MEDAL[r.tier] || 0) < MEDAL.gold) for (const [it, ty] of items) {
        if (it === m.item) continue;
        const ri = look(mk(m.ivs, it)); if (ri.tier !== 'gold' || !ri.ko || ri.ko.type !== ty) continue;
        const zi = look(mk(zero, it)); if (zi.tier === 'gold') continue;
        use = ri; item = it; z.cmp = zi; break;
      }
      const zz = item ? z.cmp : z;
      if (!use.tier || (MEDAL[use.tier] || 0) <= (MEDAL[zz.tier] || 0)) return;
      // which IVs made the difference
      const keys = new Set(), sAt = (v) => spOf(mk(Object.assign({}, m.ivs, {spe: v}), item));
      if (use.first && !zz.first) keys.add('spe');
      const hit = ['bronze', 'bronzex'].includes(use.tier) ? use.two : use.ko;
      if (hit && zz.p < use.p) keys.add(hit.cat === 'Physical' ? 'atk' : 'spa');
      const kb = ['silver', 'bronze', 'punt'].includes(use.tier) ? (use.survC && !zz.survC ? use.bigC : null) : (use.survN && !zz.survN ? use.big : null);
      if (kb) { keys.add('hp'); keys.add(kb.cat === 'Physical' ? 'def' : 'spd'); }
      const ivs = [...keys].filter(kk => m.ivs[kk] > 0);
      let need = null; if (keys.has('spe')) { for (let v = 0; v <= 31; v++) if (sAt(v) > sF) { need = v; break; } }
      const mvI = mv.get(hit.name) || mv.get(L.fixMove(hit.name));
      const why = [use.first && !zz.first ? 'slower' : '', ['silver', 'bronze', 'punt'].includes(use.tier) && !zz.survC ? 'a crit kills it' : '',
        ['silverx', 'bronzex'].includes(use.tier) && !zz.survN ? 'dies' : '', zz.p < use.p && ['gold', 'silver', 'silverx', 'punt'].includes(use.tier) && zz.p < .95 ? `OHKO ${Math.floor(zz.p * 100)}%` : '',
        ['bronze', 'bronzex'].includes(use.tier) && !zz.two ? 'no 2HKO' : ''].filter(Boolean).join(' · ');
      feats.push({bi, t, lv, fm, q, kind: use.tier, ace: q.l === aceLv, item, ivs, need,
        score: MEDAL[use.tier] + (q.l === aceLv ? .5 : 0),
        mvTxt: `${shortMv(hit.name)}${['gold', 'silver', 'silverx', 'punt'].includes(use.tier) ? pctS(use.p) : ''}${mvI ? (mvI.delay ? ` · keep ${mvI.sp} to ${mvI.l}` : ` · learns ${mvI.l}`) : ''}`, why});
    });
  };
  const step = () => {
    const t0 = performance.now();
    while (k < bosses.length && performance.now() - t0 < 40) { try { one(bosses[k]); } catch (e) { (window.__ivErr = window.__ivErr || []).push(String(e)); } k++; }
    if (k < bosses.length) { setTimeout(step, 0); return; }
    // safe punts only when there are fewer than 3 real medals
    const real = feats.filter(f => MEDAL[f.kind] >= MEDAL.bronzex);
    const show = real.length < 3 ? feats : real;
    const medals = {};
    for (const f of show) for (const kk of f.ivs) if (['gold', 'silver', 'bronze'].includes(f.kind) && (MEDAL[f.kind] > (MEDAL[medals[kk]] || 0))) medals[kk] = f.kind;
    const html = ivHtml(x, bosses, show, firstInfo);
    mem.ivhl = {id, sig, html, medals}; const b2 = $('#ivhl'); if (b2) { b2.innerHTML = html; paintIVs(medals); }
  };
  setTimeout(step, 30);
}
function paintIVs(medals) { for (const el of $$('#sheetPn [data-ivk], #peekPn [data-ivk]')) { el.classList.remove('gold', 'silver', 'bronze'); if (medals && medals[el.dataset.ivk]) el.classList.add(medals[el.dataset.ivk]); } }
function ivHtml(x, bosses, feats, fi) {
  const ivc = f => f.ivs.map(kk => `<span class="ivc ${['gold', 'silver', 'bronze'].includes(f.kind) ? f.kind : ''}">${STATN[STATK.indexOf(kk)]} ${x.m.ivs[kk]}${kk === 'spe' && f.need != null ? ` <i>(${f.need}+)</i>` : ''}</span>`).join('');
  const card = f => `<div class="ivf m-${f.kind}">${spr(f.q.s, 40)}<div class="grow"><div class="ivt"><span class="md">${MTAG[f.kind]}</span>${esc(f.q.s)} <span class="mut">${f.q.l}</span>${f.ace ? '<span class="ace">ACE</span>' : ''}</div>
      <div class="ivx">${MTXT[f.kind]} · <b>${esc(f.mvTxt)}</b>${f.item ? ` <span class="ivit">◆ ${esc(f.item)}</span>` : ''}</div>
      <div class="ivz">${ivc(f)}${f.why ? `<span>0 IVs: ${esc(f.why)}</span>` : ''}</div></div></div>`;
  const bossName = t => esc(t.n.replace(/ \[(Tag|\w+)\]| @ .*$/g, ''));
  const ord = (a, b) => b.score - a.score;
  let h = '';
  const nb = D.trainers[bosses[0]], now = feats.filter(f => f.bi === bosses[0]).sort(ord);
  h += `<div class="ivbh">${bossName(nb)} <span class="mut">· Lv ${fi ? fi.lv : '?'}${fi && normSp(x.m.species) !== fi.fm.sp ? ' ' + esc(fi.fm.sp) : ''}</span></div>`;
  h += now.length ? now.map(card).join('') : `<p class="mut sm" style="margin:2px 2px 8px">No medals here.</p>`;
  const later = feats.filter(f => f.bi !== bosses[0]).sort((a, b) => ord(a, b) || TPOS[a.bi] - TPOS[b.bi]).slice(0, 16).sort((a, b) => TPOS[a.bi] - TPOS[b.bi] || ord(a, b));
  if (later.length) {
    const cnt = {gold: 0, silver: 0, bronze: 0}; later.forEach(f => { if (cnt[f.kind] != null) cnt[f.kind]++; });
    h += `<details class="ivlater"><summary>Later bosses <span class="ivcnt">${['gold', 'silver', 'bronze'].filter(c => cnt[c]).map(c => `<i class="mdl ${c}"></i>${cnt[c]}`).join(' ')}</span><span class="mut">${later.length}</span></summary>`;
    let cur = null;
    for (const f of later) { if (f.bi !== cur) { cur = f.bi; h += `<div class="ivbs">${bossName(f.t)} <span class="mut">· Lv ${f.lv}${normSp(x.m.species) !== f.fm.sp ? ' ' + esc(f.fm.sp) : ''}</span></div>`; } h += card(f); }
    h += `</details>`;
  }
  h += `<details class="howto"><summary>How medals work ▸</summary><p class="mut sm"><i class="mdl gold"></i> faster + OHKO · <i class="mdl silver"></i> slower, survives everything (crits too) + OHKO · <i class="mdl bronze"></i> faster, survives everything (crits too) + 2HKO · <i class="mdl risk"></i> silver or bronze but a crit can kill · <i class="mdl punt"></i> survives everything + 85%+ OHKO. Only shown when a 0-IV copy (same nature, level, item) can't. Bordered IVs are the ones that earned it. ◆ items are ones the guides say you can always get by then. Level caps, crits, accuracy and Focus Band counted.</p></details>`;
  return h;
}
// ================= levelling in the app: offer each level-up move so the moveset stays right without a new save
function learnsBetween(x, a, b) {
  const known = new Set(x.m.moves.map(mvName));
  return ((D.dex[normSp(x.m.species)] || {ls: []}).ls).filter(([l, q]) => l > a && l <= b && !known.has(mvName(q))).map(([l, q]) => ({k: x.k, l, mv: mvName(q)}));
}
function setLevel(x, v, after) {
  const old = lvOf(x); v = Math.max(1, Math.min(100, v));
  if (v === x.m.level) delete st.lvOver[x.k]; else st.lvOver[x.k] = v;
  touchState(); if (after) after();
  if (v > old) queueLearn(learnsBetween(x, old, v), after);
}
function queueLearn(list, after) {
  if (!list.length) return;
  const q = mem.learn || (mem.learn = {q: [], done: 0, after: null});
  q.q.push(...list); if (after) q.after = after;
  if (!$('#mpick') || !$('#mpick').classList.contains('learn')) showLearn();
}
function showLearn() {
  const L0 = mem.learn; if (!L0) return;
  let it, x;
  while ((it = L0.q.shift())) { x = myMons().find(y => y.k === it.k); if (x && !x.m.moves.map(mvName).includes(it.mv)) break; }
  let el = $('#mpick'); if (!el) { el = document.createElement('div'); el.id = 'mpick'; el.className = 'mpick'; document.body.appendChild(el); }
  if (!it) { el.classList.remove('on', 'learn'); const a = L0.after; mem.learn = null; if (a) a(); return; }
  L0.cur = it; L0.done++;
  const mv = x.m.moves.map(mvName), left = L0.q.length;
  el.innerHTML = `<div class="mpb" data-lx></div><div class="mpp lrn" role="dialog" aria-label="New move">
    <div class="mph"><div class="row" style="gap:8px">${spr(x.m.species, 40)}<div><b>${esc(label(x.m))} learns</b><div class="mut sm2">Lv ${it.l}${left ? ` · ${left} more after this` : ''}</div></div></div><button class="xbtn" data-lx aria-label="Close">×</button></div>
    <div class="lnew">${mchip(it.mv)}</div>
    ${mv.length < 4 ? `<button class="btn pri wide" data-llearn>Learn ${esc(it.mv)}</button>` : `<div class="mut sm" style="margin:4px 2px 6px">Forget a move for it:</div><div class="lrnm">${mv.map((q, i) => `<button class="lfg" data-lforget="${i}">${mchip(q)}</button>`).join('')}</div>`}
    <div class="row" style="margin-top:10px"><button class="btn grow" data-lskip>Don't learn</button>${left ? `<button class="btn" data-lskipall>Skip all</button>` : ''}</div></div>`;
  el.classList.add('on', 'learn');
}
function learnClick(e) {
  const el = $('#mpick'); if (!el || !el.classList.contains('learn') || !el.contains(e.target)) return false;
  if (mem.mvSwap) return mvSwapClick(e);
  const L0 = mem.learn, it = L0 && L0.cur; if (!it) return true;
  const tg = e.target, x = myMons().find(y => y.k === it.k);
  const keep = moves => { st.moveOver[it.k] = {moves, lv: Math.max(it.l, (st.moveOver[it.k] || {}).lv || 0)}; touchState(); toast(`${label(x.m)} learned ${it.mv}`); };
  if (tg.closest('[data-llearn]') && x) keep(x.m.moves.map(mvName).concat(it.mv));
  else if (tg.closest('[data-lforget]') && x) { const mv = x.m.moves.map(mvName); const i = +tg.closest('[data-lforget]').dataset.lforget; const old = mv[i]; mv[i] = it.mv; keep(mv); toast(`${label(x.m)} forgot ${old} and learned ${it.mv}`); }
  else if (tg.closest('[data-lskipall]') || tg.closest('[data-lx]')) L0.q = [];
  else if (!tg.closest('[data-lskip]')) return true;
  showLearn(); return true;
}
// ================= hold a move on a mon's card: swap it for one it has forgotten
// groups: 'save' = the save still has it (replaced in the app), 'lv' = level-up moves the Move Relearner can teach now,
// 'pre' = only an earlier form learns it (up to the level it evolved), so the relearner can't bring it back
function forgottenMoves(x) {
  const m = x.m, lv = lvOf(x), id = n => key(L.fixMove(mvName(n))), have = new Set(m.moves.map(id)), out = [];
  const add = (q, l, g, from) => { const i = id(q); if (have.has(i)) return; have.add(i); out.push({mv: mvName(q), l, g, from}); };
  const ls = (sp, top) => ((D.dex[normSp(sp)] || {}).ls || []).filter(([l]) => l <= top).slice().reverse();
  (m.movesFrom || []).forEach(q => add(q, 0, 'save'));
  ls(m.species, lv).forEach(([l, q]) => add(q, l, 'lv'));
  for (let to = normSp(m.species), sp = preEvo(to), n = 0; sp && n < 3; to = normSp(sp), sp = preEvo(sp), n++) {
    const e = (EVO[sp] || []).find(v => normSp(v.to) === to);
    ls(sp, Math.min(lv, (e && e.lv) || lv)).forEach(([l, q]) => add(q, l, 'pre', sp));
  }
  return out;
}
// fights still ahead whose plan (or another plan tab) uses this move on this mon
function plansUsing(x, mv) {
  return Object.keys(st.plans).filter(n => TIDX[n] != null && !beaten(n) && [st.plans[n]].concat(st.plans[n].alts || []).some(p =>
    (p.steps || []).some(s => s.kind === 'move' && L.sameMove(s.mv, mv) && (stepMon(s) || {}).k === x.k)));
}
function openMvSwap(id, i) {
  const x = myMons().find(y => y.id === id); if (!x || x.dead || x.m.moves[i] == null) return;
  const old = mvName(x.m.moves[i]), list = forgottenMoves(x), used = plansUsing(x, old);
  mem.mvSwap = {k: x.k, i, old, list};
  const line = (mv, tag) => { const o = moveInfo(mv);
    return `<span class="fgt">${mchip(mv)}${tag ? `<span class="fgl">${tag}</span>` : ''}${o.acc && o.acc < 100 ? `<span class="fgl">${o.acc}% acc</span>` : ''}${o.prio ? `<span class="fgl">priority ${o.prio > 0 ? '+' : ''}${o.prio}</span>` : ''}</span><span class="fge">${esc(o.eff || '')}</span>`; };
  const grp = (g, title, note) => { const r = list.map((q, n) => [q, n]).filter(([q]) => q.g === g);
    return r.length ? `<div class="fgh"><b>${title}</b>${note ? `<span class="mut">${note}</span>` : ''}</div>${r.map(([q, n]) => `<button class="fgm" data-fgm="${n}">${line(q.mv, g === 'pre' ? `${esc(q.from)} Lv ${q.l}` : q.l ? `Lv ${q.l}` : '')}</button>`).join('')}` : ''; };
  let el = $('#mpick'); if (!el) { el = document.createElement('div'); el.id = 'mpick'; el.className = 'mpick'; document.body.appendChild(el); }
  el.innerHTML = `<div class="mpb" data-fgx></div><div class="mpp lrn" role="dialog" aria-label="Swap a move">
    <div class="mph"><div class="row" style="gap:8px">${spr(x.m.species, 40)}<div><b>Swap ${esc(old)}</b><div class="mut sm2">${esc(label(x.m))} · Lv ${lvOf(x)}</div></div></div><button class="xbtn" data-fgx aria-label="Close">×</button></div>
    <div class="fgm now">${line(old, 'now')}</div>
    ${used.length ? `<div class="tcw">Your plan for ${esc(used.slice(0, 2).map(n => n.replace(/ @ .*$/, '')).join(' and '))}${used.length > 2 ? ` and ${used.length - 2} more` : ''} uses ${esc(old)}.</div>` : ''}
    ${grp('save', 'In your save')}${grp('lv', 'Forgotten moves', canRelearn(D.trainers[st.ti]) ? 'Move Relearner, 1 Heart Scale' : 'Move Relearner, once you reach Fallarbor')}${grp('pre', 'From before it evolved', 'the Relearner can\'t teach these')}
    ${list.length ? '<p class="mut sm2" style="margin:10px 2px 0">Every calc uses the new move until you load a newer save.</p>' : '<p class="mut sm" style="margin:10px 2px 0">No forgotten moves at this level.</p>'}</div>`;
  el.classList.add('on', 'learn');
}
function closeMvSwap() { mem.mvSwap = null; const el = $('#mpick'); if (el) el.classList.remove('on', 'learn'); }
function mvSwapClick(e) {
  const S = mem.mvSwap, b = e.target.closest('[data-fgm]');
  if (b) { const q = S.list[+b.dataset.fgm], x = myMons().find(y => y.k === S.k); closeMvSwap(); if (q && x) swapMove(x, S.i, q); }
  else if (e.target.closest('[data-fgx]')) closeMvSwap();
  return true;
}
function setMoves(x, moves, lv) {
  const from = x.m.movesFrom || x.m.moves;
  if (from.length === moves.length && from.every((q, i) => L.sameMove(q, moves[i]))) delete st.moveOver[x.k];
  else st.moveOver[x.k] = {moves, lv: Math.max(lv, (st.moveOver[x.k] || {}).lv || 0)};
  touchState();
  if (mem.monOpen) openMon(mem.monOpen); else rerender();
  if (mem.calc && mem.monPeek) drawCalc();   // the card is open on top of the calc
}
function swapMove(x, i, q) {
  const mv = x.m.moves.slice(), old = mvName(mv[i]); mv[i] = q.mv;
  setMoves(x, mv, q.l || 0); toast(`${label(x.m)}: ${old} → ${q.mv}`, 2400);
}
// level the whole box (or party) to one level, then walk through the new moves
function openLevelBox() {
  const cap = capFor(st.ti), mons = alive();
  const v0 = Math.max(...mons.map(lvOf)), def = cap && cap.cap ? Math.max(cap.cap, 1) : v0;
  mem.lvBox = {v: def, scope: 'box'};
  const draw = () => {
    const sel = mem.lvBox.scope === 'party' ? mons.filter(x => x.party) : mons, up = sel.filter(x => lvOf(x) < mem.lvBox.v);
    const moves = up.reduce((n, x) => n + learnsBetween(x, lvOf(x), mem.lvBox.v).length, 0);
    $('#lvbx').innerHTML = `<div class="seg" data-lbs><button class="${mem.lvBox.scope === 'party' ? 'on' : ''}" data-v="party">Party</button><button class="${mem.lvBox.scope === 'box' ? 'on' : ''}" data-v="box">Whole box</button></div>
      <div class="row" style="margin-top:12px;justify-content:center"><div class="stp" style="width:170px"><button data-lbd="-1" aria-label="Level down">−</button><b>Lv ${mem.lvBox.v}</b><button data-lbd="1" aria-label="Level up">+</button></div></div>
      ${cap && cap.cap ? `<div class="row" style="justify-content:center;margin-top:6px"><button class="lnk" data-lbcap>${esc(cap.who)} cap: ${cap.cap}</button></div>` : ''}
      <p class="mut sm" style="text-align:center;margin:10px 0">${up.length} mon${up.length === 1 ? '' : 's'} go up${moves ? ` · ${moves} new move${moves === 1 ? '' : 's'} to decide` : ''}</p>
      <button class="btn pri wide" data-lbgo ${up.length ? '' : 'disabled'}>Level up</button>`;
  };
  openSheet('Level up', `<div id="lvbx"></div>`, () => {
    draw();
    $('#lvbx').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.lbd) mem.lvBox.v = Math.max(1, Math.min(100, mem.lvBox.v + +b.dataset.lbd));
      else if (b.hasAttribute('data-lbcap')) mem.lvBox.v = cap.cap;
      else if (b.closest('[data-lbs]')) mem.lvBox.scope = b.dataset.v;
      else if (b.hasAttribute('data-lbgo')) {
        const v = mem.lvBox.v, sel = (mem.lvBox.scope === 'party' ? mons.filter(x => x.party) : mons).filter(x => lvOf(x) < v);
        const q = []; let evo = 0;
        for (const x of sel) { q.push(...learnsBetween(x, lvOf(x), v)); if (x.m.level === v) delete st.lvOver[x.k]; else st.lvOver[x.k] = v; }
        touchState(); closeSheet(); renderTeam();
        for (const x of myMons().filter(y => sel.some(z => z.k === y.k))) if (evoReady(x)) evo++;
        toast(`${sel.length} mon${sel.length === 1 ? '' : 's'} now Lv ${v}${evo ? ` · ${evo} can evolve` : ''}`, 2400);
        queueLearn(q, () => { if (st.tab === 'team') renderTeam(); });
        return;
      }
      draw();
    });
  });
}

// hold a mon on the Battle page or in the calc: its profile pops up over where you are
function peekMon(k) { const x = myMons().find(y => y.k === k); if (!x) return; mem.monPeek = true; openMon(x.id); }
function openPeek(title, body) {
  let el = $('#peek');
  if (!el) { el = document.createElement('div'); el.id = 'peek'; el.className = 'sheet peek'; el.setAttribute('role', 'dialog'); el.innerHTML = '<div class="bd" data-peekx></div><div class="pn" id="peekPn"></div>'; document.body.appendChild(el); }
  const pn = $('#peekPn'), keep = el.classList.contains('on') ? pn.scrollTop : 0;
  pn.innerHTML = `<div class="grab"><h2>${title}</h2><button class="xbtn" data-peekx aria-label="Close">×</button></div><div>${body}</div>`;
  el.classList.add('on'); document.body.style.overflow = 'hidden'; pn.scrollTop = keep; mem.peekAt = Date.now();
}
function closePeek() {
  const el = $('#peek'); if (!el || !el.classList.contains('on')) return false;
  el.classList.remove('on'); mem.monPeek = false; mem.monOpen = null;
  if (!$('#sheet').classList.contains('on')) document.body.style.overflow = '';
  if (mem.calc) drawCalc(); else rerender();
  return true;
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
// short guide card for the top of the Run tab; the full notes fold out underneath
function guideBrief() {
  const t = D.trainers[st.ti], k = splitIdx(st.ti), sp = D.splits[k];
  if (!G) return `<div class="card lock"><b>Guide</b><p class="sm mut">Locked on this copy because the site is public. Enter your key once; it syncs to your other devices.</p>
    <div class="row"><input type="text" id="gkey" placeholder="Guide key" autocomplete="off" autocapitalize="off" autocorrect="off"><button class="btn pri" data-act="unlock">Unlock</button></div></div>`;
  const s = G.splits[k] || {}, top = (l, n) => forMe(l || []).slice(0, n);
  const plan = top(G.tr[st.ti], 3), dos = top(s.do, 3), wo = top(s.watch, 3);
  let h = `<div class="card gbrief">`;
  if (plan.length) h += `<div class="sh">Beating ${esc(t.n.replace(/ @ .*$/, ''))}</div><ul class="gl">${plan.map(gl).join('')}</ul>`;
  if (dos.length) h += `<div class="sh do">${esc(sp.n)} split</div><ul class="gl">${dos.map(gl).join('')}</ul>`;
  if (wo.length) h += `<div class="sh wo">Watch out</div><ul class="gl">${wo.map(gl).join('')}</ul>`;
  h += `<details class="gmore"><summary>Full guide</summary><div id="guideFull">${guidesHtml()}</div></details></div>`;
  return h;
}
function renderGuides() { const el = $('#guideFull'); if (el) { el.innerHTML = guidesHtml(); if (G) drawLibrary(); } }
function guidesHtml() {
  const t = D.trainers[st.ti], k = splitIdx(st.ti), sp = D.splits[k];
  let h = '';
  if (!G) return '';
  // this trainer: plan from the guides, then what the data says about their team
  const plan = G ? forMe(G.tr[st.ti]) : [];
  const tips = tipsFor(t);
  h += `<h3>Beating ${esc(t.n)}</h3><div class="card tips">${plan.length ? `<ul class="gl plan">${plan.map(gl).join('')}</ul>` : ''}
    ${tips.map(x => `<div class="tip k-${x.k}">${x.s ? spr(x.s, 32) : '<i class="tdot"></i>'}<span>${x.s ? `<b>${esc(x.s)}</b> ` : ''}${esc(x.x)}</span></div>`).join('')}
    ${t.no ? `<ul class="gl">${t.no.map(gl).join('')}</ul>` : ''}</div>`;
  // between here and the next trainer
  const bw = betweenHere(st.ti);
  const nxT = bw.nx != null ? D.trainers[bw.nx] : null;
  const lines = [];
  for (const m of bw.encs) { const r = encOf(m); lines.push(`<li class="ge"><b>${esc(MET_NAME[m])}</b> encounter <span class="mut">${r ? `· ${r.s}${r.mon ? ': ' + esc(r.mon) : ''}` : '· not logged'}</span></li>`); }
  for (const it of bw.items) lines.push(`<li class="gi"><b>${esc(it.nm)}</b> <span class="mut">· ${esc(it.where)}: ${esc(it.how)}</span>${it.ek ? '' : ' <span class="vn">vanilla spot</span>'}</li>`);
  for (const n of bw.notes) lines.push(gl(n));
  h += `<h3>Before ${nxT ? esc(nxT.n) : 'the end'}</h3><div class="card">${lines.length ? `<ul class="gl">${lines.join('')}</ul>` : '<p class="mut sm" style="margin:0">Nothing to pick up before the next trainer.</p>'}</div>`;
  // this split at a glance
  h += `<h3>${esc(sp.n)} split</h3>`;
  if (G) {
    const s = G.splits[k] || {};
    const grp = (lbl, list, cls) => { const l = forMe(list); return l.length ? `<div class="sh ${cls}">${lbl}</div>${ul(l)}` : ''; };
    h += `<div class="card glance">${grp('Do', s.do, 'do')}${grp('Plan', s.plan, 'pl')}${grp('Watch out', s.watch, 'wo')}${s.par ? `<p class="par">${esc(s.par)}</p>` : ''}</div>`;
    h += `<details class="card basics"><summary>Run basics</summary><div class="sh">How the AI thinks</div>${ul(G.basics.ai)}<div class="sh">General</div>${ul(G.basics.run)}</details>`;
    h += `<div class="srch" style="position:static"><input type="search" id="gq" placeholder="Search all notes" value="${esc(mem.guideQ)}"></div><div id="glib"></div>`;
  } else h += `<p class="mut sm">Unlock the guides to see this split at a glance.</p>`;
  return h;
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
  let h = `${splitBar()}<h2 style="margin-top:4px">Guide</h2>${guideBrief()}<div class="card runc" style="margin-top:14px"><div class="row"><div class="grow"><b style="font-size:17px">This run</b><div class="meta2"><span>Started ${fmtD(r.start)}</span><span>${s.beat} trainers beaten</span><span>Now: ${esc(t.n)}</span></div></div><button class="btn sm" data-act="endrun">End run</button></div>
    <div class="stats4"><div><b>${s.caught}</b><span>caught</span></div><div><b>${s.delayed}</b><span>delayed</span></div><div><b>${s.missed}</b><span>missed</span></div><div><b>${s.left}</b><span>left</span></div><div class="red"><b>${s.deaths}</b><span>deaths</span></div></div></div>`;
  // encounters by split: the split you're in (and the one before) open, the rest folded away
  h += `<h2>Encounters</h2><div class="card encl">`;
  let lastSplit = -1; const curK = splitIdx(st.ti);
  const mets = Object.keys(FIRST_POS).sort((a, b) => FIRST_POS[a] - FIRST_POS[b]);
  for (const m of mets) {
    const p = FIRST_POS[m]; const k = D.splits.findIndex(x => x.pos >= p);
    if (k !== lastSplit) {
      if (lastSplit !== -1) h += `</details>`;
      lastSplit = k; const inS = mets.filter(q => D.splits.findIndex(x => x.pos >= FIRST_POS[q]) === k), dn = inS.filter(q => encOf(q)).length;
      h += `<details class="esd" ${k === curK || k === curK - 1 ? 'open' : ''}><summary class="esp" style="--sc:${SPLIT_COL[k] || 'var(--mut)'}"><i class="spc"></i>${esc((D.splits[k] || {n: 'Post-game'}).n)} split<span class="mut">${dn}/${inS.length}</span></summary>`;
    }
    const e = encOf(m);
    const dead = e && e.mon && Object.values(r.deaths).some(d => famOf(d.species) === famOf(e.mon));
    h += `<button class="erow" data-encedit="${esc(m)}"><span class="es s-${e ? e.s : 'open'}">${e ? (e.s === 'caught' ? '✓' : e.s === 'missed' ? '✕' : '⏸') : '·'}</span><span class="grow">${esc(MET_NAME[m])}</span>${e && e.mon ? `${spr(e.mon, 32)}<span class="${dead ? 'deadm' : ''}">${esc(e.mon)}</span>` : `<span class="mut sm">${e ? e.s : ''}</span>`}${e && e.src === 'save' ? '<span class="src">save</span>' : ''}</button>`;
  }
  if (lastSplit !== -1) h += `</details>`;
  h += `</div>`;
  h += plansSection();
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
  $('#v-run').innerHTML = h; if (G) drawLibrary();
  drawSyncCard();
}
// each split's theme colour, used to mark the folded encounter lists
const SPLIT_COL = ['#7b6146', '#66731f', '#3c4fc0', '#b5521d', '#5c6673', '#2e86c1', '#a03a8a', '#137c86', '#5a3fa8'];
function nextFights() {
  const lb = lastBeaten(); const nt = lb == null ? order().find(visible) : nextVisible(lb, 1);
  const p = nt != null ? TPOS[nt] : -1;
  const nb = order().find(i => visible(i) && isBoss(D.trainers[i]) && TPOS[i] >= p && !beaten(D.trainers[i].n));
  return {nt: nt != null ? D.trainers[nt].n : null, nb: nb != null ? D.trainers[nb].n : null};
}
function plansSection() {
  const names = Object.keys(st.plans).filter(n => TIDX[n] != null).sort((a, b) => (TPOS[TIDX[a]] || 0) - (TPOS[TIDX[b]] || 0));
  let h = `<h2>All plans</h2>`;
  if (!names.length) return h + `<div class="card empty">No plans yet. On Battle, tap one of their mons and use ＋ on a move.</div>`;
  const {nt, nb} = nextFights();
  const pin = n => n === nt ? 'Next fight' : n === nb ? 'Next boss' : '';
  const row = n => {
    const p = st.plans[n], i = TIDX[n], tt = D.trainers[i], all = plansOf(n), steps = (p.steps || []).length, pn = pin(n), hid = !!st.planHide[n];
    return `<div class="prow${hid ? ' hid' : ''}"><button class="li" data-ti="${i}"><div class="grow"><div class="nm">${esc(n.replace(/ @ .*$/, ''))}${pn ? ` <span class="ptag pin">${pn}</span>` : ''}${beaten(n) ? ' <span class="ptag done">beaten</span>' : ''}</div>
      <div class="sub">${esc(tt ? tt.a : '')}${all.length > 1 ? ` · ${all.length} plans` : ''}${p.lead ? ' · lead ' + esc(p.lead) : ''} · ${steps} step${steps === 1 ? '' : 's'}</div></div>${tt ? spr(tt.m[0].s, 40) : ''}</button>
      <button class="phide${hid ? ' on' : ''}" data-planhide="${esc(n)}" aria-label="${hid ? 'Show this plan again' : 'Hide this plan'}">${hid ? '✓' : '<span>hide</span>'}</button></div>`;
  };
  const shown = names.filter(n => !st.planHide[n] || pin(n)), hidden = names.filter(n => st.planHide[n] && !pin(n));
  h += `<p class="mut sm" style="margin:-4px 2px 8px">Tick a plan to hide it. Your next fight and next boss always show.</p>`;
  h += `<div class="lst plist">${shown.map(row).join('') || '<div class="card empty">All plans hidden.</div>'}</div>`;
  if (hidden.length) h += `<button class="cmpbtn" data-act="hiddenplans">${mem.showHidden ? '▾' : '▸'} ${hidden.length} hidden plan${hidden.length > 1 ? 's' : ''}</button>${mem.showHidden ? `<div class="lst plist">${hidden.map(row).join('')}</div>` : ''}`;
  return h;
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
    <p class="mut sm" style="margin:6px 2px 0">Battle plans are cleared for the new run.</p>
    <div class="row" style="margin-top:12px"><button class="btn gold grow" data-act="endconfirm">End run and start a new one</button></div></div>`);
}
function endRun() {
  const res = ($('#endRes .on') || {}).dataset ? $('#endRes .on').dataset.v : 'Ended';
  const r = st.run;
  r.ended = {ts: Date.now(), result: res, note: ($('#endNote') || {}).value || '', at: D.trainers[st.ti].n, badges: badgesOf(st.save)};
  r.upd = Date.now();
  st.runs.push(clone(r));
  st.run = newRun();
  // a new run starts with no battle plans
  const now = Date.now(); for (const n of Object.keys(st.plans)) { st.planDel[n] = now; Sync.mark('plan', n); }
  st.plans = {}; st.planMin = {}; st.planHide = {};
  if (($('#endClear') || {}).checked) { st.save = null; st.saveUpd = Date.now(); st.lvOver = {}; st.fainted = {}; st.battle = {}; st.calcOpen = null; st.active = null; touchSave(); }
  st.ti = order()[0]; st.placed = false;
  touchState(); closeSheet(); setTab('battle', true); toast('Run saved to Past runs. Good luck on the new one!');
}
function openEncEdit(m) {
  const e = encOf(m);
  openSheet(esc(MET_NAME[m]), `${encCard({m, again: e && e.s === 'delayed'})}${e ? `<button class="btn" style="margin-top:10px" data-act="encclear" data-m="${esc(m)}">Clear this entry</button>` : ''}`);
}
// Settings (gear, top right): light/dark, saving and sync, backup
function openSettings() {
  const m = getMode();
  openSheet('Settings', `<div class="setg">
    <h3>Appearance</h3>
    <div class="seg">${[['auto', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']].map(([v, n]) => `<button class="${m === v ? 'on' : ''}" data-act="mode" data-v="${v}">${n}</button>`).join('')}</div>
    <h3>Battle tab</h3>
    <div class="card"><div class="row"><span class="grow">Route tips above the trainer name</span><button class="btn sm" data-act="showtips">${st.hideTips ? 'Show' : 'Hide'}</button></div></div>
    <h3>Saving and sync</h3>
    <div class="card"><div id="setSync">${syncLine()}</div>${typeof Gist !== 'undefined' && Gist.on() ? '<button class="btn sm" style="margin-top:8px" data-act="syncnow">Sync now</button>' : ''}</div>
    <div class="card" id="syncCard"></div>
    <h3>Backup</h3>
    <div class="card"><p class="sm mut" style="margin:0 0 10px">A backup holds everything: runs, plans, levels, fight notes and your save.</p>
    <div class="row wrap"><button class="btn" data-act="copyb">Copy backup</button><button class="btn" data-act="pasteb">Paste backup</button>${saveHist().length ? '<button class="btn" data-act="savehist">Earlier saves</button>' : ''}</div><div id="bk"></div></div>
  </div>`);
  drawSyncCard();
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
const RENDER = {battle: () => renderQuick(), lab: () => renderLab(), team: () => renderTeam(), dex: () => renderDex(), run: () => renderRun()};
function setTab(t, fromUser) {
  if (t === 'guides') t = 'run';
  if (!RENDER[t]) t = 'battle';
  applyTheme();
  if (fromUser && st.tab !== t) { st.tab = t; saveLocal(); } else st.tab = t;
  $$('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  const lb = $('#labBtn'); if (lb) lb.classList.toggle('on', t === 'lab');
  RENDER[t]();
}
function rerender() {
  if (!D.trainers[st.ti]) st.ti = order()[0];
  const y = window.scrollY; applyTheme(); setTab(st.tab); window.scrollTo({top: y});
  $('#saveBtn').setAttribute('aria-label', st.save ? 'Update save file' : 'Load save file'); $('#saveBtn').title = st.save ? 'Update .sav' : 'Load .sav';
}

async function loadSav(file) {
  try {
    const s = SAVP.parse(await file.arrayBuffer());
    pushSaveHist(st.save);
    st.save = s;
    const all = s.party.concat(...s.boxes.map(b => b.mons)).filter(m => !m.egg);
    const now = new Map(); for (const m of all) now.set(monKey(m), m.level);
    // the save is the truth: levels typed in for planning don't survive loading a new one
    const nTyped = Object.keys(st.lvOver).filter(k => now.has(k) && now.get(k) !== st.lvOver[k]).length; st.lvOver = {};
    st.partyOver = [];
    const byKey = new Map(all.map(m => [monKey(m), m]));
    for (const k of Object.keys(st.evoOver)) if (!byKey.has(k)) delete st.evoOver[k];
    for (const k of Object.keys(st.moveOver)) { const m = byKey.get(k); if (!m || m.level >= st.moveOver[k].lv) delete st.moveOver[k]; }
    for (const k of Object.keys(st.itemOver)) { const m = byKey.get(k); if (!m || (m.item || '') === st.itemOver[k]) delete st.itemOver[k]; }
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
    $('#saveBtn').title = 'Update .sav';
    const bits = [`${s.party.length} in party, ${s.boxes.reduce((a, b) => a + b.mons.length, 0)} boxed`, `${badgesOf(s)} badges`];
    if (nEnc) bits.push(`${nEnc} encounter${nEnc > 1 ? 's' : ''} logged`); if (nBeat) bits.push(`${nBeat} trainers ticked off`); if (nDead) bits.push(`${nDead} new in the graveyard`);
    if (nTyped) bits.push(`${nTyped} typed level${nTyped > 1 ? 's' : ''} cleared, using your save's`);
    const clash = myMons().map(x => [x, statClash(x)]).filter(z => z[1]);
    if (clash.length) bits.push(`WARNING: calc stats don't match your save for ${clash.map(z => `${label(z[0].m)} (${z[1]})`).join(', ')}. Send this to Claude before trusting the calc`);
    toast('Save loaded: ' + bits.join(' · '), clash.length ? 15000 : 4500);
    rerender();
  } catch (e) { toast(e.message || 'Could not read that file'); }
}

function bind() {
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setTab(b.dataset.tab, true); window.scrollTo({top: 0}); } });
  $('#saveBtn').addEventListener('click', () => $('#savInput').click());
  $('#setBtn').addEventListener('click', openSettings);
  // the Lab lives behind the flask button at the top; tap it again to go back to where you were
  $('#labBtn').addEventListener('click', () => { if (st.tab === 'lab') setTab(mem.preLab || 'battle', true); else { mem.preLab = st.tab; setTab('lab', true); } window.scrollTo({top: 0}); });
  $('#savInput').addEventListener('change', e => { const f = e.target.files[0]; if (f) loadSav(f); e.target.value = ''; });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const id = document.activeElement && document.activeElement.id;
      if (id === 'gkey') { doUnlock(); return; }
      if (id === 'gtok') { doConnect(); return; }
    }
    if (e.key === 'Escape' && $('#peek') && $('#peek').classList.contains('on') && !($('#mpick') && $('#mpick').classList.contains('on'))) closePeek();
    else if (e.key === 'Escape' && $('#mpick') && $('#mpick').classList.contains('learn')) { if (mem.mvSwap) { closeMvSwap(); return; } if (mem.learn) mem.learn.q = []; showLearn(); }
    else if (e.key === 'Escape' && $('#mpick') && $('#mpick').classList.contains('on')) closeMonPick();
    else if (e.key === 'Escape' && $('#sheet').classList.contains('on')) closeSheet();
    else if (st.tab === 'battle' && !$('#sheet').classList.contains('on') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); }
  });
  document.addEventListener('click', e => {
    const tg = e.target;
    // the tap that ends a long press isn't a real tap
    if (mem.lpFired) { mem.lpFired = false; if (Date.now() - (mem.lpUp || 0) < 450) { e.preventDefault(); return; } }
    if (tg.closest('[data-peekx]')) { if (Date.now() - (mem.peekAt || 0) > 350) closePeek(); return; }
    if (learnClick(e)) return;
    // plan finder (solver) controls, in the Lab and its popups
    if (tg.closest('#solvSlot, .spop, [data-act="rateplan"]')) {
      const tx = tg.closest('[data-tix]'), tt = tx ? D.trainers[+tx.dataset.tix] : (tg.closest('.spop') || tg.closest('#v-lab')) && mem.solveT ? mem.solveT : D.trainers[st.ti];
      if (solverClick(tg, tt)) return;
    }
    if (tg.closest('#v-lab, .lpop') && labClick(tg)) return;
    // a battle-plan step: tap for its full detail in a popup
    const sx = tg.closest('[data-sx]');
    if (sx && !tg.closest('button:not([data-sx]), input, select')) {
      // a step in the calc's plan list: the calc jumps to that point of the fight
      if (mem.calc && tg.closest('#cplan')) { if (enterStage(mem.calc.t, +sx.dataset.sx, true)) return; }
      stepPop(+sx.dataset.sx); return;
    }
    const spp = tg.closest('[data-stagepop]'); if (spp) { stepPop(+spp.dataset.stagepop); return; }
    const spg = tg.closest('[data-spgo]'); if (spg) { if (spg.dataset.spgo !== '') stepPop(+spg.dataset.spgo); return; }
    const spc = tg.closest('[data-spcalc]');
    if (spc) {
      const t = mem.calc ? mem.calc.t : D.trainers[st.ti], s = ((st.plans[t.n] || {}).steps || [])[+spc.dataset.spcalc]; closePeek(); if (!s) return;
      if (s.kind && enterStage(t, +spc.dataset.spcalc)) return;
      const y = stepMon(s), inf = simPlan(t, (st.plans[t.n] || {}).steps || [])[+spc.dataset.spcalc];
      // the calc opens at this step: the plan's level for it, and any stat drops it has by then
      const lvAt = y && inf ? {k: y.k, j: s.foe, lv: inf.lv && inf.lv !== fightLv(y, t) ? inf.lv : null, drops: inf.drops || null, hx: inf.hx0, hf: inf.hf0, gone: inf.gone0} : null;
      if (mem.calc) { if (y) { mem.calc.k = y.k; st.active = y.k; } if (s.foe != null) { mem.calc.j = s.foe; st.calcOpen = {n: t.n, j: s.foe}; } mem.calc.lvAt = lvAt; touchState(); drawCalc(); $('#sheetPn').scrollTop = 0; }
      else { openCalc(s.foe, y ? y.k : undefined); if (mem.calc && lvAt) { mem.calc.lvAt = lvAt; drawCalc(); } }
      return;
    }
    const sgo = tg.closest('[data-sgo]'); if (sgo) { closePeek(); openCalc(+sgo.dataset.sgo, sgo.dataset.mk); return; }
    if (monPickClick(e)) return;
    if (tg.closest('[data-close]')) { closeSheet(); return; }
    const mvw = tg.closest('[data-mview]');
    if (mvw) {
      st.monView = mvw.dataset.mview;
      if (st.monView === 'party' && !viewMons().some(x => x.k === st.active)) { const f0 = viewMons()[0]; if (f0) st.active = f0.k; }
      touchState(); renderBattle(); return;
    }
    // the plan button on Battle: the calc at the plan's first step (or the editor, if it only has notes)
    if (tg.closest('[data-goplans]')) { openPlan(); return; }
    const psw = tg.closest('[data-plansw]'); if (psw) { const c = mem.calc, t = c ? c.t : D.trainers[st.ti]; switchPlan(t, +psw.dataset.plansw); if (c) { c.at = null; drawCalc(); } renderBattle(); return; }
    if (tg.closest('[data-planadd]')) { const c = mem.calc, t = c ? c.t : D.trainers[st.ti]; addPlan(t); if (c) { c.at = null; drawCalc(); } renderBattle(); return; }
    const phd = tg.closest('[data-planhide]');
    if (phd) { const n = phd.dataset.planhide; if (st.planHide[n]) delete st.planHide[n]; else st.planHide[n] = true; touchState(); rerender(); return; }
    if (tg.closest('[data-act="hiddenplans"]')) { mem.showHidden = !mem.showHidden; rerender(); return; }
    const evb = tg.closest('[data-evolve]'); if (evb) { evolveMon(evb.dataset.evolve, evb.dataset.to); return; }
    const rs = tg.closest('[data-restore]');
    if (rs) {
      // tap twice: the first tap arms it
      if (!rs.classList.contains('arm')) { rs.classList.add('arm'); rs.textContent = 'Tap again'; setTimeout(() => { if (rs.isConnected) { rs.classList.remove('arm'); rs.textContent = 'Restore'; } }, 3000); return; }
      const h = saveHist(), e = h[+rs.dataset.restore]; if (!e) return;
      const cur = st.save; h.splice(+rs.dataset.restore, 1);
      try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (er) {}
      pushSaveHist(cur); st.save = fixMoveNames(e.s); st.partyOver = []; touchSave(); touchState(); closeSheet(); rerender();
      toast(`Restored save #${e.s.save_index}. Your previous one is in Earlier saves.`, 2600); return;
    }
    const evu = tg.closest('[data-unevolve]');
    if (evu) {
      // undo one stage at a time: Kingdra goes back to Seadra, Seadra back to the Horsea in your save
      const x = myMons().find(y => y.id === evu.dataset.unevolve);
      if (x) {
        mem.evoTok = null; mem.ivhl = null;
        const pre = preEvo(x.m.species), raw = x.m.evoFrom;
        if (pre && raw && normSp(pre) !== normSp(raw)) st.evoOver[x.k] = D.dex[pre] ? pre : Object.keys(D.dex).find(n => normSp(n) === normSp(pre)) || raw; else delete st.evoOver[x.k];
        touchState(); openMon(x.id); toast(st.evoOver[x.k] ? `Back to ${st.evoOver[x.k]}` : 'Back to the form in your save');
      }
      return;
    }
    const itb = tg.closest('[data-myitem]'); if (itb) { openItemPick(itb.dataset.myitem); return; }

    if (mem.calc && tg.closest('#cb') && calcEvents(e)) return;
    if (mem.dbl && tg.closest('#db') && dblEvents(e)) return;
    const lq = tg.closest('[data-lvq] button');
    if (lq) {
      const k = lq.parentElement.dataset.lvq, x = myMons().find(y => y.k === k); if (!x) return;
      setLevel(x, lvOf(x) + +lq.dataset.d, renderBattle); return;
    }
    const lvb = tg.closest('[data-lv] button');
    if (lvb) {
      const id = lvb.parentElement.dataset.lv, x = myMons().find(y => y.id === id); if (!x) return;
      setLevel(x, lvOf(x) + +lvb.dataset.d, () => openMon(id)); return;
    }
    const unm = tg.closest('[data-unmoves]');
    if (unm) { const x = myMons().find(y => y.id === unm.dataset.unmoves); if (x && x.m.movesFrom) setMoves(x, x.m.movesFrom.slice(), 0); return; }
    const lvr = tg.closest('[data-lvreset]');
    if (lvr) { const x = myMons().find(y => y.id === lvr.dataset.lvreset); if (x) { delete st.lvOver[x.k]; touchState(); openMon(x.id); } return; }
    const ep = tg.closest('[data-encpick]');
    if (ep) { encAction('enc-pick', ep.dataset.m, ep.dataset.encpick); return; }
    const ee = tg.closest('[data-encedit]'); if (ee) { openEncEdit(ee.dataset.encedit); return; }
    const ru = tg.closest('[data-run]'); if (ru) { openRunDetail(ru.dataset.run); return; }
    const a = tg.closest('[data-act]');
    if (a) { onAct(a.dataset.act, a); return; }
    const me = tg.closest('[data-me]'); if (me) { st.active = me.dataset.me; touchState(); renderBattle(); return; }
    const pm = tg.closest('[data-pickme]'); if (pm) { st.active = pm.dataset.pickme; touchState(); closeSheet(); renderBattle(); return; }
    const um = tg.closest('[data-useme]');
    if (um) {
      st.active = um.dataset.useme; touchState();
      if (mem.monPeek && mem.calc) { mem.calc.k = um.dataset.useme; closePeek(); return; }
      if (mem.monPeek) { closePeek(); renderBattle(); return; }
      mem.afterClose = null; closeSheet(); setTab('battle', true); return;
    }
    const ti = tg.closest('[data-ti]'); if (ti) { gotoTrainer(+ti.dataset.ti); return; }
    const mon = tg.closest('[data-mon]'); if (mon) { openMon(mon.dataset.mon); return; }
    const mv = tg.closest('[data-move]'); if (mv) { openMove(mv.dataset.move); return; }
    const dx = tg.closest('[data-dex]'); if (dx) { const n = dx.dataset.dex; if (D.dex[n]) { closePeek(); openDex(n); } return; }
    const sg = tg.closest('.seg button');
    if (sg && sg.parentElement.hasAttribute('data-starter')) { st.starter = sg.dataset.v; touchState(); renderTeam(); return; }
    if (sg && sg.parentElement.hasAttribute('data-dead')) { st.deadBox = +sg.dataset.v; touchState(); renderTeam(); return; }
    if (sg && sg.parentElement.id === 'df') { st.dexF = sg.dataset.v; saveLocal(); renderDex(); return; }
    if (sg && sg.parentElement.id === 'endRes') { $$('button', sg.parentElement).forEach(x => x.classList.toggle('on', x === sg)); return; }
    const foe = tg.closest('.foe');
    if (foe && !tg.closest('button')) {
      const tt = foe.dataset.kot != null ? D.trainers[+foe.dataset.kot] : D.trainers[st.ti];
      // in the battle plan: open the calc at the first step against this mon
      const fj = +foe.dataset.j, ps = st.tab === 'battle' ? (st.plans[tt.n] || {}).steps || [] : [];
      if (ps.some((s, i) => s.kind && s.foe === fj && enterStage(tt, i))) return;
      if (tt.d && st.tab === 'battle') openDoubles(tt, {tt, j: +foe.dataset.j}); else openCalc(+foe.dataset.j);
      return;
    }
  });
  // hold a mon: Party view swaps it; anywhere else (Box view strip, calc picker, calc switch chips) shows its profile on top
  let lpT = null;
  const LP_SEL = '[data-swmv], #mstrip .mm[data-me], #mpick:not(.learn) .mpi[data-mpi], [data-addsw], .whob[data-pick="me"], [data-mvi], #cb .rl .tc, .spop .smr .tc, .foe .mvs .tc, #partyg .bm';
  const lpAction = el => {
    if (el.matches('[data-swmv]')) return mem.monOpen ? () => openMvSwap(mem.monOpen, +el.dataset.swmv) : null;
    // hold a move: what it does, with EK's changes
    if (el.matches('[data-mvi]')) return () => showMoveInfo(el.dataset.mvi);
    if (el.matches('#partyg .bm')) { const x = myMons().find(y => y.id === el.dataset.mon); return x && !x.dead ? () => openSwap(x.k) : null; }
    if (el.matches('.tc')) { const n = ((el.querySelector('span') || el).textContent || '').replace(/^HP /, 'Hidden Power '); return n ? () => showMoveInfo(n) : null; }
    if (el.matches('#mstrip .mm')) return st.monView === 'party' ? () => openSwap(el.dataset.me) : () => peekMon(el.dataset.me);
    if (el.matches('.mpi')) { const k = el.dataset.mpi; return myMons().some(y => y.k === k) ? () => { closeMonPick(); peekMon(k); } : null; }
    if (el.matches('[data-addsw]')) return () => peekMon(el.dataset.addsw);
    if (el.matches('.whob')) return () => peekMon(calcMe().k);
    return null;
  };
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest(LP_SEL); if (!el) return;
    const act = lpAction(el); if (!act) return;
    const sx = e.clientX, sy = e.clientY; let fired = false; clearTimeout(lpT);
    el.classList.add('lp');
    const off = () => { el.classList.remove('lp'); ['pointerup', 'pointercancel', 'pointermove'].forEach(t => document.removeEventListener(t, end)); };
    const end = ev => {
      if (ev.type === 'pointermove' && (fired || Math.hypot(ev.clientX - sx, ev.clientY - sy) < 10)) return;
      clearTimeout(lpT); if (fired) { if (ev.type === 'pointerup') mem.lpUp = Date.now(); else mem.lpFired = false; } off();
    };
    ['pointerup', 'pointercancel', 'pointermove'].forEach(t => document.addEventListener(t, end));
    lpT = setTimeout(() => { fired = true; mem.lpFired = true; mem.lpUp = Date.now() + 5000; el.classList.remove('lp'); if (navigator.vibrate) navigator.vibrate(12); act(); }, 480);
  });
  // no pinch or double-tap zoom (iPad Safari ignores user-scalable=no, so stop its gesture events too)
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), {passive: false}));
  document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, {passive: false});
  document.addEventListener('contextmenu', e => { if (e.target.closest(LP_SEL) || e.target.closest('[data-dragi]')) e.preventDefault(); });
  // hold a plan step to pick it up, slide it up or down, let go to drop it (calc and plan editor)
  let dg = null;
  const dragItems = box => [...box.children].filter(e => e.matches('[data-dragi]'));
  const scrollerOf = el => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 2) return e; } return null; };
  document.addEventListener('pointerdown', e => {
    if (e.button > 0 || dg) return;
    const it = e.target.closest('[data-dragi]'); if (!it || e.target.closest('input, textarea, select, a, .pdx, .ctl, [data-pk], .btn')) return;
    const box = it.parentElement; if (!box || !box.matches('[data-drag]')) return;
    const sx = e.clientX, sy = e.clientY;
    const stop = () => { clearTimeout(tm0); document.removeEventListener('pointermove', pm); document.removeEventListener('pointerup', stop); document.removeEventListener('pointercancel', stop); };
    const pm = ev => { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) stop(); };
    const tm0 = setTimeout(() => { stop(); dragStart(it, box, sy); }, 420);
    document.addEventListener('pointermove', pm); document.addEventListener('pointerup', stop); document.addEventListener('pointercancel', stop);
  });
  const dragTouch = ev => { if (!dg) return; ev.preventDefault(); const t0 = ev.touches[0]; if (t0) dragAt(t0.clientY); };
  const dragMove = ev => { if (dg) dragAt(ev.clientY); };
  function dragStart(it, box, y) {
    if (navigator.vibrate) navigator.vibrate(15);
    mem.lpFired = true; mem.lpUp = Date.now() + 60000;   // the tap that ends the drag doesn't open the step
    dg = {it, box, off: y - it.getBoundingClientRect().top, y, sc: scrollerOf(box)};
    it.classList.add('dragging'); box.classList.add('dragbox');
    document.addEventListener('touchmove', dragTouch, {passive: false});
    document.addEventListener('pointermove', dragMove); document.addEventListener('pointerup', dragDrop); document.addEventListener('pointercancel', dragDrop);
    const loop = () => {
      if (!dg) return;
      // near the top or bottom edge: scroll so you can drag past what's on screen
      const top = dg.sc ? dg.sc.getBoundingClientRect().top : 0, bot = dg.sc ? dg.sc.getBoundingClientRect().bottom : innerHeight;
      const v = dg.y < top + 70 ? -Math.ceil((top + 70 - dg.y) / 6) : dg.y > bot - 90 ? Math.ceil((dg.y - bot + 90) / 6) : 0;
      if (v) { if (dg.sc) dg.sc.scrollTop += v; else window.scrollBy(0, v); dragAt(dg.y); }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  function dragAt(y) {
    dg.y = y;
    const it = dg.it, want = y - dg.off;
    it.style.transform = '';
    let sib;
    while ((sib = it.previousElementSibling) && sib.matches('[data-dragi]') && want < sib.getBoundingClientRect().top + sib.offsetHeight / 2) dg.box.insertBefore(it, sib);
    while ((sib = it.nextElementSibling) && sib.matches('[data-dragi]') && want + it.offsetHeight > sib.getBoundingClientRect().top + sib.offsetHeight / 2) dg.box.insertBefore(sib, it);
    it.style.transform = `translateY(${want - it.getBoundingClientRect().top}px)`;
  }
  function dragDrop() {
    if (!dg) return;
    const {it, box} = dg; dg = null;
    document.removeEventListener('touchmove', dragTouch, {passive: false});
    document.removeEventListener('pointermove', dragMove); document.removeEventListener('pointerup', dragDrop); document.removeEventListener('pointercancel', dragDrop);
    it.style.transform = ''; it.classList.remove('dragging'); box.classList.remove('dragbox'); mem.lpUp = Date.now();
    const order = dragItems(box).map(e => +e.dataset.dragi);
    if (order.every((v, i) => !i || order[i - 1] < v)) return;
    if (box.dragCb) { box.dragCb(order); return; }
    const t = D.trainers[TIDX[box.dataset.drag]], p = t && st.plans[t.n]; if (!p) return;
    p.steps = reorderSteps(p.steps, order); savePlanObj(t, p);
    if (box.closest('#cplan')) drawCalc(true); else renderBattle();
    toast('Step moved', 1000);
  }
  document.addEventListener('input', e => {
    const tg = e.target;
    if (tg.id === 'dq') { st.dexQ = tg.value; saveLocal(); drawDex(); return; }
    if (tg.id === 'gq') { mem.guideQ = tg.value; drawLibrary(); return; }
    if (tg.id === 'encIn') { mem.encVal = tg.value; return; }
    if (mem.dbl && tg.dataset && tg.dataset.dhp) { dblHP(tg); return; }
    const c = mem.calc; if (!c) return;
    if (tg.id === 'cMeHP' || tg.id === 'cFoeHP') {
      const v = parseInt(tg.value, 10); if (isNaN(v)) return;
      const hp = Math.max(1, Math.min(+tg.max, v));
      // keep the mini HP bar under the box in step with what you type
      const host = tg.closest('.hpr'), bar = host && host.parentElement && host.parentElement.querySelector('.hpm i');
      if (bar) { const p = Math.max(0, Math.min(100, 100 * hp / +tg.max)); bar.style.width = p + '%'; bar.className = 'hb-' + (p > 50 ? 'g' : p > 20 ? 'y' : 'r'); }
      if (c.at) { const E = calcEdit(c.t, c, tg.id === 'cMeHP' ? 'me' : 'foe'); E.o.hp = hp; E.save(); drawCalc(true); return; }
      c.noPlanHP = true;   // you typed an HP: use yours, not the plan's
      // with a plan: a what-if for this calc only, so the plan keeps its own starting HP ("Use the plan" brings it back)
      if (((st.plans[c.t.n] || {}).steps || []).some(q => q.kind)) { c.hpOv = c.hpOv || {me: {}, foe: {}}; if (tg.id === 'cMeHP') c.hpOv.me[calcMe().k] = hp; else c.hpOv.foe[c.j] = hp; drawCalc(true); return; }
      if (tg.id === 'cMeHP') sideState(c.t, 'me', calcMe().k).hp = hp; else sideState(c.t, 'foe', c.j).hp = hp;
      touchState(); drawCalc(true);
    }
  });
  document.addEventListener('change', e => {
    const tg = e.target, c = mem.calc;
    if (tg.dataset && tg.dataset.dhp) { const v = parseInt(tg.value, 10); tg.value = isNaN(v) ? tg.max : Math.max(1, Math.min(+tg.max, v)); return; }
    if (!c) return;
    if (tg.id === 'cMe') { c.k = tg.value; st.active = tg.value; touchState(); drawCalc(); }
    else if (tg.id === 'cFoe') { c.j = +tg.value; st.calcOpen = {n: c.t.n, j: c.j}; touchState(); drawCalc(); }
    else if (tg.id === 'cMeHP' || tg.id === 'cFoeHP') { const v = parseInt(tg.value, 10); tg.value = isNaN(v) ? tg.max : Math.max(1, Math.min(+tg.max, v)); }
    else if (tg.id === 'cLv') {
      const x = calcMe(); c.lvAt = null; setLevel(x, +tg.value || 1, () => drawCalc());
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
  else if (act === 'load') $('#savInput').click();
  else if (act === 'mode') { try { localStorage.setItem(MODE_KEY, a.dataset.v); } catch (e) {} applyMode(a.dataset.v); applyTheme(); openSettings(); }
  else if (act === 'syncnow') { Gist.syncNow(true); }
  else if (act === 'savehist') openSaveHist();
  else if (act === 'hidetips') { st.hideTips = true; touchState(); rerender(); toast('Route tips hidden. Turn them back on in Settings.', 2200); }
  else if (act === 'showtips') { st.hideTips = !st.hideTips; touchState(); rerender(); openSettings(); }
  else if (act === 'beat') beatToggle();
  else if (act === 'lastbeat') jumpLastBeaten();
  else if (act === 'resetparty') { st.partyOver = []; touchState(); rerender(); toast('Party back to your save'); }
  else if (act === 'showtr') { mem.showTrainer = true; renderBattle(); }
  else if (act === 'delayed') openDelayed();
  else if (act === 'earlier') openEarlier();
  else if (act === 'tocap') partyToCap();
  else if (act.startsWith('enc-')) encAction(act, a.dataset.m);
  else if (act === 'encclear') { delete st.run.enc[a.dataset.m]; touchRun(); closeSheet(); rerender(); }
  else if (act === 'jump') { placeAtProgress(); touchState(); setTab('battle', true); toast('Jumped to your next fight'); }
  else if (act === 'resetko') { delete st.fainted[t.n]; delete st.battle[t.n]; if (t.tp != null) { const p = D.trainers[t.tp]; delete st.fainted[p.n]; delete st.battle[p.n]; } touchState(); renderBattle(); toast('Fight reset'); }
  else if (act === 'dbl') openDoubles(t);
  else if (act === 'ko') {
    const kt = a.closest('[data-kot]'), tk = kt ? D.trainers[+kt.dataset.kot] : t;
    const j = +a.closest('[data-j]').dataset.j; const arr = (st.fainted[tk.n] || []).filter(x => x !== j);
    if (arr.length === (st.fainted[tk.n] || []).length) arr.push(j);
    if (arr.length) st.fainted[tk.n] = arr; else delete st.fainted[tk.n];
    touchState(); renderBattle();
    if (arr.includes(j) && !t.d) { const nx = $(`#v-${st.tab} .foe.upnext`); if (nx) nx.scrollIntoView({behavior: 'smooth', block: 'center'}); }
  }
  else if (act === 'endrun') openEndRun();
  else if (act === 'lvbox') openLevelBox();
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
    D = JSON.parse(text); fixMoveNames(D.lastSave);
  } catch (e) { $('#boot').innerHTML = `<div class="empty">Couldn't load the EK data. If you're offline, open the app once with signal so it can save itself for offline use.</div>`; return; }
  L = window.EKLogic; SAVP = window.EKSav.make(D.sav);
  indexData();
  migrate();
  if (st.save) $('#saveBtn').title = 'Update .sav';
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
  try { if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) swSetup(); } catch (e) {}
}
boot();

// Updates: the app opens from the offline cache, so check for a new version on every open and
// every time it comes back to the front, and reload once the new version has taken over.
function swSetup() {
  const sw = navigator.serviceWorker, had = !!sw.controller;
  let pend = false;
  const go = () => { if (document.querySelector('#sheet.on')) { pend = true; return; } location.reload(); };
  sw.addEventListener('controllerchange', () => { if (had && !go.done) { go.done = true; go(); } });
  sw.register('sw.js').then(reg => {
    const chk = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (pend) location.reload(); else chk();
    });
  }).catch(() => {});
}

// Test hook, local test servers only: __ek.st, __ek.D, __ek.idx('Leader Brawly'), __ek.rerender(), __ek.sim(t, steps) = simPlan
if (location.hostname === 'localhost') window.__ek = {ring: ringOf, forgot: forgottenMoves, meIn: meInput, get st() { return st; }, get D() { return D; }, idx: n => TIDX[n], rerender, setTab, sim: (t, steps) => simPlan(t, steps), alive, stepMon, planNextFoe, bat, myMons};
}
