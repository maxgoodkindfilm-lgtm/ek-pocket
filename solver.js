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
// EK battle solver. Plans a whole trainer fight turn by turn on the real EK damage calc and a model of the Gen 3 trainer AI.
// HP is tracked as a probability spread (every damage roll, crits, misses), so each step carries its exact risk.
// Cost is in "mons": 1 = losing one mon. Risks (crits, high rolls, misses) are weighted by the risk style.
(function (root) {
  const L = root.EKLogic;
  const PHYS = ['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel'];
  const ST_NAME = {slp: 'asleep', par: 'paralysed', brn: 'burned', psn: 'poisoned', tox: 'badly poisoned', frz: 'frozen'};
  const STAGE = n => n >= 0 ? (2 + n) / 2 : 2 / (2 - n);
  const ACC_STAGE = [33, 36, 43, 50, 60, 75, 100, 133, 166, 200, 250, 266, 300]; // Gen 3, index = stage + 6
  const clampSt = n => Math.max(-6, Math.min(6, n));

  // ---------------- move effects (Gen 3 + EK changes) ----------------
  const E = {};
  const def = (names, spec) => names.split('|').forEach(n => { E[n] = Object.assign({}, E[n] || {}, spec); });
  def('Swords Dance', {sb: {atk: 2}}); def('Dragon Dance', {sb: {atk: 1, spe: 1}}); def('Bulk Up', {sb: {atk: 1, def: 1}});
  def('Calm Mind', {sb: {spa: 1, spd: 1}}); def('Agility', {sb: {spe: 2}}); def('Amnesia', {sb: {spd: 2}});
  def('Iron Defense|Barrier|Acid Armor', {sb: {def: 2}}); def('Growth', {sb: {spa: 1}}); def('Howl|Meditate|Sharpen', {sb: {atk: 1}});
  def('Harden|Withdraw|Defense Curl', {sb: {def: 1}}); def('Cosmic Power|Stockpile', {sb: {def: 1, spd: 1}}); def('Tail Glow', {sb: {spa: 2}});
  def('Double Team|Minimize', {sb: {eva: 1}}); def('Curse', {sb: {atk: 1, def: 1, spe: -1}}); def('Belly Drum', {sb: {atk: 12}, hpCost: 0.5});
  def('Growl', {tb: {atk: -1}}); def('Charm|Feather Dance', {tb: {atk: -2}}); def('Leer|Tail Whip', {tb: {def: -1}}); def('Screech', {tb: {def: -2}});
  def('Scary Face|Cotton Spore', {tb: {spe: -2}}); def('String Shot', {tb: {spe: -1}}); def('Fake Tears', {tb: {spd: -2}}); def('Tickle', {tb: {atk: -1, def: -1}});
  def('Sand Attack|Smokescreen|Flash|Kinesis', {tb: {acc: -1}}); def('Sweet Scent', {tb: {eva: -1}}); def('Memento', {tb: {atk: -2, spa: -2}, boom: 1});
  def('Hypnosis|Sleep Powder|Spore|Sing|Grass Whistle|Lovely Kiss|Yawn', {st: 'slp'});
  def('Thunder Wave|Stun Spore|Glare', {st: 'par'}); def('Will-O-Wisp', {st: 'brn'}); def('Toxic', {st: 'tox'}); def('Poison Powder|Poison Gas', {st: 'psn'});
  def('Reflect', {scr: 'R'}); def('Light Screen', {scr: 'L'});
  def('Recover|Soft-Boiled|Milk Drink|Slack Off|Synthesis|Moonlight|Morning Sun|Swallow', {hl: 0.5});
  def('Splash|Taunt', {noop: 1});
  def('Explosion|Self-Destruct', {boom: 1});
  def('Double-Edge|Volt Tackle|Head Smash|Wild Charge|Superpower|Overheat|Sky Attack|Draco Meteor|Egg Bomb', {rc: 1 / 3});
  def('Take Down|Submission|Psycho Boost|Water Spout', {rc: 1 / 4});
  def('Absorb|Mega Drain|Giga Drain|Leech Life|Dream Eater', {dr: 0.5}); def('Dream Eater', {needSleep: 1});
  def('Rock Tomb|Icy Wind|Mud Shot', {tb: {spe: -1}, dmgTb: 1}); def('Mud-Slap', {tb: {acc: -1}, dmgTb: 1});
  def('Bite|Headbutt|Rock Slide|Stomp|Needle Arm|Rolling Kick|Air Slash|Waterfall|Snore', {fl: 0.3});
  def('Twister', {fl: 0.2}); def('Hyper Fang|Bone Club|Extrasensory', {fl: 0.1}); def('Fake Out', {fl: 1, first: 1});
  def('Body Slam|Lick|Dragon Breath|Force Palm|Bounce|Thunder', {sec: ['par', 0.3]}); def('Thunderbolt|Thunder Punch|Thunder Shock|Spark', {sec: ['par', 0.1]});
  def('Zap Cannon', {sec: ['par', 1]}); def('Flamethrower|Fire Punch|Ember|Fire Blast|Heat Wave|Flame Wheel|Blaze Kick', {sec: ['brn', 0.1]}); def('Sacred Fire', {sec: ['brn', 0.5]});
  def('Ice Beam|Ice Punch|Powder Snow|Blizzard', {sec: ['frz', 0.1]}); def('Poison Sting|Sludge|Sludge Bomb|Gunk Shot', {sec: ['psn', 0.3]}); def('Smog', {sec: ['psn', 0.4]});
  def('Poison Fang|Poison Tail', {sec: ['tox', 0.3]}); def('Twineedle', {sec: ['psn', 0.2]});
  def('Confusion|Psybeam|Signal Beam', {sec: ['cnf', 0.1]}); def('Dizzy Punch|Water Pulse', {sec: ['cnf', 0.2]}); def('Dynamic Punch', {sec: ['cnf', 1]});
  def('Counter', {counter: 'phys'}); def('Mirror Coat', {counter: 'spec'}); def('Pursuit', {pursuit: 1}); def('False Swipe', {noKill: 1});
  def('Hyper Beam|Blast Burn|Hydro Cannon|Frenzy Plant', {recharge: 1}); def('Solar Beam', {charge: 1}); def('Focus Punch', {focus: 1});
  def('Dig|Fly|Dive|Razor Wind|Skull Bash|Bide|Future Sight|Doom Desire', {charge: 1});
  def('Destiny Bond', {dbond: 1});
  // moves the solver doesn't play out: if the AI clicks one, the plan has to be re-thought from there
  const FUZZY = 'Haze|Roar|Whirlwind|Encore|Disable|Torment|Spite|Mimic|Metronome|Mirror Move|Assist|Sleep Talk|Transform|Conversion|Conversion 2|Role Play|Skill Swap|Imprison|Grudge|Perish Song|Spikes|Safeguard|Mist|Substitute|Attract|Swagger|Flatter|Confuse Ray|Supersonic|Sweet Kiss|Teeter Dance|Leech Seed|Mean Look|Spider Web|Block|Lock-On|Mind Reader|Foresight|Odor Sleuth|Charge|Focus Energy|Helping Hand|Follow Me|Magic Coat|Snatch|Recycle|Refresh|Heal Bell|Aromatherapy|Wish|Ingrain|Nightmare|Pain Split|Psych Up|Camouflage|Mud Sport|Water Sport|Uproar|Sketch|Rain Dance|Sunny Day|Sandstorm|Hail|Protect|Detect|Endure|Rest|Baton Pass|Rapid Spin|Nature Power|Secret Power|Weather Ball';
  FUZZY.split('|').forEach(n => { if (!E[n]) E[n] = {fuzzy: 1}; });
  const HIGH_CRIT = new Set(['Slash', 'Razor Leaf', 'Crabhammer', 'Karate Chop', 'Cross Chop', 'Aeroblast', 'Air Cutter', 'Blaze Kick', 'Leaf Blade', 'Sky Attack', 'Razor Wind', 'X-Scissor', 'Dragon Claw', 'Drill Peck', 'Drill Run']);
  const AI_DISC = new Set(['Explosion', 'Self-Destruct', 'Dream Eater', 'Razor Wind', 'Hyper Beam', 'Blast Burn', 'Hydro Cannon', 'Frenzy Plant', 'Skull Bash', 'Solar Beam', 'Focus Punch']);
  const AI_DYN = new Set(['Magnitude', 'Present', 'Flail', 'Reversal', 'Low Kick', 'Seismic Toss', 'Night Shade', 'Sonic Boom', 'Dragon Rage', 'Super Fang', 'Psywave', 'Endeavor', 'Counter', 'Mirror Coat', 'Bide', 'Hidden Power']);
  const RISKY = new Set(['Explosion', 'Self-Destruct', 'Guillotine', 'Sheer Cold', 'Fissure', 'Horn Drill', 'Counter', 'Mirror Coat', 'Destiny Bond', 'Swagger', 'Present', 'Belly Drum', 'Focus Punch', 'Revenge', 'Teeter Dance', 'Hypnosis', 'Sleep Powder', 'Spore', 'Sing', 'Grass Whistle', 'Lovely Kiss', 'Psywave', 'Metronome', 'Confuse Ray', 'Supersonic']);
  const STATUS_IMM = {slp: ['Insomnia', 'Vital Spirit'], par: ['Limber'], brn: ['Water Veil'], psn: ['Immunity'], tox: ['Immunity']};
  const NO_DROP = ['Clear Body', 'White Smoke'];
  const PINCH = {Blaze: 'Fire', Overgrow: 'Grass', Torrent: 'Water', Swarm: 'Bug'};
  const CURE = {'Lum Berry': 'all', 'Chesto Berry': 'slp', 'Cheri Berry': 'par', 'Rawst Berry': 'brn', 'Pecha Berry': 'psn', 'Aspear Berry': 'frz'};
  const ABSORB = {'Volt Absorb': 'Electric', 'Water Absorb': 'Water'};
  const effOf = n => E[n] || {};

  // ---------------- small helpers ----------------
  function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const mass = d => { let s = 0; for (const x of d) s += x[1]; return s; };
  const mean = d => { let s = 0, m = 0; for (const x of d) { s += x[0] * x[1]; m += x[1]; } return m ? s / m : 0; };
  const lo = d => d.length ? d[0][0] : 0, hi = d => d.length ? d[d.length - 1][0] : 0;
  function norm(d) { const m = mass(d); return m > 0 ? d.map(x => [x[0], x[1] / m]) : d; }
  function addTo(map, h, p) { if (p > 1e-12) map.set(h, (map.get(h) || 0) + p); }
  class Acc { constructor() { this.a = new Float64Array(64); this.top = -1; }
    add(h, p) { if (p <= 1e-12) return; if (h >= this.a.length) { const b = new Float64Array(Math.max(h + 1, this.a.length * 2)); b.set(this.a); this.a = b; } this.a[h] += p; if (h > this.top) this.top = h; }
    list() { const out = []; for (let h = 0; h <= this.top; h++) if (this.a[h] > 1e-12) out.push([h, this.a[h]]); return out; } }
  function fromMap(map) { return [...map.entries()].sort((a, b) => a[0] - b[0]); }
  // merge to at most n points; each group keeps its mass at the rounded mean (down for mine, up for theirs: errs on the safe side)
  function compress(d, n, up) {
    if (d.length <= n) return d;
    const tot = mass(d), out = []; let acc = 0, grp = [];
    for (const x of d) {
      grp.push(x); acc += x[1];
      if (acc >= tot * (out.length + 1) / n - 1e-12 || x === d[d.length - 1]) {
        const m = mass(grp), mu = grp.reduce((s, y) => s + y[0] * y[1], 0) / m;
        out.push([up ? Math.ceil(mu - 1e-9) : Math.floor(mu + 1e-9), m]); grp = [];
      }
    }
    const mp = new Map(); for (const x of out) addTo(mp, x[0], x[1]); return fromMap(mp);
  }
  // damage spread: [[dmg, p]] summing to 1
  function spreadOf(rolls, weights) {
    const mp = new Map();
    if (weights) rolls.forEach((r, i) => addTo(mp, r, weights[i])); else rolls.forEach(r => addTo(mp, r, 1 / rolls.length));
    return fromMap(mp);
  }

  // ---------------- model ----------------
  const RISK_CAP = {none: 0.0005, '1': 0.01, '5': 0.05, '15': 0.15, any: 1};
  function build(req) {
    const t = req.trainer, f = {weather: t.w || undefined, badges: t.b || 0, doubles: false};
    const M = {req, t, field: f, team: req.team, foes: t.m, ai: t.ai == null ? 7 : t.ai, meta: req.moveMeta || {},
      opts: Object.assign({mode: 'safe', shift: false}, req.opts || {}), cache: new Map(), aiCache: new Map(), estCache: new Map(), nextCache: new Map(), calls: 0};
    // what a loss costs, from your settings. Default: no losses at all, planned or by crit/roll.
    //  risk: none | 1 | 5 | 15 | any  (how much chance of losing a mon you'll accept)
    //  sac:  none | some (only the mons in sacKeys) | any
    const o = M.opts, rk = RISK_CAP[o.risk] != null ? o.risk : 'none';
    const some = o.sac === 'some' ? new Set(o.sacKeys || []) : null;
    M.riskCap = RISK_CAP[rk];
    M.Wlow = rk === 'none' ? 10 : rk === 'any' ? 2 : 3;
    M.okSac = M.team.map(m => o.sac === 'any' || !!(some && some.has(m.k)));
    M.fodder = M.team.map(m => !!(some && some.has(m.k)));          // a mon you've said can go: its risks are cheap too
    M.Wsac = M.team.map((m, i) => o.sac === 'any' ? 1 : M.fodder[i] ? 0.3 : 30);
    M.Wrisk = M.team.map((m, i) => M.fodder[i] ? 0.3 : M.Wlow + (M.riskCap < 0.02 ? 20 : 0));   // for estimates
    M.hs = Math.max(1, M.Wlow / 3);                                  // scale for the estimates' fixed costs
    M.pool = req.itemPool || null;
    M.foeTypes = M.foes.map(m => L.typesOf(m.s));
    M.myTypes = M.team.map(m => L.typesOf(m.species));
    M.fmx = M.foes.map(m => L.mkMon(foeIn(m, {})).maxHP());
    return M;
  }
  function foeIn(m, o) {
    const x = {species: m.s, level: m.l, nature: m.n, ability: m.a, item: m.i, moves: m.m, boosts: o.boosts || {}, status: o.status || ''};
    if (m.iv) x.ivs = Array.isArray(m.iv) ? {hp: m.iv[0], atk: m.iv[1], def: m.iv[2], spa: m.iv[3], spd: m.iv[4], spe: m.iv[5]} : m.iv;
    if (o.curHP != null) x.curHP = o.curHP;
    return x;
  }
  function meIn(M, i, lv, o) {
    const m = M.team[i];
    return {species: m.species, level: lv, nature: m.nature, ivs: m.ivs, ability: m.ability, item: o.item != null ? o.item : m.item, moves: o.moves || m.moves, boosts: o.boosts || {}, status: o.status || '', curHP: o.curHP};
  }
  const maxHPAt = (M, i, lv) => { const k = 'mx' + i + ':' + lv; let v = M.cache.get(k); if (v == null) { v = L.mkMon(meIn(M, i, lv, {})).maxHP(); M.cache.set(k, v); } return v; };
  const bkey = b => b ? ['atk', 'def', 'spa', 'spd', 'spe'].map(k => b[k] || 0).join('') : '00000';
  const calcSt = s => s === 'brn' || s === 'par' || s === 'psn' || s === 'tox' || s === 'slp' ? (s === 'tox' ? 'tox' : s) : '';
  // every move both ways for my mon i (level lv) vs their mon j in a given context
  function matchup(M, i, lv, j, cx) {
    const key = [i, lv, j, cx.sig || '', bkey(cx.mb), bkey(cx.fb), cx.ms || '', cx.fs || '', cx.mR ? 1 : 0, cx.mL ? 1 : 0, cx.fR ? 1 : 0, cx.fL ? 1 : 0, cx.mp ? 1 : 0, cx.fp ? 1 : 0, cx.dbl ? 'D' : ''].join('|');
    let r = M.cache.get(key); if (r) return r;
    M.calls++;
    const mx = maxHPAt(M, i, lv), fmx = M.fmx[j];
    const f = Object.assign({}, M.field, {myReflect: cx.mR, myLightScreen: cx.mL, foeReflect: cx.fR, foeLightScreen: cx.fL});
    if (cx.dbl != null) f.doubles = !!cx.dbl;   // doubles: spread moves at half and screens at 2/3 while both defenders are up
    const run = L.run(meIn(M, i, lv, {boosts: cx.mb, status: calcSt(cx.ms), curHP: cx.mp ? Math.floor(mx / 3) : undefined, item: cx.it, moves: cx.mvs}),
      foeIn(M.foes[j], {boosts: cx.fb, status: calcSt(cx.fs), curHP: cx.fp ? Math.floor(fmx / 3) : undefined}), f);
    const prep = (arr, mine, attacker) => arr.map((z, k) => {
      const nm = L.fixMove(z.name), e = effOf(nm), meta = M.meta[nm] || M.meta[z.name] || {};
      let acc = meta.acc == null ? 100 : meta.acc;
      if (nm === 'Thunder') acc = M.field.weather === 'Rain' ? 0 : M.field.weather === 'Sun' ? 50 : acc;
      const ab = attacker.ability || '';
      if (acc) { if (ab === 'Compound Eyes') acc *= 1.3; if (ab === 'Hustle' && PHYS.includes(z.type)) acc *= 0.8; }
      const o = {k, name: z.name, nm, type: z.type, prio: z.prio || 0, err: !!z.err, status: !!z.status && !z.reactive, e, acc: acc ? Math.min(100, acc) / 100 : 1, never: !acc,
        phys: PHYS.includes(z.type), hc: HIGH_CRIT.has(nm), disc: AI_DISC.has(nm), dyn: AI_DYN.has(nm), pp: meta.pp || 99};
      if (z.reactive) { o.status = false; o.counter = e.counter; }
      if (!o.err && !o.status && z.rolls) {
        let w = null;
        const DW = (L.DIST && L.DIST[nm]) || (L.MH && L.MH[nm]);
        if (DW) { const D = DW; w = []; const per = z.rolls.length / D.length; D.forEach(([, p]) => { for (let q = 0; q < per; q++) w.push(p / per); }); }
        o.nc = spreadOf(z.rolls, w); o.c = spreadOf(z.crolls || z.rolls, w); o.lo = z.lo; o.hi = z.hi; o.immune = !!z.immune;
        o.sim = z.rolls.length === 16 ? z.rolls.slice().sort((a, b) => a - b) : null; o.mean = mean(o.nc);
        if (nm === 'Super Fang') o.half = 1;
        if (z.swLo != null) o.pursuitSw = spreadOf(z.rolls.map(x => x * 2));
      }
      return o;
    });
    r = {mine: prep(run.mine, true, M.team[i]), theirs: prep(run.theirs, false, {ability: M.foes[j].a}), sMe: run.sMe, sFoe: run.sFoe, mx, fmx};
    M.cache.set(key, r);
    return r;
  }

  // ---------------- state ----------------
  function start(M, v) {
    v = v || {};
    const n = M.team.length;
    const lv = M.team.map(m => m.level), mh = M.team.map((m, i) => {
      const mx = maxHPAt(M, i, m.level); const hp = v.hp && v.hp[i] != null ? v.hp[i] : m.hp != null ? m.hp : mx;
      return [[Math.max(1, Math.min(mx, hp)), 1]];
    });
    const ms = M.team.map((m, i) => (v.status && v.status[i]) || m.status || '');
    // held items and movesets can be changed by tactics (berries, items you can get by now, Heart Scale relearns)
    const it = M.team.map((m, i) => v.items && v.items[i] != null ? v.items[i] : m.item || '');
    const mv = M.team.map((m, i) => v.moves && v.moves[i] ? v.moves[i] : m.moves);
    return {a: -1, f: 0, need: true, mh, lv, exp: M.team.map(m => m.exp0 || 0), ms, msl: M.team.map(() => 0), mpre: ms.map(x => x === 'slp'),
      mb: it.map(x => /Berry/.test(x || '')), ppu: {}, stg: {}, fh: M.foes.map((m, j) => [[M.fmx[j], 1]]), fs: M.foes.map(() => ''), fsl: M.foes.map(() => 0),
      fb: M.foes.map(m => /Berry/.test(m.i || '')), fd: M.foes.map(() => false), fstg: {}, fturn: 0, bturn: 0, tox: 0, scr: {mR: 0, mL: 0, fR: 0, fL: 0},
      part: M.foes.map(() => 0), lock: -1, flock: -1, rech: 0, frech: 0, ftru: 0, mtru: 0, lastType: null,
      acc: {sac: 0, risk: 0, crit: 0, brk: 0, hp: 0, t: 0, dead: [], sb: M.team.map(() => 0), rb: M.team.map(() => 0)}, done: null, faintedNow: false,
      it, mv, sig: M.team.map((m, i) => it[i] + '|' + mv[i].join(','))};
  }
  const clone = S => Object.assign({}, S, {press: S.press ? {i: S.press.i, n: S.press.n} : null, mh: S.mh.slice(), lv: S.lv.slice(), exp: S.exp.slice(), ms: S.ms.slice(), msl: S.msl.slice(), mb: S.mb.slice(), ppu: Object.assign({}, S.ppu),
    stg: Object.assign({}, S.stg), fh: S.fh.slice(), fs: S.fs.slice(), fsl: S.fsl.slice(), fb: S.fb.slice(), fd: S.fd.slice(), fstg: Object.assign({}, S.fstg),
    scr: Object.assign({}, S.scr), part: S.part.slice(), acc: Object.assign({}, S.acc, {dead: S.acc.dead.slice(), sb: S.acc.sb.slice(), rb: S.acc.rb.slice()})});
  const alive = (S, i) => S.mh[i].length > 0 && hi(S.mh[i]) > 0;
  const pinchMe = (M, S, i) => PINCH[M.team[i].ability] && hi(S.mh[i]) <= Math.floor(maxHPAt(M, i, S.lv[i]) / 3);
  const pinchFoe = (M, S, j) => PINCH[M.foes[j].a] && hi(S.fh[j]) <= Math.floor(M.fmx[j] / 3);
  function ctxOf(M, S, i, j) {
    return {it: S.it[i], mvs: S.mv[i], sig: S.sig[i], mb: i === S.a ? S.stg : {}, fb: S.fstg, ms: S.ms[i], fs: S.fs[j], mR: S.scr.mR > 0, mL: S.scr.mL > 0, fR: S.scr.fR > 0, fL: S.scr.fL > 0, mp: pinchMe(M, S, i), fp: pinchFoe(M, S, j)};
  }
  const mu = (M, S, i, j) => matchup(M, i, S.lv[i], j, ctxOf(M, S, i, j));
  function speeds(M, S, i, j, U) {
    let me = U.sMe, foe = U.sFoe;
    const se = (S.stg.spe || 0), fe = (S.fstg.spe || 0);
    // run() already has stages & paralysis in the calc mon; recompute from scratch for safety
    return {me, foe, se, fe};
  }

  // ---------------- the trainer AI ----------------
  // returns [[k, p]] over their moves, for their mon j choosing against my mon i at exact HP h
  function aiOk(S, U) {
    return U.theirs.map((z, k) => {
      if (z.err) return false;
      if (S.flock >= 0 && S.flock !== k) return false;            // Choice Band lock
      if (z.e.first && S.fturn > 0) return false;                  // Fake Out only works on its first turn out
      return true;
    });
  }
  // one draw of EK's AI scripts for their mon j against my mon i at HP h: every move's score (fresh simulated rolls each time, like the game)
  function aiScore(M, S, i, j, h, U, ok, R) {
    const tgtSt = S.ms[i], ab = M.team[i].ability || '', ty = M.myTypes[i];
    const meFaster = U.sMe > U.sFoe;
    const fhp = mean(S.fh[j]), fpct = 100 * fhp / M.fmx[j];
    const th = U.theirs, flags = M.ai;
    const r256 = () => Math.floor(R() * 256);
    const statusBad = z => {
      const st = z.e.st; if (!st) return false;
      if (tgtSt) return true;
      if ((STATUS_IMM[st] || []).includes(ab)) return true;
      if (st === 'par' && z.nm === 'Thunder Wave' && ty.includes('Ground')) return true;
      if ((st === 'psn' || st === 'tox') && (ty.includes('Poison') || ty.includes('Steel'))) return true;
      if (st === 'brn' && ty.includes('Fire')) return true;
      return false;
    };
    const sc = th.map(() => 100);
    // simulated damage roll per move (85..100), no crits: what the AI uses to "see" a kill and its strongest move
    const sim = th.map(z => z.sim ? z.sim[Math.floor(R() * 16)] : z.nc ? z.mean : 0);
    let best = 0;
    th.forEach((z, k) => { if (ok[k] && z.nc && !z.disc && !z.dyn && !z.immune) best = Math.max(best, z.half ? 0 : sim[k]); });
    th.forEach((z, k) => {
      if (!ok[k]) return;
      const e = z.e;
      if (flags & 1) { // check bad move
        if (z.nc && z.immune) sc[k] -= 10;
        if (statusBad(z)) sc[k] -= 10;
        if (e.tb && Object.keys(e.tb).some(st => (S.stg[st] || 0) <= -6) && !e.dmgTb) sc[k] -= 10;
        if (e.tb && NO_DROP.includes(ab) && !e.dmgTb) sc[k] -= 10;
        if (e.tb && e.tb.atk && ab === 'Hyper Cutter' && !e.dmgTb) sc[k] -= 10;
        if (e.sb && Object.keys(e.sb).every(st => (S.fstg[st] || 0) >= 6)) sc[k] -= 10;
        if (e.needSleep && tgtSt !== 'slp') sc[k] -= 8;
        if (e.hl && fpct >= 100) sc[k] -= 8;
        if (e.scr === 'R' && S.scr.fR > 0) sc[k] -= 8;
        if (e.scr === 'L' && S.scr.fL > 0) sc[k] -= 8;
        if (e.boom && S.fd.filter(x => !x).length <= 1) sc[k] -= 10;
        if (e.boom && ab === 'Damp') sc[k] -= 10;
        if (z.nm === 'Leech Seed' && ty.includes('Grass')) sc[k] -= 10;
        if (z.nm === 'Rest' && fpct >= 100) sc[k] -= 8;
        if ((z.nm === 'Roar' || z.nm === 'Whirlwind') && M.team.length <= 1) sc[k] -= 10;
        if (z.nm === 'Substitute' && fpct < 25) sc[k] -= 10;
      }
      if ((flags & 2) && z.nc && !z.immune) { // try to faint
        const kills = !z.dyn && sim[k] >= h && !e.noKill;
        if (kills) {
          if (!e.boom) sc[k] += z.prio > 0 ? 6 : 4;
        } else if (!z.disc && !z.dyn) {
          if (sim[k] < best) sc[k] -= 1;
          else if (L.eff(z.type, ty) >= 4 && r256() >= 80) sc[k] += 2;
        }
      }
      if (flags & 4) { // check viability (the parts that matter most in EK)
        if (e.st === 'par') { if (meFaster) { if (r256() >= 20) sc[k] += 3; } else if (fpct <= 70) sc[k] -= 1; }
        if (e.sb && !e.boom) {
          if (fpct >= 100 && (S.fstg.atk || 0) < 3) { if (r256() >= 128) sc[k] += 2; }
          else if (fpct < 40) sc[k] -= 2; else if (fpct <= 70 && r256() >= 40) sc[k] -= 2;
        }
        if (e.hl) { if (fpct >= 70) sc[k] -= 3; else if (fpct < 30 && r256() >= 50) sc[k] += 2; }
        if (e.boom) { if (fpct > 80) { if (r256() >= 50) sc[k] -= 3; } else if (fpct > 50 && !meFaster) { if (r256() >= 50) sc[k] -= 3; } else if (r256() >= 128) sc[k] += 1; }
        if (e.counter) {
          if (tgtSt === 'slp') sc[k] -= 1;
          else if (S.lastPhys === (e.counter === 'phys' ? 1 : -1)) { if (r256() >= 100) sc[k] += 1; }
          else if (S.lastPhys) sc[k] -= 1;
        }
        if (z.nm === 'Facade' && tgtSt) sc[k] += 1;   // EK AI bug: checks your status, not its own
        if ((z.nm === 'Sleep Talk' || z.nm === 'Snore') && S.fs[j] !== 'slp') sc[k] -= 5;
        if (z.nm === 'Rest') { if (fpct >= 50) sc[k] -= 3; }
        if (e.tb && e.tb.spe && !e.dmgTb && !meFaster) sc[k] -= 3;
      }
      if ((flags & 8) && S.bturn === 0 && (e.sb || e.tb || e.st || e.scr) && !e.dmgTb) { if (r256() >= 80) sc[k] += 2; }
      if ((flags & 16) && (RISKY.has(z.nm) || z.hc)) { if (r256() >= 128) sc[k] += 2; }
    });
    return sc;
  }
  function aiDist(M, S, i, j, h, U) {
    const tgtSt = S.ms[i], ab = M.team[i].ability || '', ty = M.myTypes[i];
    const meFaster = U.sMe > U.sFoe;
    const fhp = mean(S.fh[j]), fpct = 100 * fhp / M.fmx[j];
    let band = U.bands; if (!band) { const set = new Set(); for (const z of U.theirs) if (z.sim) for (const r of z.sim) set.add(r); band = U.bands = [...set].sort((a, b) => a - b); }
    let hb = 0; while (hb < band.length && band[hb] < h) hb++;
    const key = [i, S.lv[i], j, hb, bkey(S.stg), bkey(S.fstg), S.stg.acc || 0, tgtSt, S.fs[j], S.flock, S.fturn === 0 ? 1 : 0, S.bturn === 0 ? 1 : 0, Math.round(fpct / 5), S.scr.fR > 0 ? 1 : 0, S.scr.fL > 0 ? 1 : 0, S.fd.filter(Boolean).length, S.lastPhys || 0].join('|');
    let d = M.aiCache.get(key); if (d) return d;
    const th = U.theirs, flags = M.ai;
    const ok = aiOk(S, U);
    const usable = th.filter((z, k) => ok[k]);
    if (!usable.length) { d = []; M.aiCache.set(key, d); return d; }
    const N = 64, R = rng(hash(key)), tally = new Map();
    for (let s = 0; s < N; s++) {
      const sc = aiScore(M, S, i, j, h, U, ok, R);
      let top = -1e9; th.forEach((z, k) => { if (ok[k] && sc[k] > top) top = sc[k]; });
      const tied = []; th.forEach((z, k) => { if (ok[k] && sc[k] === top) tied.push(k); });
      for (const k of tied) tally.set(k, (tally.get(k) || 0) + 1 / tied.length / N);
    }
    d = [...tally.entries()].filter(x => x[1] > 0.004).sort((a, b) => b[1] - a[1]);
    const tot = d.reduce((s, x) => s + x[1], 0); d = d.map(x => [x[0], x[1] / tot]);
    M.aiCache.set(key, d);
    return d;
  }
  // doubles (Gen 3 ChooseMoveOrAction_Doubles): for each of your mons it can hit, the AI scores its moves with fresh simulated rolls
  // and keeps its top move (ties random); then it targets whichever of your mons gave the highest top score (ties random).
  // tgs: [{i, h, U, S}] your mons on the field (S carries that mon's boosts and status). Returns [{t, k, p}] (t = index into tgs).
  function aiPair(M, j, tgs, N) {
    N = N || 256;
    const seed = JSON.stringify([j, tgs.map(g => [g.i, g.h, bkey(g.S.stg), g.S.ms[g.i], g.U.sMe]), bkey(tgs[0].S.fstg), tgs[0].S.fs[j], tgs[0].S.fturn, tgs[0].S.bturn, Math.round(mean(tgs[0].S.fh[j]))]);
    const R = rng(hash(seed)), tally = new Map(), oks = tgs.map(g => aiOk(g.S, g.U));
    for (let s = 0; s < N; s++) {
      let bestT = -1e9, cand = [];
      tgs.forEach((g, gi) => {
        const ok = oks[gi]; if (!ok.some(Boolean)) return;
        const sc = aiScore(M, g.S, g.i, j, g.h, g.U, ok, R);
        let top = -1e9; sc.forEach((v, k) => { if (ok[k] && v > top) top = v; });
        const tied = []; sc.forEach((v, k) => { if (ok[k] && v === top) tied.push(k); });
        const k = tied[Math.floor(R() * tied.length)];
        if (top > bestT) { bestT = top; cand = [[gi, k]]; } else if (top === bestT) cand.push([gi, k]);
      });
      if (!cand.length) continue;
      const [gi, k] = cand[Math.floor(R() * cand.length)], key = gi + ':' + k;
      tally.set(key, (tally.get(key) || 0) + 1 / N);
    }
    return [...tally.entries()].map(([key, p]) => { const q = key.split(':'); return {t: +q[0], k: +q[1], p}; }).sort((a, b) => b.p - a.p);
  }
  // Gen 3 switch AI after your move lands: absorbers / immune or resisting mons with a super-effective move
  function switchChance(M, S, i, j, U) {
    if (!S.lastType || S.fd.filter(x => !x).length <= 1) return null;
    const T = S.lastType, mt = M.myTypes[i];
    const hasSE = U.theirs.some(z => z.nc && !z.immune && L.eff(z.type, mt) >= 2);
    const others = M.foes.map((m, x) => x).filter(x => x !== j && !S.fd[x]);
    const absorb = others.find(x => (ABSORB[M.foes[x].a] === T) || (M.foes[x].a === 'Flash Fire' && T === 'Fire'));
    if (absorb != null) { const p = (hasSE ? 1 / 3 : 1) * 0.5; if (p > 0) return {p, to: absorb}; }
    if (hasSE) return null;
    for (const x of others) {
      const e = L.eff(T, M.foeTypes[x]);
      const se = M.foes[x].m.some(n => { try { const mv = L.mkMove(L.fixMove(n)); return mv.bp > 1 && L.eff(mv.type, mt) >= 2; } catch (e2) { return false; } });
      if (e === 0 && se) return {p: 0.5, to: x};
      if (e > 0 && e < 1 && se) return {p: 1 / 3, to: x};
    }
    return null;
  }

  // ---------------- damage application on HP spreads ----------------
  // hit a spread with a move: returns {alive (unnormalised spread), dead, deadCrit, dealt (mean damage), heal}
  let BUF = new Float64Array(1024);
  function denseOut(top) { if (BUF.length <= top) BUF = new Float64Array(top * 2 + 8); else BUF.fill(0, 0, top + 1); return BUF; }
  function fromDense(buf, top) { const out = []; for (let h = 0; h <= top; h++) if (buf[h] > 1e-12) out.push([h, buf[h]]); return out; }
  const HIT_MEMO = new WeakMap(); let MVID = 1;
  function hitSpread(dist, mv, pHit, crit, opt) {
    opt = opt || {};
    if (!mv.id) mv.id = MVID++;
    const mk = mv.id + ':' + pHit.toFixed(5) + ':' + crit + ':' + (opt.band ? 1 : 0) + (opt.noKill ? 1 : 0);
    let mm = HIT_MEMO.get(dist); if (!mm) { mm = new Map(); HIT_MEMO.set(dist, mm); }
    const got = mm.get(mk); if (got) return got;
    const res = hitSpread0(dist, mv, pHit, crit, opt);
    mm.set(mk, res);
    return res;
  }
  function hitSpread0(dist, mv, pHit, crit, opt) {
    const top = dist.length ? dist[dist.length - 1][0] : 0, buf = denseOut(top);
    let dead = 0, deadCrit = 0, dealt = 0;
    const out = {set: (h, p) => { buf[h] += p; }};
    const band = opt.band ? 0.1 : 0;
    for (const [h, ph] of dist) {
      if (ph <= 0) continue;
      const miss = ph * (1 - pHit); if (miss > 0) buf[h] += miss;
      const pp = ph * pHit; if (pp <= 0) continue;
      if (mv.half) { const d = Math.max(1, Math.floor(h / 2)); buf[h - d] += pp; dealt += pp * d; continue; }
      const parts = [[mv.nc, 1 - crit, false], [mv.c, crit, true]];
      let deadNC = 0;
      for (const [sp, w, isC] of parts) {
        if (w <= 0) continue;
        for (const [d, pd] of sp) {
          const p = pp * w * pd; if (p <= 0) continue;
          let nh = h - d;
          if (opt.noKill && nh < 1) nh = 1;
          dealt += p * Math.min(d, h);
          if (nh <= 0) {
            if (band) buf[1] += p * band;
            const pdie = p * (1 - band);
            dead += pdie; if (isC) deadCrit += pdie; else deadNC += pdie;
          } else buf[nh] += p;
        }
      }
      // crit deaths that a non-crit roll would also have caused count as roll deaths
      const ncKillFrac = sumAtLeast(mv.nc, h);
      const both = pp * crit * ncKillFrac * (1 - band);
      deadCrit -= Math.min(deadCrit, both);
    }
    return {alive: fromDense(buf, top), dead, deadCrit, dealt};
  }
  function sumAtLeast(sp, h) { let s = 0; for (let n = sp.length - 1; n >= 0; n--) { if (sp[n][0] < h) break; s += sp[n][1]; } return s; }
  function shift(dist, delta, cap) { const mp = new Map(); for (const [h, p] of dist) addTo(mp, Math.max(1, Math.min(cap, h + delta)), p); return fromMap(mp); }
  function berryHeal(dist, mx, item) {
    const heal = /Sitrus/.test(item) ? 30 : /Oran/.test(item) ? 10 : 0; if (!heal) return {d: dist, used: 0};
    const mp = new Map(); let used = 0;
    for (const [h, p] of dist) { if (h <= mx / 2) { addTo(mp, Math.min(mx, h + heal), p); used += p; } else addTo(mp, h, p); }
    return {d: fromMap(mp), used};
  }
  const mergeInto = (mp, dist, w) => { if (w <= 0) return; if (mp instanceof Acc) { for (const x of dist) mp.add(x[0], x[1] * w); } else for (const [h, p] of dist) addTo(mp, h, p * w); };
  const listOf = mp => mp instanceof Acc ? mp.list() : fromMap(mp);

  // ---------------- one turn ----------------
  // act: {sw: i} | {mv: k}. T (optional) collects the explanation of what happened.
  function step(M, S0, act, T) {
    const S = clone(S0);
    const nm = i => M.team[i].name, fn = j => M.foes[j].s;
    const note = (txt, cls) => { if (T) T.lines.push({txt, cls: cls || ''}); };
    const risk = (p, kind, txt) => {
      if (p < 0.0005) return;
      if (kind === 'brk') S.acc.brk = 1 - (1 - S.acc.brk) * (1 - p);
      if (T) T.risks.push({p, kind, txt});
    };
    if (S.free) {
      S.free = false;
      if (act.sw !== S.a) { const i0 = S.a; S.a = act.sw; S.stg = {}; S.lock = -1; S.rech = 0; S.mtru = 0; note(`Free switch: ${nm(i0)} out, ${nm(act.sw)} in.`); enterMe(M, S, act.sw, note); S.part[S.f] |= 1 << act.sw; }
      else note(`Stay in with ${nm(S.a)}.`);
      return S;
    }
    if (S.need) {
      const i = act.sw; S.a = i; S.need = false; S.stg = {}; S.setups = 0; S.lock = -1; S.rech = 0; S.mtru = 0;
      if (T) T.send = i;
      note(`Send out ${nm(i)} against ${fn(S.f)}.`);
      enterMe(M, S, i, note);
      S.part[S.f] |= 1 << i;
      return S;
    }
    const i0 = S.a, j = S.f, U0 = mu(M, S, i0, j);
    S.acc.t += 1;
    // their choice, worked out against the mon that's in now (even if you switch out this turn)
    const groups = aiGroups(M, S, i0, j, U0);
    if (T) T.ai = mixAI(groups);
    const fAsleep = S.fs[j] === 'slp', fAct = foeActChance(M, S, j);
    const sw = switchChance(M, S, i0, j, U0);
    if (sw) risk(sw.p, 'brk', `${fn(j)} may switch to ${fn(sw.to)} (Gen 3 switch AI)`);
    const lastPhys = S.lastPhys; S.lastType = null;
    const wasRech = S.rech;
    if (act.sw != null) {
      const i = act.sw;
      // Pursuit on the way out
      let pre = S.mh[i0];
      const purs = U0.theirs.find(z => z.e.pursuit);
      if (purs) {
        const pP = groups.reduce((s, g) => s + g.w * (g.D.find(x => x[0] === purs.k) || [0, 0])[1], 0) * fAct;
        if (pP > 0.001) {
          const r = hitSpread(pre, Object.assign({}, purs, {nc: purs.pursuitSw || purs.nc, c: purs.pursuitSw || purs.c}), purs.acc, critRate(M, purs, i0, false));
          const dd = r.dead * pP; S.mh[i0] = mixSurv(pre, r.alive, pP);
          if (dd > 0.0005) deathRisk(S, i0, dd, r.deadCrit * pP, `${fn(j)}'s Pursuit can catch ${nm(i0)} switching out`, T, risk);
        }
      }
      S.acc.sw = (S.acc.sw || 0) + 1;
      S.setups = 0;
      S.a = i; S.stg = {}; S.lock = -1; S.rech = 0; S.mtru = 0; S.swRun = (S.swRun || 0) + 1; S.left = i0;
      note(`Switch ${nm(i0)} out for ${nm(i)}.`);
      enterMe(M, S, i, note);
      S.part[j] |= 1 << i;
      const U = mu(M, S, i, j);
      // their move (chosen against i0) lands on i
      let D = mixAI(groups);
      if (purs) D = D.filter(([k]) => k !== purs.k);
      const res = foeHits(M, S, i, j, U, D, fAct, S.mh[i], T, true);
      applyMyResult(M, S, i, j, res, T, risk, note);
    } else {
      const U = U0, mv = act.mv >= 0 ? U.mine[act.mv] : PASS;
      if (act.mv >= 0) {
        S.ppu[i0 + ':' + act.mv] = (S.ppu[i0 + ':' + act.mv] || 0) + 1;
        if (S.it[i0] === 'Choice Band') S.lock = act.mv;
      }
      S.swRun = 0; S.left = -1;
      myTurn(M, S, i0, j, U, mv, groups, fAct, T, risk, note, lastPhys);
      if (wasRech) S.rech = 0;
    }
    if (S.fs[j] === 'slp' && !S.fd[j] && fAct >= 0.5) { S.fs[j] = ''; S.fsl[j] = 0; note(`${fn(j)} wakes up.`, 'warn'); }
    endOfTurn(M, S, T, note);
    if (fAsleep && S.fs[j] === 'slp') S.fsl[j] += 1;
    S.fturn += 1; S.bturn += 1;
    // their mon goes down → next one
    if (S.fd[j]) { nextFoe(M, S, j, T, note); if (M.opts.shift && !S.done && S.a >= 0 && alive(S, S.a)) S.free = true; }
    if (!S.done && S.a >= 0 && !alive(S, S.a)) {
      if (M.team.some((m, x) => alive(S, x) && !m.bench)) { S.need = true; } else { S.done = 'loss'; note('Your whole team is down.', 'bad'); }
    }
    if (!S.done && S.acc.t > 45) S.done = 'stall';
    return S;
  }
  function enterMe(M, S, i, note) {
    const ab = M.team[i].ability, j = S.f;
    if (ab === 'Intimidate' && !S.fd[j]) {
      const fa = M.foes[j].a;
      if (NO_DROP.includes(fa) || fa === 'Hyper Cutter') note(`${M.foes[j].s}'s ${fa} blocks Intimidate.`);
      else if ((S.fstg.atk || 0) > -6) { S.fstg = Object.assign({}, S.fstg, {atk: clampSt((S.fstg.atk || 0) - 1)}); note(`Intimidate: ${M.foes[j].s}'s Attack −1.`, 'good'); }
    }
  }
  const wakeP = n => n <= 1 ? 0 : n === 2 ? 1 / 4 : n === 3 ? 1 / 3 : n === 4 ? 1 / 2 : 1;
  function foeActChance(M, S, j) {
    let p = 1;
    if (S.fs[j] === 'slp') { const n = S.fsl[j] + 1; p = n <= 1 ? 0 : n === 2 ? 1 / 4 : n === 3 ? 1 / 3 : n === 4 ? 1 / 2 : 1; }
    if (S.fs[j] === 'par') p *= 0.75;
    if (S.frech) p = 0;
    if (M.foes[j].a === 'Truant' && S.ftru) p = 0;
    return p;
  }
  function critRate(M, mv, target, targetIsFoe) {
    const ab = targetIsFoe ? M.foes[target].a : M.team[target].ability;
    if (ab === 'Battle Armor' || ab === 'Shell Armor') return 0;
    return mv.hc ? 1 / 8 : 1 / 16;
  }
  // group my HP spread by identical AI decisions
  function aiGroups(M, S, i, j, U) {
    const out = [];
    const dist = S.mh[i];
    for (const [h, p] of dist) {
      const D = aiDist(M, S, i, j, h, U), key = D.map(x => x[0] + ':' + x[1].toFixed(4)).join(',');
      let g = out.find(x => x.key === key);
      if (!g) { g = {key, D, w: 0, dist: []}; out.push(g); }
      g.w += p; g.dist.push([h, p]);
    }
    return out;
  }
  function mixAI(groups) {
    const mp = new Map(); for (const g of groups) for (const [k, p] of g.D) mp.set(k, (mp.get(k) || 0) + p * g.w);
    return [...mp.entries()].sort((a, b) => b[1] - a[1]);
  }
  function mixSurv(pre, alive, w) { const mp = new Map(); mergeInto(mp, pre, 1 - w); mergeInto(mp, alive, w); return norm(fromMap(mp)); }
  function deathRisk(S, i, p, pc, txt, T, risk) {
    S.acc.risk += p; S.acc.crit += pc; S.acc.surv = (S.acc.surv == null ? 1 : S.acc.surv) * (1 - p); S.acc.rb[i] += p;
    if (T) T.risks.push({p, kind: pc > p * 0.5 ? 'crit' : 'roll', txt, crit: pc});
  }

  // their move(s) D land on my mon i. Returns the new spread pieces.
  function foeHits(M, S, i, j, U, D, fAct, dist, T, onEntry) {
    const mx = maxHPAt(M, i, S.lv[i]);
    const mp = new Map(); let dead = 0, deadCrit = 0, stP = {}, brk = 0; const why = [];
    let rest = 1;
    for (const [k, pk] of D) {
      const z = U.theirs[k], w = pk * fAct; rest -= w;
      if (!z || w <= 0) continue;
      const e = z.e;
      if (z.nc && !z.immune) {
        const r = hitSpread(dist, z, z.acc * accMod(S, false), critRate(M, z, i, false), {band: /Focus Band/.test(S.it[i] || '')});
        mergeInto(mp, r.alive, w); dead += r.dead * w; deadCrit += r.deadCrit * w;
        if (r.dead * w > 0.0005) why.push({p: r.dead * w, c: r.deadCrit * w, txt: `${M.foes[j].s}'s ${z.name} (${Math.round(100 * pk)}% likely)`});
        if (e.sec && !S.ms[i]) { const [st, ch] = e.sec; if (st !== 'cnf' || true) { stP[st] = (stP[st] || 0) + w * z.acc * ch * (1 - r.dead / Math.max(1e-9, mass(dist))); } }
        if (e.fl) brk += 0; // flinch only matters before you move; handled in turn order
        if (e.rc || e.boom) { /* their recoil / boom handled by caller via foe spread */ }
      } else if (z.nc && z.immune) {
        const abs = ABSORB[M.team[i].ability];
        if (abs && abs === z.type) mergeInto(mp, shift(dist, Math.floor(mx / 4), mx), w);
        else mergeInto(mp, dist, w);
        if (T) T.lines.push({txt: `${M.foes[j].s}'s ${z.name} doesn't affect ${M.team[i].name}${abs === z.type ? ` (${M.team[i].ability} heals it)` : ''}.`, cls: 'good', p: pk});
      } else {
        // status / other moves
        mergeInto(mp, dist, w);
        if (e.st) {
          const immune = S.ms[i] || (STATUS_IMM[e.st] || []).includes(M.team[i].ability) || (e.st === 'par' && z.nm === 'Thunder Wave' && M.myTypes[i].includes('Ground')) ||
            ((e.st === 'psn' || e.st === 'tox') && (M.myTypes[i].includes('Poison') || M.myTypes[i].includes('Steel'))) || (e.st === 'brn' && M.myTypes[i].includes('Fire'));
          if (!immune) stP[e.st] = (stP[e.st] || 0) + w * z.acc;
        } else if (e.fuzzy || e.noop || e.sb || e.tb || e.hl || e.scr || e.boom || e.counter || e.dbond) {
          if (e.fuzzy) { brk += w; why.push({p: 0, txt: `${M.foes[j].s} may use ${z.name} (${Math.round(100 * pk)}%)`, brk: w}); }
        }
      }
    }
    if (rest > 0) mergeInto(mp, dist, rest);
    return {alive: fromMap(mp), dead, deadCrit, stP, brk, why};
  }
  function accMod(S, mine) {
    // mine: my move vs their evasion; else their move vs my evasion
    const st = mine ? (S.stg.acc || 0) - (S.fstg.eva || 0) : (S.fstg.acc || 0) - (S.stg.eva || 0);
    return ACC_STAGE[clampSt(st) + 6] / 100;
  }
  function applyMyResult(M, S, i, j, res, T, risk, note) {
    const mx = maxHPAt(M, i, S.lv[i]);
    let alive = res.alive; const tot = res.abs ? 1 : mass(alive) + res.dead;
    const pd = Math.min(1, tot > 0 ? res.dead / tot : 0);
    if (pd > 0.0005) for (const w of res.why) if (w.p > 0) deathRisk(S, i, w.p / tot, w.c / tot, `${M.team[i].name} can go down to ${w.txt}`, T, risk);
    if (!res.abs) for (const w of res.why) if (w.brk) risk(w.brk, 'brk', w.txt);
    const pr = S.press && S.press.i === i ? S.press : (S.press = {i, n: {}});
    for (const [st, p0] of Object.entries(res.stP)) {
      // chances stack up turn after turn: once it's more likely than not, plan for it
      const notP = (pr.n[st] == null ? 1 : pr.n[st]) * (1 - p0); pr.n = Object.assign({}, pr.n, {[st]: notP});
      const p = st === 'cnf' ? p0 : 1 - notP;
      const cu = S.mb[i] && CURE[S.it[i]], cured = cu && (cu === 'all' || cu === st || (cu === 'psn' && st === 'tox'));
      if (cured && !S.ms[i]) { if (p >= 0.5) { S.mb[i] = false; S.press = null; note(`${M.team[i].name}'s ${S.it[i]} cures it.`, 'good'); } continue; }
      if (p >= 0.5 && !S.ms[i] && st !== 'cnf') { S.ms[i] = st; S.msl[i] = 0; S.press = null; note(`${M.team[i].name} is ${ST_NAME[st] || st} (${Math.round(100 * p)}% likely).`, 'warn'); risk(1 - p, 'brk', `${M.team[i].name} may not get ${ST_NAME[st] || st}`); }
      else if (p > 0.0005) risk(p, 'brk', `${M.team[i].name} may get ${ST_NAME[st] || (st === 'cnf' ? 'confused' : st)} (${(100 * p).toFixed(1)}%)`);
    }
    alive = norm(alive);
    if (pd >= 0.5) {
      // more likely than not to go down: plan it as a sacrifice
      S.mh[i] = []; S.acc.sac += pd; S.acc.risk -= pd; S.acc.sb[i] += pd; S.acc.rb[i] -= pd; S.acc.crit -= Math.min(S.acc.crit, res.deadCrit / Math.max(tot, 1e-9));
      S.acc.dead.push(i); note(`${M.team[i].name} goes down${pd < 0.995 ? ` (${Math.round(100 * pd)}% likely)` : ''}.`, 'bad');
      if (T) T.sac = (T.sac || []).concat([i]);
      return;
    }
    const b = S.mb[i] ? berryHeal(alive, mx, S.it[i] || '') : {d: alive, used: 0};
    if (b.used >= 0.5) { S.mb[i] = false; note(`${M.team[i].name} eats its ${S.it[i]}.`); }
    S.mh[i] = compress(b.used ? b.d : alive, 12, false);
  }

  // my move this turn, with both turn orders mixed in
  const PASS = {name: 'nothing (recharging / can\'t move)', nm: '', e: {}, prio: 0, acc: 1, never: true, pass: 1};
  function myTurn(M, S, i, j, U, mv, groups, fAct, T, risk, note, lastPhys) {
    const nm = M.team[i].name, fn = M.foes[j].s, e = mv.e, mx = maxHPAt(M, i, S.lv[i]);
    const fdist0 = S.fh[j], myDist0 = S.mh[i];
    const D = mixAI(groups);
    const myQC = /Quick Claw/.test(S.it[i] || ''), foeQC = /Quick Claw/.test(M.foes[j].i || '');
    const slpAct = S.ms[i] === 'slp' ? (S.mpre[i] ? 0 : wakeP(S.msl[i] + 1)) : 1;
    const myAct = mv.pass ? 0 : (S.ms[i] === 'par' ? 0.75 : 1) * slpAct * (S.ms[i] === 'frz' ? 0 : 1) * (M.team[i].ability === 'Truant' && S.mtru ? 0 : 1);
    if (S.ms[i] === 'slp' && !S.mpre[i] && !mv.pass) { S.msl[i] += 1; if (slpAct >= 0.5) { S.ms[i] = ''; S.msl[i] = 0; note(`${nm} wakes up.`); } else risk(slpAct, 'brk', `${nm} may wake up early`); }
    const pHitMe = mv.never ? 1 : Math.min(1, mv.acc * accMod(S, true));
    const crit = critRate(M, mv, j, true);
    const myBand = /Focus Band/.test(S.it[i] || '');
    const dmgMove = mv.nc && !mv.immune;
    // my hit on their spread (doesn't depend on your HP)
    const myHit = dmgMove ? hitSpread(fdist0, mv, pHitMe * myAct, crit, {band: /Focus Band/.test(M.foes[j].i || ''), noKill: e.noKill}) : {alive: fdist0, dead: 0, deadCrit: 0, dealt: 0};
    const kd = myHit.dead;                                  // chance this hit KOs
    const pHitSurv = kd < 1 ? Math.max(0, (dmgMove ? pHitMe * myAct : 0) - kd) / (1 - kd) : 0; // landed, given it survived
    const dealtSurv = dmgMove ? Math.max(0, mean(fdist0) - mean(norm(myHit.alive))) / Math.max(1e-9, pHitSurv || 1) : 0;
    const selfFx = (dist, dealt) => {   // recoil / drain after my hit
      let out = dist, dead = 0;
      if (dmgMove && (e.rc || e.dr) && dealt > 0) {
        const amt = Math.floor(dealt * (e.rc || e.dr));
        if (e.rc && M.team[i].ability !== 'Rock Head' && amt > 0) { const sd = splitDead(shiftDie(out, -amt)); out = sd.alive; dead = sd.dead; }
        if (e.dr && M.foes[j].a === 'Liquid Ooze') { const sd = splitDead(shiftDie(out, -amt)); out = sd.alive; dead += sd.dead; }
        else if (e.dr) out = shift(out, amt, mx);
      }
      if (dmgMove && dealt > 0 && S.it[i] === 'Shell Bell') out = shift(out, Math.max(1, Math.floor(dealt / 8)), mx);
      return {out, dead};
    };
    const drainOf = (z, before, after) => { if (!z || !z.e.dr || !z.nc || z.immune) return 0; const m0 = mass(before) || 1; let sA = 0; for (const [h, p] of after) sA += h * p; return Math.max(0, Math.floor((mean(before) - sA / m0) * z.e.dr)); };
    const accK = new Acc(), accS = new Acc(), foeS = new Acc();
    let pK = 0, pDie = 0, pDieC = 0, brkMove = 0;
    const why = [], stOnMe = {}, fStageHits = {}; let fHeal = 0;
    // their move z lands on a spread; returns {alive, dead, deadCrit}
    const theyHit = (z, dist, actP, wAbs, tag) => {
      if (!z || actP <= 0) return {alive: dist, dead: 0, deadCrit: 0};
      if (z.nc && !z.immune && !z.e.counter) {
        const r = hitSpread(dist, z, z.acc * accMod(S, false), critRate(M, z, i, false), {band: myBand});
        const mp = new Acc(); mergeInto(mp, dist, 1 - actP); mergeInto(mp, r.alive, actP);
        const dead = r.dead * actP, dc = r.deadCrit * actP;
        if (dead * wAbs > 0.0005) why.push({p: dead * wAbs, c: dc * wAbs, txt: `${fn}'s ${z.name}${tag}`});
        if (z.e.sec && !S.ms[i]) stOnMe[z.e.sec[0]] = (stOnMe[z.e.sec[0]] || 0) + wAbs * actP * z.acc * z.e.sec[1];
        return {alive: mp.list(), dead, deadCrit: dc};
      }
      if (z.nc && z.immune) {
        const abs = ABSORB[M.team[i].ability];
        if (abs === z.type) { const mp = new Acc(); mergeInto(mp, dist, 1 - actP); mergeInto(mp, shift(dist, Math.floor(mx / 4), mx), actP); return {alive: mp.list(), dead: 0, deadCrit: 0}; }
        return {alive: dist, dead: 0, deadCrit: 0};
      }
      if (z.e.st) {
        const immune = S.ms[i] || (STATUS_IMM[z.e.st] || []).includes(M.team[i].ability) || (z.e.st === 'par' && z.nm === 'Thunder Wave' && M.myTypes[i].includes('Ground')) ||
          ((z.e.st === 'psn' || z.e.st === 'tox') && (M.myTypes[i].includes('Poison') || M.myTypes[i].includes('Steel'))) || (z.e.st === 'brn' && M.myTypes[i].includes('Fire'));
        if (!immune) stOnMe[z.e.st] = (stOnMe[z.e.st] || 0) + wAbs * actP * z.acc;
      } else if (z.e.sb) { for (const [s2, v] of Object.entries(z.e.sb)) { const o = fStageHits[s2] || (fStageHits[s2] = {p: 0, v}); o.p += wAbs * actP; } }
      else if (z.e.hl) fHeal += wAbs * actP;
      else if (z.e.fuzzy) { brkMove += wAbs * actP; why.push({p: 0, brk: wAbs * actP, txt: `${fn} may use ${z.name}`}); }
      return {alive: dist, dead: 0, deadCrit: 0};
    };
    const Dfull = D.length ? D : [[-1, 1]];
    for (const [k, pk] of Dfull) {
      const z = k >= 0 ? U.theirs[k] : null;
      let pMe;
      const pm = mv.prio, pf = z ? z.prio : -9;
      if (pm > pf) pMe = 1; else if (pm < pf) pMe = 0;
      else if (U.sMe > U.sFoe) pMe = foeQC ? 0.8 : 1; else if (U.sMe < U.sFoe) pMe = myQC ? 0.2 : 0; else pMe = 0.5;
      const tag = Dfull.length > 1 ? ` (${Math.round(100 * pk)}% likely)` : '';
      if (pMe > 0) {
        const w = pk * pMe;
        // you move first. KO world: they never act
        const sk = selfFx(myDist0, mean(fdist0));
        if (kd > 0) { mergeInto(accK, sk.out, w * kd); pK += w * kd; if (sk.dead) { pDie += w * kd * sk.dead; why.push({p: w * kd * sk.dead, c: 0, txt: `recoil from ${mv.name}`}); } }
        // they survive and act (unless flinched)
        const ws = w * (1 - kd);
        if (ws > 0) {
          const ss = selfFx(myDist0, dealtSurv * pHitSurv);
          if (ss.dead) { pDie += ws * ss.dead; why.push({p: ws * ss.dead, c: 0, txt: `recoil from ${mv.name}`}); }
          let actP = fAct;
          const fl = e.fl || (S.it[i] === "King's Rock" && dmgMove && !e.sec && !e.tb && !e.dr && !e.rc ? 0.1 : 0);
          if (fl && dmgMove && M.foes[j].a !== 'Inner Focus') actP *= 1 - fl * pHitSurv;
          let r;
          if (z && z.e.counter) {
            const match = (z.e.counter === 'phys') === !!mv.phys;
            const dmg = Math.max(1, Math.round(dealtSurv * 2));
            if (match && dmgMove && pHitSurv > 0) {
              const rr = hitSpread(ss.out, {nc: [[dmg, 1]], c: [[dmg, 1]]}, 1, 0);
              const cp = actP * pHitSurv, mp = new Acc(); mergeInto(mp, ss.out, 1 - cp); mergeInto(mp, rr.alive, cp);
              r = {alive: mp.list(), dead: rr.dead * cp, deadCrit: 0};
              if (r.dead * ws > 0.0005) why.push({p: r.dead * ws, c: 0, txt: `${fn}'s ${z.name} hitting back`});
            } else r = {alive: ss.out, dead: 0, deadCrit: 0};
          } else r = theyHit(z, ss.out, actP, ws, ` if it survives${tag}`);
          mergeInto(accS, r.alive, ws); pDie += ws * r.dead; pDieC += ws * r.deadCrit;
          const fh2 = drainOf(z, ss.out, r.alive);
          mergeInto(foeS, fh2 ? shift(norm(myHit.alive), fh2, M.fmx[j]) : norm(myHit.alive), ws);
        }
      }
      if (pMe < 1) {
        const w = pk * (1 - pMe);
        // they move first
        const r = theyHit(z, myDist0, fAct, w, tag);
        pDie += w * r.dead; pDieC += w * r.deadCrit;
        const alive = r.alive, am = mass(alive);
        let fl = 0;
        if (z && z.e.fl && z.nc && !z.immune && M.team[i].ability !== 'Inner Focus') { fl = z.e.fl * z.acc * fAct; if (fl * w > 0.0005) { brkMove += w * fl; why.push({p: 0, brk: w * fl, txt: `${fn}'s ${z.name} can flinch ${nm}`}); } }
        const go = 1 - fl;
        const fh1 = drainOf(z, myDist0, alive), fd1 = fh1 ? shift(fdist0, fh1, M.fmx[j]) : fdist0;
        const mh1 = fh1 && dmgMove ? hitSpread(fd1, mv, pHitMe * myAct, crit, {band: /Focus Band/.test(M.foes[j].i || ''), noKill: e.noKill}) : myHit;
        const kill = mh1.dead * go;
        if (am > 0) {
          const na = norm(alive);
          const sk = selfFx(na, mean(fdist0)), ss = selfFx(na, dealtSurv * pHitSurv);
          if (kill > 0) { mergeInto(accK, sk.out, w * am * kill); pK += w * am * kill; if (sk.dead) pDie += w * am * kill * sk.dead; }
          mergeInto(accS, go < 1 ? na : ss.out, w * am * (1 - kill));
          if (ss.dead && go > 0) pDie += w * am * (1 - kill) * ss.dead * go;
          // their spread in the world where they're still up
          const mp = new Acc(); mergeInto(mp, fd1, 1 - go); mergeInto(mp, norm(mh1.alive), go * (1 - mh1.dead));
          mergeInto(foeS, norm(mp.list()), w * am * (1 - kill));
          if (z && z.e.dbond && kill > 0) { pDie += w * am * kill; why.push({p: w * am * kill, c: 0, txt: `${fn}'s Destiny Bond (KO it and you go down too)`}); }
        }
        if (r.dead > 0) mergeInto(foeS, fd1, w * r.dead);
      }
    }
    // status / stat moves I used
    const hitP = pHitMe * myAct;
    if (!dmgMove && !mv.pass) {
      if (e.sb || e.hl) S.setups = (S.setups || 0) + 1;
      if (e.sb) { if (myAct >= 0.5) { const s2 = Object.assign({}, S.stg); for (const [k2, v] of Object.entries(e.sb)) s2[k2] = clampSt((s2[k2] || 0) + v); S.stg = s2; note(`${nm}: ${Object.entries(e.sb).map(([k2, v]) => `${k2.toUpperCase()} ${v > 0 ? '+' : ''}${v}`).join(', ')}.`, 'good'); } }
      if (e.hpCost) { for (const mp of [accK, accS]) { const d = mp.list(); mp.a.fill(0); mp.top = -1; for (const [h, p] of d) mp.add(Math.max(1, h - Math.floor(mx * e.hpCost)), p); } }
      if (e.tb && !e.boom) {
        const fa = M.foes[j].a;
        if (!NO_DROP.includes(fa) && !(e.tb.atk && fa === 'Hyper Cutter')) {
          if (hitP >= 0.5) { const s2 = Object.assign({}, S.fstg); for (const [k2, v] of Object.entries(e.tb)) s2[k2] = clampSt((s2[k2] || 0) + v); S.fstg = s2; note(`${fn}: ${Object.entries(e.tb).map(([k2, v]) => `${k2.toUpperCase()} ${v}`).join(', ')}${hitP < 0.995 ? ` (${Math.round(100 * hitP)}% to land)` : ''}.`, 'good'); if (hitP < 0.995) risk(1 - hitP, 'brk', `${mv.name} can miss`); }
          else risk(1 - hitP, 'brk', `${mv.name} can miss`);
        }
      }
      if (e.st) {
        const fa = M.foes[j].a, ft = M.foeTypes[j];
        const immune = S.fs[j] || (STATUS_IMM[e.st] || []).includes(fa) || (e.st === 'par' && mv.nm === 'Thunder Wave' && ft.includes('Ground')) ||
          ((e.st === 'psn' || e.st === 'tox') && (ft.includes('Poison') || ft.includes('Steel'))) || (e.st === 'brn' && ft.includes('Fire'));
        if (!immune && hitP > 0) {
          const cure = S.fb[j] && CURE[M.foes[j].i] && (CURE[M.foes[j].i] === 'all' || CURE[M.foes[j].i] === e.st);
          if (cure && hitP >= 0.5) { S.fb[j] = false; note(`${fn}'s ${M.foes[j].i} cures it straight away.`, 'warn'); }
          else if (hitP >= 0.5) { S.fs[j] = e.st; S.fsl[j] = 0; note(`${fn} is ${ST_NAME[e.st]}${hitP < 0.995 ? ` (${Math.round(100 * hitP)}% to land)` : ''}.`, 'good'); if (hitP < 0.995) risk(1 - hitP, 'brk', `${mv.name} can miss`); }
          else risk(hitP, 'brk', `${mv.name} might land`);
        }
      }
      if (e.scr) { if (e.scr === 'R') S.scr.mR = 5; else S.scr.mL = 5; note(`${e.scr === 'R' ? 'Reflect' : 'Light Screen'} up for 5 turns.`, 'good'); }
      if (e.hl) { const d = accS.list(); accS.a.fill(0); accS.top = -1; for (const [h, p] of d) accS.add(Math.min(mx, h + Math.floor(mx * e.hl)), p); }
    }
    if (dmgMove && e.dmgTb && e.tb && hitP > 0.5 && !NO_DROP.includes(M.foes[j].a)) { const s2 = Object.assign({}, S.fstg); for (const [k2, v] of Object.entries(e.tb)) s2[k2] = clampSt((s2[k2] || 0) + v); S.fstg = s2; }
    if (e.recharge && dmgMove) S.rech = 1;
    if (dmgMove) { S.lastType = mv.type; S.lastPhys = mv.phys ? 1 : -1; }
    if (M.team[i].ability === 'Truant') S.mtru = S.mtru ? 0 : 1;
    for (const [s2, o] of Object.entries(fStageHits)) if (o.p >= 0.5) { S.fstg = Object.assign({}, S.fstg, {[s2]: clampSt((S.fstg[s2] || 0) + o.v)}); note(`${fn} boosts its ${s2.toUpperCase()} (${Math.round(100 * o.p)}% likely).`, 'warn'); } else if (o.p > 0.0005) risk(o.p, 'brk', `${fn} may boost its ${s2.toUpperCase()} (${Math.round(100 * o.p)}%)`);
    if (M.foes[j].a === 'Truant') S.ftru = S.ftru ? 0 : 1;
    S.frech = 0;
    if (D.length && D[0][1] * fAct >= 0.5 && U.theirs[D[0][0]] && U.theirs[D[0][0]].e.recharge) S.frech = 1;
    const boomK = D.find(([k]) => U.theirs[k] && U.theirs[k].e.boom);
    let boomed = false;
    if (boomK) { const pb = boomK[1] * fAct; if (pb >= 0.5) boomed = true; else if (pb > 0.0005) risk(pb, 'brk', `${fn} may use ${U.theirs[boomK[0]].name}`); }
    for (const w of why) if (w.brk) risk(w.brk, 'brk', w.txt);
    if (T) { T.my = {name: mv.name, hit: pHitMe, act: myAct}; T.pKO = pK; }
    const isBoom = e.boom && !e.tb && dmgMove;
    // main line: did they go down?
    if (pK >= 0.5) {
      if (pK < 0.995) risk(1 - pK, 'brk', `${fn} can survive ${mv.name} (${Math.round(100 * (1 - pK))}%)`);
      note(`${mv.name} KOs ${fn}${pK < 0.995 ? ` (${Math.round(100 * pK)}%)` : ''}.`, 'good');
      S.fd[j] = true; S.fh[j] = [];
      awardExp(M, S, j, T, note);
    } else {
      let fa2 = norm(foeS.list());
      if (fHeal >= 0.5) fa2 = fa2.map(([h, p]) => [Math.min(M.fmx[j], h + Math.floor(M.fmx[j] / 2)), p]);
      if (S.fb[j]) { const b = berryHeal(fa2, M.fmx[j], M.foes[j].i || ''); if (b.used >= 0.5) { S.fb[j] = false; note(`${fn} eats its ${M.foes[j].i}.`, 'warn'); fa2 = b.d; } }
      S.fh[j] = compress(fa2, 16, true);
      if (dmgMove && T) note(`${mv.name} hits ${fn}: it has ${pct(lo(S.fh[j]), M.fmx[j])}–${pct(hi(S.fh[j]), M.fmx[j])}% left.`);
    }
    const mine = (pK >= 0.5 ? accK : accS).list();
    if (!isBoom) applyMyResult(M, S, i, j, {abs: 1, alive: mine.length ? mine : accS.list(), dead: pDie, deadCrit: pDieC, stP: stOnMe, why}, T, risk, note);
    if (boomed && !S.fd[j]) { S.fd[j] = true; S.fh[j] = []; note(`${fn} uses ${U.theirs[boomK[0]].name} and faints.`, 'warn'); }
    if (isBoom || (e.boom && e.tb)) { S.mh[i] = []; S.acc.sac += 1; S.acc.sb[i] += 1; S.acc.dead.push(i); note(`${nm} faints from ${mv.name}.`, 'bad'); if (T) T.sac = (T.sac || []).concat([i]); }
  }
  const scaleObj = (o, s) => { const r = {}; for (const k in o) r[k] = o[k] * s; return r; };
  const pct = (h, mx) => Math.max(0, Math.round(100 * h / mx));
  function shiftDie(dist, delta) { const mp = new Map(); for (const [h, p] of dist) addTo(mp, Math.max(0, h + delta), p); return fromMap(mp); }
  const splitDead = d => ({alive: d.filter(x => x[0] > 0), dead: d.filter(x => x[0] <= 0).reduce((s2, x) => s2 + x[1], 0)});
  function awardExp(M, S, j, T, note) {
    if (!M.req.cap) return;
    const ks = M.team.map((m, x) => x).filter(x => (S.part[j] >> x) & 1 && alive(S, x));
    if (!ks.length) return;
    const hold = M.team.map((m, x) => x).filter(x => /Exp\.? ?Share/i.test(S.it[x] || '') && alive(S, x)), X = M.foes[j].x || 0;
    const each = Math.max(1, Math.floor((hold.length ? X / 2 : X) / ks.length)), shr = hold.length ? Math.max(1, Math.floor(X / 2 / hold.length)) : 0;
    for (const x of [...new Set(ks.concat(hold))]) {
      const m = M.team[x]; if (!m.expTab) continue;
      const gain = Math.floor(((ks.includes(x) ? each : 0) + (hold.includes(x) ? shr : 0)) * (/Lucky Egg/.test(S.it[x] || '') ? 1.5 : 1));
      S.exp[x] += gain; const from = S.lv[x];
      while (S.lv[x] < 100 && m.expTab[S.lv[x] + 1] != null && S.exp[x] >= m.expTab[S.lv[x] + 1]) S.lv[x]++;
      if (S.lv[x] > from) {
        const d = maxHPAt(M, x, S.lv[x]) - maxHPAt(M, x, from);
        S.mh[x] = S.mh[x].map(([h, p]) => [h + d, p]);
        note(`${m.name} grows to Lv ${S.lv[x]} (+${each.toLocaleString()} exp).`, 'good');
        if (T) T.lvup = (T.lvup || []).concat([{i: x, from, to: S.lv[x]}]);
      }
    }
  }
  function endOfTurn(M, S, T, note) {
    const i = S.a, j = S.f;
    const w = M.field.weather;
    if (i >= 0 && alive(S, i)) {
      const mx = maxHPAt(M, i, S.lv[i]), it = S.it[i] || '', ty = M.myTypes[i];
      let d = S.mh[i];
      if (/Leftovers/.test(it)) d = shift(d, Math.floor(mx / 16), mx);
      if (S.ms[i] === 'brn' || S.ms[i] === 'psn') d = shiftDie(d, -Math.max(1, Math.floor(mx / 8)));
      if (w === 'Sand' && !ty.some(x => ['Rock', 'Ground', 'Steel'].includes(x))) d = shiftDie(d, -Math.max(1, Math.floor(mx / 16)));
      if (w === 'Hail' && !ty.includes('Ice')) d = shiftDie(d, -Math.max(1, Math.floor(mx / 16)));
      const dead = d.filter(x => x[0] <= 0).reduce((s, x) => s + x[1], 0);
      d = d.filter(x => x[0] > 0);
      if (dead >= 0.5) { S.mh[i] = []; S.acc.sac += dead; S.acc.sb[i] += dead; S.acc.dead.push(i); note(`${M.team[i].name} goes down to chip damage.`, 'bad'); }
      else { if (dead > 0) { S.acc.risk += dead; S.acc.rb[i] += dead; } S.mh[i] = norm(d); }
    }
    if (!S.fd[j]) {
      const mx = M.fmx[j], it = M.foes[j].i || '', ty = M.foeTypes[j];
      let d = S.fh[j];
      if (/Leftovers/.test(it)) d = shift(d, Math.floor(mx / 16), mx);
      if (S.fs[j] === 'brn' || S.fs[j] === 'psn') d = shiftDie(d, -Math.max(1, Math.floor(mx / 8)));
      if (S.fs[j] === 'tox') { S.tox = (S.tox || 0) + 1; d = shiftDie(d, -Math.max(1, Math.floor(mx * S.tox / 16))); }
      if (w === 'Sand' && !ty.some(x => ['Rock', 'Ground', 'Steel'].includes(x))) d = shiftDie(d, -Math.max(1, Math.floor(mx / 16)));
      if (w === 'Hail' && !ty.includes('Ice')) d = shiftDie(d, -Math.max(1, Math.floor(mx / 16)));
      const dead = d.filter(x => x[0] <= 0).reduce((s, x) => s + x[1], 0);
      d = d.filter(x => x[0] > 0);
      if (dead >= 0.5) { S.fd[j] = true; S.fh[j] = []; note(`${M.foes[j].s} goes down to chip damage.`, 'good'); awardExp(M, S, j, T, note); }
      else S.fh[j] = norm(d);
      if (M.foes[j].a === 'Speed Boost' && !S.fd[j]) S.fstg = Object.assign({}, S.fstg, {spe: clampSt((S.fstg.spe || 0) + 1)});
    }
    for (const k of ['mR', 'mL', 'fR', 'fL']) if (S.scr[k] > 0) S.scr[k] -= 1;
  }
  function nextFoe(M, S, j, T, note) {
    if (S.fd.every(Boolean)) { S.done = 'win'; note('Fight won.', 'good'); return; }
    const i = S.a >= 0 && alive(S, S.a) ? S.a : (S.acc.dead.length ? S.acc.dead[S.acc.dead.length - 1] : 0);
    const key = j + '|' + S.fd.map(d => d ? 1 : 0).join('') + '|' + i;
    let nx = M.nextCache.get(key);
    if (nx == null) {
      const dead = new Set(S.fd.map((d, x) => d ? x : -1).filter(x => x >= 0));
      let r = null; try { r = L.nextMon(M.foes.map(f => ({s: f.s, m: f.m})), dead, j, {species: M.team[i].species, ability: M.team[i].ability}, M.field.weather); } catch (e) {}
      nx = r && !S.fd[r.idx] ? r.idx : S.fd.findIndex(d => !d);
      M.nextCache.set(key, nx);
    }
    S.f = nx; S.fstg = {}; S.fturn = 0; S.flock = -1; S.tox = 0; S.ftru = 0; S.frech = 0; S.lastType = null;
    if (S.a >= 0 && alive(S, S.a)) S.part[nx] |= 1 << S.a;
    note(`They send out ${M.foes[nx].s}.`);
    if (T) T.next = nx;
    // their Intimidate
    if (M.foes[nx].a === 'Intimidate' && S.a >= 0 && alive(S, S.a)) {
      const ab = M.team[S.a].ability;
      if (!NO_DROP.includes(ab) && ab !== 'Hyper Cutter') { S.stg = Object.assign({}, S.stg, {atk: clampSt((S.stg.atk || 0) - 1)}); note(`${M.foes[nx].s}'s Intimidate: ${M.team[S.a].name}'s Attack −1.`, 'warn'); }
    }
  }

  // ---------------- choices ----------------
  function actions(M, S) {
    if (S.done) return [];
    const live = M.team.map((m, x) => x).filter(x => alive(S, x) && !M.team[x].bench);
    if (S.need) return rankMons(M, S, live, S.f).slice(0, 6).map(i => ({sw: i}));
    const i = S.a, j = S.f, U = mu(M, S, i, j), out = [];
    if (S.rech) return [{mv: -1}];
    if (S.free) return [{sw: i}].concat(rankMons(M, S, live.filter(x => x !== i), j).slice(0, 4).map(x => ({sw: x})));
    const asleep = (S.ms[i] === 'slp' && S.mpre[i]) || S.ms[i] === 'frz';
    U.mine.forEach((mv, k) => {
      if (asleep || mv.err) return;
      if (S.lock >= 0 && S.lock !== k) return;
      if ((S.ppu[i + ':' + k] || 0) >= Math.min(mv.pp, 32)) return;
      const e = mv.e;
      if (mv.nc) { if (mv.immune) return; if (e.charge && !(mv.nm === 'Solar Beam' && M.field.weather === 'Sun')) return; if (e.first && S.fturn > 0 && S.bturn > 0) return; if (e.focus) return; if (e.needSleep && S.fs[j] !== 'slp') return; out.push({mv: k}); return; }
      if (mv.counter) return; // not played by the solver yet
      if (e.sb && Object.entries(e.sb).every(([k2, v]) => v < 0 || (S.stg[k2] || 0) >= 6)) return;
      if (e.sb && ((S.stg.atk || 0) + (S.stg.spa || 0) + (S.stg.def || 0) + (S.stg.spd || 0) + (S.stg.spe || 0) >= 6 || (S.setups || 0) >= 16)) return;
      if (e.tb && Object.keys(e.tb).every(k2 => (S.fstg[k2] || 0) <= -6)) return;
      if (e.tb && NO_DROP.includes(M.foes[j].a)) return;
      if (e.st && S.fs[j]) return;
      if (e.scr && ((e.scr === 'R' && S.scr.mR) || (e.scr === 'L' && S.scr.mL))) return;
      if (e.hl && mean(S.mh[i]) >= maxHPAt(M, i, S.lv[i]) * 0.8) return;
      if (e.boom && e.tb) { out.push({mv: k}); return; }
      if (e.sb || e.tb || e.st || e.scr || e.hl) out.push({mv: k});
    });
    // switches: the best few matchups plus anything immune to what they're likely to click
    const others = live.filter(x => x !== i);
    const groups = aiGroups(M, S, i, j, U), D = mixAI(groups);
    const likely = D.filter(x => x[1] >= 0.15).map(x => U.theirs[x[0]]).filter(Boolean);
    const immuneTo = others.filter(x => likely.some(z => z.nc && matchup(M, x, S.lv[x], j, ctxOf(M, S, x, j)).theirs[z.k].immune));
    const ranked = rankMons(M, S, others, j).slice(0, 3);
    const set = [...new Set(ranked.concat(immuneTo))];
    // at most 3 switches in a row, and no straight back-and-forth with the mon that just left
    if ((S.swRun || 0) < 3) for (const x of set) if (x !== S.left || (S.swRun || 0) === 0) out.push({sw: x});
    if (!out.length) for (const x of others) out.push({sw: x});
    if (!out.length) out.push({mv: -1});
    return out;
  }
  function rankMons(M, S, xs, j) {
    return xs.map(x => ({x, c: est(M, S, x, j)})).sort((a, b) => a.c - b.c).map(o => o.x);
  }
  // rough cost for mon x (at hx HP) to beat their mon j (at hf HP) head-on: {c (risk-weighted mons), took (HP lost), win}
  function duel(M, S, x, j, hx, hf, allow) {
    const lv = S.lv[x];
    const key = x + ',' + lv + ',' + j + ',' + S.sig[x] + (allow ? '#' + allow.key : '') + ',' + (hx >> 3) + ',' + (hf >> 3) + ',' + (S.ms[x] || '') + (S.mpre[x] ? 'P' : '') + ',' + (S.fs[j] || '');
    const hit = M.estCache.get(key); if (hit) return hit;
    const U = matchup(M, x, lv, j, allow ? {ms: S.ms[x], fs: S.fs[j], it: S.it[x], mvs: allow.all, sig: S.it[x] + '|ALL'} : {ms: S.ms[x], fs: S.fs[j], it: S.it[x], mvs: S.mv[x], sig: S.sig[x]});
    const mine = allow ? U.mine.filter(z => allow.set.has(z.nm)) : U.mine;
    const itm = S.it[x] || '', band = /Focus Band/.test(itm), berry = /Sitrus/.test(itm) ? 30 : /Oran/.test(itm) ? 10 : 0; let ate = false;
    let bm = null; for (const mv of mine) if (mv.nc && !mv.immune && !mv.e.charge && !mv.e.boom && (!bm || mv.mean * mv.acc > bm.mean * bm.acc)) bm = mv;
    // what the AI most likely clicks: its strongest hit (its kill moves win anyway)
    let fm = null; for (const z of U.theirs) if (z.nc && !z.immune && !z.e.boom && (!fm || z.mean > fm.mean)) fm = z;
    const asleep = S.ms[x] === 'slp' && S.mpre[x];
    let c = 0, a = hx, b = hf, t = 0;
    const meFirst = U.sMe > U.sFoe;
    const mx = U.mx;
    const heal = mine.find(mv => mv.e.hl && !mv.nc);
    const boost = bm && mine.find(mv => mv.e.sb && !mv.nc && ((bm.phys && mv.e.sb.atk > 0) || (!bm.phys && mv.e.sb.spa > 0)));
    let mult = 1, ups = 0;
    const foeAtk = () => {
      if (!fm) return;
      const cr = critRate(M, fm, x, false), pk = ((1 - cr) * sumAtLeast(fm.nc, a) + cr * sumAtLeast(fm.c, a)) * fm.acc;
      if (fm.mean >= a) { c += M.Wsac[x]; a = 0; } else { c += M.Wrisk[x] * pk * (band ? 0.9 : 1); a -= fm.mean; if (berry && !ate && a <= mx / 2) { a = Math.min(mx, a + berry); ate = true; } }
    };
    // their hits are small next to a 50% heal: it can stall them out
    const canStall = heal && fm && fm.mean < mx * 0.34;
    if (!bm || asleep) { c = (asleep ? 0.8 : 3) * M.hs; t = 3; foeAtk(); foeAtk(); }
    else while (a > 0 && b > 0 && t < (canStall ? 24 : 10)) {
      t++;
      let act = 'hit';
      if (canStall && a < mx * 0.5) act = 'heal';
      else if (boost && canStall && ups < 3 && b > bm.mean * mult * 2) act = 'boost';
      const mine = () => { if (act === 'heal') a = Math.min(mx, a + mx / 2); else if (act === 'boost') { ups++; mult = 1 + 0.5 * ups * (boost.e.sb.atk || boost.e.sb.spa || 1); } else b -= bm.mean * bm.acc * mult; };
      if (meFirst) { mine(); if (b > 0) foeAtk(); } else { foeAtk(); if (a > 0) mine(); }
      c += 0.006;
    }
    // not finishing it costs more the more HP it has left (so more damage always reads as better)
    const r = {c: c + (b > 0 && bm && !asleep ? 1.5 * M.hs * (0.5 + 0.5 * Math.min(1, b / Math.max(1, hf))) : 0), took: hx - Math.max(0, a), win: b <= 0};
    M.estCache.set(key, r);
    return r;
  }
  const est = (M, S, x, j) => duel(M, S, x, j, Math.round(mean(S.mh[x])), Math.round(mean(S.fh[j]))).c;
  // what's left of the fight: take their mons in turn and give each to whichever of yours handles it most cheaply,
  // charging that mon the HP it would lose (so leaning on one mon makes the later fights dearer)
  function heuristic(M, S) {
    const hp = M.team.map((m, x) => alive(S, x) && !m.bench ? Math.round(mean(S.mh[x])) : 0);
    const order = []; if (!S.fd[S.f]) order.push(S.f); S.fd.forEach((d, j) => { if (!d && j !== S.f) order.push(j); });
    let s = 0;
    for (const j of order) {
      const hf = Math.round(mean(S.fh[j]));
      let best = null;
      for (let x = 0; x < hp.length; x++) {
        if (hp[x] <= 0) continue;
        const r = duel(M, S, x, j, hp[x], hf);
        if (!best || r.c < best.c) best = {x, r};
      }
      if (!best) { s += 4 * M.hs; continue; }
      s += best.r.c; hp[best.x] = Math.max(0, hp[best.x] - best.r.took);
    }
    return s;
  }
  // mons lost, weighted by your settings: planned losses by mon, chance-of-loss against your limit
  function lossCost(M, S) {
    const a = S.acc; let c = 0, r = 0;
    for (let i = 0; i < M.team.length; i++) {
      c += Math.max(0, a.sb[i]) * M.Wsac[i];
      if (M.fodder[i]) c += Math.max(0, a.rb[i]) * 0.3; else r += Math.max(0, a.rb[i]);
    }
    return c + r * M.Wlow + (r > M.riskCap ? 40 * (r - M.riskCap) : 0);
  }
  // total cost of a state, in mons
  function cost(M, S) {
    const a = S.acc;
    let c = lossCost(M, S) + a.brk * 0.12 + a.t * 0.006 + (a.sw || 0) * 0.004;
    // HP left on your team is worth a little (next fights)
    let lost = 0; M.team.forEach((m, x) => { if (!alive(S, x)) return; const mx = maxHPAt(M, x, S.lv[x]); lost += 1 - mean(S.mh[x]) / mx; });
    c += lost * 0.01;
    if (S.done === 'loss') c += 20; if (S.done === 'stall') c += 8 + S.fd.filter(d => !d).length;
    return c;
  }
  const keyOf = S => [S.a, S.f, S.need ? 1 : 0, S.free ? 1 : 0, S.swRun || 0, S.mh.map(d => d.length ? Math.round(mean(d)) >> 2 : 'x').join(','), S.fh.map(d => d.length ? Math.round(mean(d)) >> 2 : 'x').join(','),
    S.ms.join(''), S.msl.join(''), S.fs.join(''), bkey(S.stg), S.stg.acc || 0, bkey(S.fstg), S.fstg.acc || 0, S.lv.join(','), S.scr.mR, S.scr.mL, S.rech].join('|');

  // ---------------- search ----------------
  function solve(M, S0, o) {
    o = o || {};
    const t0 = Date.now(), budget = o.ms || 2500;
    let best = null; const finals = [];
    const widths = o.widths || [12, 32, 80, 200, 500];
    for (const W of widths) {
      let beam = [{S: S0, path: []}];
      for (let d = 0; d < 80 && beam.length; d++) {
        const seen = new Map();
        for (const node of beam) {
          for (const a of actions(M, node.S)) {
            const S2 = step(M, node.S, a);
            const p2 = node.path.concat([a]);
            const g = cost(M, S2);
            if (S2.done) { finals.push({c: g, path: p2, end: S2}); if (!best || g < best.c) best = {c: g, path: p2, end: S2}; continue; }
            if (best && g >= best.c) continue;
            const key = keyOf(S2), ex = seen.get(key);
            if (ex && ex.g <= g) continue;
            seen.set(key, {g, f: g + heuristic(M, S2), S: S2, path: p2});
          }
          if (Date.now() - t0 > budget * 1.6) break;
        }
        beam = [...seen.values()].sort((x, y) => x.f - y.f).slice(0, W);
        if (o.progress) o.progress(W, d);
      }
      if (Date.now() - t0 > budget) break;
    }
    finals.sort((a, b) => a.c - b.c);
    return {best, finals, ms: Date.now() - t0};
  }

  // replay a path with a full explanation of each turn
  function replay(M, S0, path) {
    let S = S0; const turns = [];
    for (const a of path) {
      const T = {lines: [], risks: [], ai: null};
      const before = S; S = step(M, S, a, T);
      turns.push({a, T, before, after: S, cost: cost(M, S) - cost(M, before)});
    }
    return {turns, end: S};
  }

  // ---------------- tactics: pre-status, bait HP, pinch HP ----------------
  function variants(M, base) {
    const out = [];
    const used = new Set(); for (const a of base.path) if (a.sw != null) used.add(a.sw);
    const team = M.team.map((m, i) => i).filter(i => !M.team[i].bench && !M.team[i].status);
    // which mons get statused / risk status moves in the best line
    const stMons = new Set();
    let S = start(M, base.v);
    for (const a of base.path) { const T = {lines: [], risks: []}; const S2 = step(M, S, a, T); if (T.risks.some(r => /may get|asleep|paralysed|burned|poison/.test(r.txt))) stMons.add(S.a >= 0 ? S.a : a.sw); S = S2; }
    const foeHasStatus = M.foes.some(f => f.m.some(n => { const e = effOf(L.fixMove(n)); return e.st || e.counter || (e.sec && e.sec[1] >= 0.3); }));
    for (const i of team) {
      if (!foeHasStatus) break;
      const ty = M.myTypes[i], ab = M.team[i].ability;
      const cands = [];
      if (stMons.has(i) || used.has(i)) {
        cands.push('slp');
        if (!ty.includes('Fire') && ab !== 'Water Veil') cands.push('brn');
        if (!ty.includes('Poison') && !ty.includes('Steel') && ab !== 'Immunity') cands.push('psn');
      }
      for (const st of cands) out.push({kind: 'pre', i, st, label: `Pre-${st === 'slp' ? 'sleep' : st === 'brn' ? 'burn' : 'poison'} ${M.team[i].name}`});
    }
    // bait HP: for a mon P, find an HP window where their mon j always clicks move k (only k sees a kill), and some other
    // mon of yours is immune to / absorbs k
    for (let j = 0; j < M.foes.length; j++) for (const P of team) {
      const U = matchup(M, P, M.team[P].level, j, {});
      U.theirs.forEach(z => {
        if (!z.nc || z.immune || z.disc || z.dyn || !z.sim) return;
        const absorber = team.find(x => x !== P && matchup(M, x, M.team[x].level, j, {}).theirs[z.k].immune);
        if (absorber == null) return;
        const minK = z.sim[0], others = U.theirs.filter(y => y !== z && y.nc && !y.immune && y.sim && !y.e.boom).map(y => y.sim[15]);
        const loH = Math.max(1, ...others.map(x => x + 1)), hiH = Math.min(minK, U.mx);
        if (loH <= hiH && hiH < U.mx) out.push({kind: 'bait', i: P, hp: hiH, j, k: z.k, abs: absorber, win: [loH, hiH],
          label: `Set ${M.team[P].name} to ${loH === hiH ? hiH : loH + '–' + hiH} HP: ${M.foes[j].s} always clicks ${z.name} on it, ${M.team[absorber].name} absorbs it`});
      });
    }
    // pinch abilities (Blaze/Overgrow/Torrent/Swarm) at a third HP
    for (const i of team) if (PINCH[M.team[i].ability] && used.has(i)) { const mx = maxHPAt(M, i, M.team[i].level); out.push({kind: 'pinch', i, hp: Math.floor(mx / 3), label: `Pre-damage ${M.team[i].name} to ${Math.floor(mx / 3)} HP for ${M.team[i].ability}`}); }
    // held items you could have by now: cure berries against their status moves, plus Sitrus / Focus Band / Quick Claw / King's Rock / Shell Bell
    if (M.pool && M.pool.length) {
      const have = new Set(M.pool.map(p => p.n)), cur = start(M, base.v).it;
      const heldBy = new Map(); cur.forEach((n, x) => { if (n && !/Berry/.test(n) && !M.team[x].bench) heldBy.set(n, x); });
      const BER = {slp: 'Chesto Berry', par: 'Cheri Berry', brn: 'Rawst Berry', psn: 'Pecha Berry', tox: 'Pecha Berry', frz: 'Aspear Berry'};
      const threats = new Set();
      M.foes.forEach(f => f.m.forEach(n => { const e = effOf(L.fixMove(n)); const st = e.st || (e.sec && e.sec[1] >= 0.1 ? e.sec[0] : null); if (st && st !== 'cnf') threats.add(st); }));
      for (const i of used) {
        if (M.team[i].bench) continue;
        const ty = M.myTypes[i], ab = M.team[i].ability;
        const mine = [...threats].filter(st => !(STATUS_IMM[st] || []).includes(ab) && !(st === 'brn' && ty.includes('Fire')) && !(st === 'frz' && ty.includes('Ice'))
          && !((st === 'psn' || st === 'tox') && (ty.includes('Poison') || ty.includes('Steel'))));
        const give = new Set();
        if (mine.length > 1 && have.has('Lum Berry')) give.add('Lum Berry');
        mine.forEach(st => { if (have.has(BER[st])) give.add(BER[st]); });
        ['Sitrus Berry', 'Focus Band', 'Quick Claw', "King's Rock", 'Shell Bell'].forEach(n => { if (have.has(n)) give.add(n); });
        for (const n of give) if (n !== cur[i] && !(heldBy.has(n) && heldBy.get(n) !== i)) out.push({kind: 'item', i, item: n, label: `Give ${M.team[i].name} the ${n}`});
      }
    }
    return out;
  }
  // re-search from a few turns before the plan's worst moment with a wider beam; keep any cheaper ending
  function repair(M, S0, best, until) {
    let cur = best, rounds = 0;
    while (Date.now() < until && rounds++ < 6) {
      const R = replay(M, S0, cur.path);
      // worst turn: a planned loss, else the biggest risk
      let at = -1, worst = 0;
      R.turns.forEach((tn, n) => { const d = lossCost(M, tn.after) - lossCost(M, tn.before); if (d > worst + 1e-9) { worst = d; at = n; } });
      if (at < 0 || worst < 0.002) break;
      let improved = false;
      for (const back of [3, 5, 2, 8, 13]) {
        if (Date.now() >= until) break;
        const k = Math.max(0, at - back);
        let S = S0; for (let n = 0; n < k; n++) S = step(M, S, cur.path[n]);
        const left = until - Date.now();
        const r = solve(M, S, {ms: Math.max(250, Math.min(left / 2, 800)), widths: [24, 64, 160, 400]});
        if (M.opts.debug) console.log('repair at', at, 'from', k, 'left', left, 'took', r.ms, 'c', r.best && r.best.c.toFixed(3), 'vs', cur.c.toFixed(3));
        if (r.best && r.best.c < cur.c - 1e-6) { cur = {c: r.best.c, path: cur.path.slice(0, k).concat(r.best.path), end: r.best.end}; improved = true; break; }
      }
      if (!improved) break;
    }
    return cur;
  }
  function rankVariants(M, vs, best, v0) {
    const S0 = start(M, v0 || {}); const R = replay(M, S0, best.path);
    const riskBy = {}, stBy = {}, meRisk = {};
    for (const tn of R.turns) {
      const i = tn.after.a, j = tn.before.f;
      for (const r of tn.T.risks) { if (r.kind === 'brk' && /may get/.test(r.txt) && i >= 0) stBy[i] = (stBy[i] || 0) + r.p; if (r.kind !== 'brk') riskBy[j] = (riskBy[j] || 0) + r.p; }
      tn.after.ms.forEach((m, x) => { if (m && !tn.before.ms[x]) stBy[x] = (stBy[x] || 0) + 1; });
      tn.after.acc.rb.forEach((r, x) => { const d = r - tn.before.acc.rb[x] + tn.after.acc.sb[x] - tn.before.acc.sb[x]; if (d > 0) meRisk[x] = (meRisk[x] || 0) + d; });
    }
    const CUREB = /Lum|Chesto|Cheri|Rawst|Pecha|Aspear/;
    if (M.opts.debug) console.log('stBy', JSON.stringify(stBy), 'meRisk', JSON.stringify(meRisk));
    const score = v => v.kind === 'bait' ? (riskBy[v.j] || 0) * 2 + 0.01 : v.kind === 'pre' ? (stBy[v.i] || 0) + (v.st === 'slp' ? 0.02 : 0) : v.kind === 'pinch' ? 0.05
      : v.kind === 'item' ? (CUREB.test(v.item) ? (stBy[v.i] || 0) * 0.8 + 0.006 : /King|Shell/.test(v.item) ? 0.003 + (meRisk[v.i] || 0) * 0.3 : (meRisk[v.i] || 0) * 1.5 + 0.004) : 0;
    return vs.map(v => ({v, s: score(v)})).sort((a, b) => b.s - a.s).map(o => o.v);
  }
  function applyV(base, v) {
    const r = {hp: Object.assign({}, base.hp || {}), status: Object.assign({}, base.status || {})};
    if (base.items || v.kind === 'item') r.items = Object.assign({}, base.items || {});
    if (base.moves) r.moves = Object.assign({}, base.moves);
    if (v.kind === 'item') r.items[v.i] = v.item;
    if (v.kind === 'pre') r.status[v.i] = v.st;
    if (v.kind === 'bait' || v.kind === 'pinch') r.hp[v.i] = v.hp;
    return r;
  }

  // ---------------- before the fight: Heart Scale relearns and held items ----------------
  function withMon(S0, x, it, mv) {
    const S = Object.assign({}, S0, {it: S0.it.slice(), mv: S0.mv.slice(), sig: S0.sig.slice(), mb: S0.mb.slice()});
    if (it != null) { S.it[x] = it; S.mb[x] = /Berry/.test(it); }
    if (mv) S.mv[x] = mv;
    S.sig[x] = S.it[x] + '|' + S.mv[x].join(',');
    return S;
  }
  const duelSum = (M, S, x, allow) => { const full = maxHPAt(M, x, S.lv[x]); let s = 0; for (let j = 0; j < M.foes.length; j++) s += duel(M, S, x, j, full, M.fmx[j], allow).c; return s; };
  // Move Relearner: swap in up to two level-up moves where they clearly beat a damaging move you have (fewest relearns)
  function pickMoves(M, S0) {
    const out = {};
    M.team.forEach((m, x) => {
      if (m.bench || !m.relearn || !m.relearn.length) return;
      const cur0 = S0.mv[x].slice(), fx = cur0.map(n => L.fixMove(n));
      const extra = m.relearn.filter(n => !fx.includes(L.fixMove(n)));
      if (!extra.length) return;
      const all = cur0.concat(extra);
      const U0 = matchup(M, x, S0.lv[x], 0, {it: S0.it[x], mvs: all, sig: S0.it[x] + '|ALL'});
      const info = new Map(U0.mine.map(z => [z.nm, z]));
      const z0 = n => info.get(L.fixMove(n));
      const dmg = n => { const z = z0(n); return z && !z.status && !z.err; };
      // the estimate can't price status moves, so it never drops one and never picks one (setup and heals it can)
      const useful = n => { const z = z0(n); return z && !z.err && (!z.status || z.e.hl || z.e.sb); };
      const allow = names => { const set = new Set(names.map(n => L.fixMove(n))); return {set, key: [...set].sort().join(','), all}; };
      let cur = cur0.slice(), v = duelSum(M, S0, x, allow(cur));
      const learned = [];
      for (let round = 0; round < 2; round++) {
        let best = null;
        for (const c of extra) {
          if (cur.includes(c) || !useful(c)) continue;
          const slots = cur.length < 4 ? [cur.length] : cur.map((n, k) => k).filter(k => dmg(cur[k]) && !learned.includes(cur[k]));
          for (const k of slots) { const nm = cur.slice(); nm[k] = c; const v2 = duelSum(M, S0, x, allow(nm)); if (!best || v2 < best.v) best = {v: v2, nm, c}; }
        }
        if (!best || best.v > v - 0.04 * M.hs) break;
        cur = best.nm; v = best.v; learned.push(best.c);
      }
      if (learned.length) out[x] = cur;
    });
    return out;
  }
  // held items you could have by now: type boosters and HP berries where they clearly help (the rest are tried as tactics)
  function pickItems(M, S0) {
    const out = {}; if (!M.pool || !M.pool.length) return out;
    const cands = M.pool.filter(p => p.ty || /Sitrus|Oran|Focus Band/.test(p.n));
    const used = new Set(); M.team.forEach(m => { if (!m.bench && m.item && !/Berry/.test(m.item)) used.add(m.item); });
    const gains = [];
    const seen = n => !n || /Sitrus|Oran|Focus Band/.test(n) || M.pool.some(p => p.ty && p.n === n);
    M.team.forEach((m, x) => {
      if (m.bench || !seen(S0.it[x])) return;   // Lum, Quick Claw etc. stay: only tactics can weigh those
      const U = matchup(M, x, S0.lv[x], 0, ctxOf(M, S0, x, 0));
      const tys = new Set(U.mine.filter(z => !z.status && !z.err).map(z => z.type));
      const base = duelSum(M, S0, x);
      for (const p of cands) {
        if (p.n === S0.it[x] || (p.ty && !tys.has(p.ty))) continue;
        const g = base - duelSum(M, withMon(S0, x, p.n), x);
        if (g > 0.03 * M.hs) gains.push({x, p, g});
      }
    });
    gains.sort((a, b) => b.g - a.g);
    for (const g of gains) { if (out[g.x] != null || (g.p.u && used.has(g.p.n))) continue; out[g.x] = g.p.n; if (g.p.u) used.add(g.p.n); }
    return out;
  }
  // drop changes the plan doesn't use: items on mons that never come in, relearned moves it never clicks
  function prune(M, v, path) {
    if (!v.items && !v.moves) return v;
    let S = start(M, v); const usedM = new Set(), clicked = new Set();
    for (const a of path) {
      if (a.sw != null) usedM.add(a.sw);
      else if (a.mv != null && a.mv >= 0 && S.a >= 0) { usedM.add(S.a); const z = mu(M, S, S.a, S.f).mine[a.mv]; if (z) clicked.add(S.a + ':' + z.nm); }
      S = step(M, S, a);
    }
    const r = Object.assign({}, v);
    if (v.items) { r.items = {}; for (const x in v.items) if (usedM.has(+x)) r.items[x] = v.items[x]; if (!Object.keys(r.items).length) delete r.items; }
    if (v.moves) {
      r.moves = {};
      for (const x in v.moves) {
        if (!usedM.has(+x)) continue;
        const orig = M.team[x].moves;
        const nm = v.moves[x].map((n, k) => n !== orig[k] && !clicked.has(x + ':' + L.fixMove(n)) ? orig[k] : n).filter(n => n != null);
        if (nm.join('|') !== orig.join('|')) r.moves[x] = nm;
      }
      if (!Object.keys(r.moves).length) delete r.moves;
    }
    return r;
  }
  // what to do before the fight, in words
  function prepOf(M, v) {
    const out = [], src = n => { const p = (M.pool || []).find(q => q.n === n); return p ? p.src : ''; };
    for (const x in v.items || {}) { const m = M.team[x]; if (v.items[x] === (m.item || '')) continue; out.push({kind: 'item', i: +x, k: m.k, name: m.name, item: v.items[x], was: m.item || '', src: src(v.items[x])}); }
    for (const x in v.moves || {}) {
      const m = M.team[x], orig = m.moves;
      v.moves[x].forEach((n, k) => { if (n !== orig[k]) out.push({kind: 'learn', i: +x, k: m.k, name: m.name, move: n, drop: orig[k] || ''}); });
    }
    return out;
  }
  // does the plan meet your settings? if not, say what it needs
  function verdict(M, P) {
    const why = [], fix = [], o = M.opts;
    if (P.result !== 'win') {
      why.push(P.result === 'loss' ? 'No win found with these mons and settings.' : 'Couldn\'t finish the fight.');
      if (o.sac !== 'any') fix.push({label: 'Allow sacrifices', set: {sac: 'any'}});
      if (o.risk !== 'any') fix.push({label: 'Allow any risk', set: {risk: 'any'}});
      fix.push({label: 'Think longer', set: {}, long: 1});
      return {ok: false, why, fix};
    }
    const bad = P.byMon.filter(b => b.sac >= 0.5 && !M.okSac[b.i]);
    if (bad.length) {
      why.push(`Only wins by losing ${bad.map(b => b.name).join(' and ')}.`);
      fix.push({label: `Allow losing ${bad.map(b => b.name).join(' + ')}`, set: {sac: 'some', sacKeys: [...new Set((o.sac === 'some' ? o.sacKeys || [] : []).concat(bad.map(b => b.k)))]}});
    }
    if (P.riskNF > M.riskCap + 1e-4) {
      why.push(`The safest line it found has a ${(100 * P.riskNF).toFixed(P.riskNF < 0.01 ? 2 : 1)}% chance of losing a mon${P.crit > P.riskNF * 0.5 ? ' (crits)' : ''}.`);
      fix.push({label: 'Think longer', set: {}, long: 1});
      const lvl = ['1', '5', '15', 'any'].find(k => RISK_CAP[k] >= P.riskNF - 1e-9) || 'any';
      fix.push({label: lvl === 'any' ? 'Allow any risk' : `Allow up to ${lvl}% risk`, set: {risk: lvl}});
    }
    return {ok: !why.length, why, fix};
  }

  // ---------------- grading (chess.com-style labels on "mons lost") ----------------
  // thresholds in mons (cost / your risk weight): 0.1% of a mon is still Best
  const GRADES = [[0.001, 'best', 'Best'], [0.005, 'excellent', 'Excellent'], [0.013, 'good', 'Good'], [0.033, 'inaccuracy', 'Inaccuracy'], [0.083, 'mistake', 'Mistake'], [1e9, 'blunder', 'Blunder']];
  const grade = d => { for (const [t, k, n] of GRADES) if (d <= t) return {k, n}; };

  // ---------------- top level ----------------
  function describe(M, a, S) {
    if (a.sw != null) return S.need ? {kind: 'send', me: a.sw, txt: `Send ${M.team[a.sw].name}`} : S.free ? (a.sw === S.a ? {kind: 'stay', me: a.sw, txt: `Stay in with ${M.team[a.sw].name}`} : {kind: 'switch', me: a.sw, free: 1, txt: `Free switch to ${M.team[a.sw].name}`}) : {kind: 'switch', me: a.sw, txt: `Switch to ${M.team[a.sw].name}`};
    if (a.mv < 0) return {kind: 'recharge', me: S.a, txt: `${M.team[S.a].name} recharges`};
    const U = mu(M, S, S.a, S.f);
    return {kind: 'move', me: S.a, mv: U.mine[a.mv].name, txt: `${M.team[S.a].name}: ${U.mine[a.mv].name}`};
  }
  function summarise(M, S0, path, v) {
    const R = replay(M, S0, path);
    const steps = R.turns.map(tn => {
      const d = describe(M, tn.a, tn.before);
      const S = tn.before, A = tn.after;
      const i = d.me, j = S.f;
      const ai = (tn.T.ai || []).slice(0, 4).map(([k, p]) => ({mv: S.a >= 0 ? (mu(M, S, S.a, j).theirs[k] || {}).name : '', p: Math.round(p * 1000) / 1000}));
      const deaths = tn.T.risks.filter(r => r.kind !== 'brk');
      const pDie = deaths.reduce((s, r) => s + r.p, 0), pCrit = deaths.reduce((s, r) => s + (r.crit || 0), 0);
      const my = i != null && i >= 0 ? {i, name: M.team[i].name, lv: A.lv[i], hp0: S.mh[i].length ? [lo(S.mh[i]), hi(S.mh[i])] : [0, 0], hp1: A.mh[i].length ? [lo(A.mh[i]), hi(A.mh[i])] : [0, 0], mx: maxHPAt(M, i, A.lv[i])} : null;
      const foe = {j, name: M.foes[j].s, hp0: S.fh[j].length ? [lo(S.fh[j]), hi(S.fh[j])] : [0, 0], hp1: A.fh[j].length ? [lo(A.fh[j]), hi(A.fh[j])] : [0, 0], mx: M.fmx[j], ko: A.fd[j]};
      const bait = ai.length && ai[0].p >= 0.95 && d.kind === 'switch' ? ai[0].mv : null;
      return Object.assign(d, {mk: d.me != null && d.me >= 0 ? M.team[d.me].k : null, a: tn.a, foe: j, foeName: M.foes[j].s, ai, lines: tn.T.lines, risks: tn.T.risks.map(r => ({p: r.p, kind: r.kind, txt: r.txt, crit: r.crit || 0})),
        pDie, pCrit, sac: tn.T.sac || [], lvup: tn.T.lvup || [], my, foeHp: foe, next: tn.T.next, bait, dc: tn.cost});
    });
    const A = R.end.acc;
    const byMon = M.team.map((m, i) => ({i, k: m.k, name: m.name, sac: Math.round(A.sb[i] * 1000) / 1000, risk: Math.round(A.rb[i] * 100000) / 100000})).filter(b => b.sac > 0.0005 || b.risk > 0.00001);
    const riskNF = M.team.reduce((s2, m, i) => s2 + (M.fodder[i] ? 0 : Math.max(0, A.rb[i])), 0);
    return {steps, sac: A.sac, risk: A.risk, pAny: 1 - (A.surv == null ? 1 : A.surv), crit: A.crit, brk: A.brk, turns: A.t, result: R.end.done || 'unfinished', cost: cost(M, R.end),
      lost: A.dead.map(i => M.team[i].name), byMon, riskNF, v, prep: prepOf(M, v)};
  }
  function run(req, progress) {
    const t0 = Date.now();
    const M = build(req);
    const tell = (p, msg) => { if (progress) progress({p, msg}); };
    tell(0.02, 'Working out every matchup');
    const total = req.opts && req.opts.ms || 7000;
    const ms = Math.round(total * (M.team.length > 6 ? 0.24 : 0.32));
    // whole box: pick the six that do the job
    let picked = null;
    if (M.team.length > 6) {
      tell(0.05, 'Picking your best six from the box');
      picked = pickTeam(M, Math.round(total * 0.24));
      M.team.forEach((m, x) => { m.bench = !picked.includes(x); });
      M.estCache.clear();
    }
    const Sh = start(M, {});
    let base = solve(M, Sh, {ms}), v0 = {}, plain = null;
    // Heart Scale moves and items you could hold by now (only if you've switched them on)
    const wantMv = M.team.some(m => !m.bench && m.relearn && m.relearn.length), wantIt = !!(M.pool && M.pool.length);
    if (wantMv || wantIt) {
      tell(0.18, wantMv ? 'Choosing Heart Scale moves and items' : 'Choosing held items');
      const mv = wantMv ? pickMoves(M, Sh) : {};
      let S1 = Sh; for (const x in mv) S1 = withMon(S1, +x, null, mv[x]);
      const it = wantIt ? pickItems(M, S1) : {};
      if (Object.keys(mv).length) v0.moves = mv;
      if (Object.keys(it).length) v0.items = it;
      if (M.opts.debug) console.log('v0', JSON.stringify(v0));
      if (v0.moves || v0.items) {
        const Sv = start(M, v0), vb = solve(M, Sv, {ms: Math.round(ms * 0.6)});
        // your current best line, played with the changes: they often just make it safer
        if (base.best) {
          let S = Sv; for (const a of base.best.path) { if (S.done) break; S = step(M, S, a); }
          if (S.done && (!vb.best || cost(M, S) < vb.best.c)) { vb.best = {c: cost(M, S), path: base.best.path, end: S}; vb.finals.unshift(vb.best); }
        }
        // only keep the changes if they make the fight safer
        if (vb.best && (!base.best || vb.best.c < base.best.c - 0.01 * M.hs)) { plain = base; base = vb; } else v0 = {};
      }
    }
    if (!base.best) return {error: 'No plan found'};
    const S0 = start(M, v0);
    tell(0.3, 'Looking for a safer line where it gets risky');
    const repaired = repair(M, S0, base.best, Math.max(t0 + Math.round(total * (M.team.length > 6 ? 0.62 : 0.6)), Date.now() + Math.round(total * 0.28)));
    if (repaired.c < base.best.c - 1e-6) { base.best = repaired; base.finals.unshift(repaired); }
    const plans = [{label: 'Best plan', res: base.best, v: v0}];
    tell(0.35, M.pool ? 'Trying tactics (items, pre-status, bait HP)' : 'Trying tactics (pre-status, bait HP)');
    const tried = []; let baseDC0 = 0;
    if (!req.opts || req.opts.tactics !== false) {
      const vs = rankVariants(M, variants(M, {path: base.best.path, v: v0}), base.best, v0).slice(0, M.pool ? 8 : 6);
      if (M.opts.debug) console.log('variants', vs.map(v => v.label).join(' | '));
      const per = Math.max(300, Math.round((total - (Date.now() - t0)) * 0.8 / Math.max(1, vs.length + 1)));
      vs.forEach((v, n) => {
        const vv = applyV(v0, v);
        const r = solve(M, start(M, vv), {ms: per, widths: [12, 32, 80]});
        tell(0.35 + 0.55 * (n + 1) / vs.length, 'Trying ' + v.label);
        if (r.best) tried.push({v, vv, c: r.best.c, res: r.best});
      });
      const deathCost = r => lossCost(M, r.end) + (r.end.done === 'win' ? 0 : 40);
      const usesMon = (r, i) => r.path.some(a => a.sw === i);
      const playsBait = (r, v) => {
        if (v.kind !== 'bait') return true;
        let S = start(M, applyV(v0, v));
        for (const a of r.path) { if (S.a === v.i && S.f === v.j && !S.need && a.sw === v.abs) return true; S = step(M, S, a); }
        return false;
      };
      tried.forEach(x => { x.dc = deathCost(x.res); });
      tried.sort((a, b) => a.dc - b.dc || a.c - b.c);
      const baseDC = baseDC0 = deathCost(base.best);
      const better = x => x.dc < baseDC - 0.003 * M.hs || (x.v.kind === 'item' && x.dc <= baseDC + 1e-6 && x.c < base.best.c - 0.02);
      const good = tried.filter(x => better(x) && usesMon(x.res, x.v.i) && playsBait(x.res, x.v));
      if (good.length) {
        const g = good[0];
        // stack a second tactic on top of the first if it helps
        let pick = {label: g.v.label, res: g.res, v: g.vv, tactics: [g.v]};
        for (const g2 of good.slice(1, 5)) {
          if (g2.v.i === g.v.i || (g2.v.kind === 'item' && g.v.kind === 'item' && g2.v.item === g.v.item && !/Berry/.test(g.v.item))) continue;
          const vv = applyV(g.vv, g2.v);
          const r = solve(M, start(M, vv), {ms: per, widths: [12, 32, 80]});
          if (r.best && deathCost(r.best) < deathCost(pick.res) - 0.003 * M.hs && usesMon(r.best, g2.v.i) && playsBait(r.best, g2.v)) { pick = {label: g.v.label + ' + ' + g2.v.label, res: r.best, v: vv, tactics: [g.v, g2.v]}; break; }
        }
        plans.unshift(Object.assign(pick, {label: 'Best plan'}));
        plans[1].label = 'Without tactics';
      }
    }
    // a different approach: the best line that starts with another lead
    const lead0 = plans[0].res.path[0] && plans[0].res.path[0].sw;
    const alt = base.finals.find(f => f.path[0] && f.path[0].sw !== lead0 && f.c < base.best.c + 1.5);
    if (alt) plans.push({label: 'Other lead', res: alt, v: v0});
    if (plain && plain.best) plans.push({label: 'As you are', res: plain.best, v: {}});
    tell(0.95, 'Writing it up');
    const out = plans.map(p => {
      const v = prune(M, p.v, p.res.path);
      const tac = (p.tactics || []).filter(t => t.kind !== 'item' || (v.items && v.items[t.i] === t.item));
      const P = Object.assign(summarise(M, start(M, v), p.res.path, v), {label: p.label, tactics: tac.filter(t => t.kind !== 'item').map(t => ({kind: t.kind, i: t.i, st: t.st, hp: t.hp, label: t.label}))});
      P.verdict = verdict(M, P);
      return P;
    });
    const tacticsTried = tried.slice(0, 8).map(x => ({label: x.v.label, gain: Math.round((baseDC0 - x.dc) * 1000) / 1000}));
    return {plans: out, tacticsTried, ms: Date.now() - t0, calls: M.calls, team: M.team.filter(m => !m.bench).map(m => m.name), picked: picked ? picked.map(x => M.team[x].k) : null};
  }
  // turn the app's plan steps ({type:'move'|'switch', k, mv}) into solver actions as they're reached
  function toAction(M, S, st) {
    const i = M.team.findIndex(m => m.k === st.k);
    if (i < 0 || !alive(S, i)) return null;
    if (S.need) return {sw: i};
    if (S.free) return {sw: i};
    if (st.type === 'switch' || i !== S.a) return i === S.a ? null : {sw: i};
    const U = mu(M, S, S.a, S.f);
    const k = U.mine.findIndex(z => z.name === st.mv || z.nm === L.fixMove(st.mv || ''));
    return k >= 0 ? {mv: k} : null;
  }
  // play the rest of your plan as written (sends/switches slotted in where it needs them)
  function follow(M, S, steps, n, pendingSend) {
    let guard = 0;
    while (n < steps.length && !S.done && guard++ < 120) {
      const a = toAction(M, S, steps[n]);
      if (!a) { n++; continue; }
      const sendFirst = a.sw != null && steps[n].type === 'move';
      S = step(M, S, a);
      if (!sendFirst) n++;
    }
    return S;
  }
  // grade each of your decisions vs the best one from that point (chess.com-style)
  function rate(req, steps, v, progress) {
    const M = build(req); markBench(M, req);
    let S = start(M, v || {});
    const out = []; let n = 0, guard = 0;
    const per = Math.max(250, Math.round((req.opts && req.opts.ms || 6000) / Math.max(4, steps.length * 2)));
    while (n < steps.length && !S.done && guard++ < 80) {
      const st = steps[n];
      const a = toAction(M, S, st);
      if (!a) { out.push({n, skip: true, mine: st}); n++; continue; }
      const multi = S.need || S.free || a.sw == null || st.type === 'switch';
      const bestHere = solve(M, S, {ms: per, widths: [10, 24]});
      const S2 = step(M, S, a);
      const after = S2.done ? {best: {c: cost(M, S2)}} : solve(M, S2, {ms: per, widths: [10, 24]});
      // your own way of carrying on counts too, so a quick search can't make your plan look worse than it is
      const sendFirst = a.sw != null && st.type === 'move' && (S.need || S.free || a.sw !== S.a);
      const own = cost(M, follow(M, S2, steps, sendFirst ? n : n + 1));
      const vMine = Math.min(after.best ? after.best.c : cost(M, S2), own);
      const vBest = Math.min(bestHere.best ? bestHere.best.c : cost(M, S), vMine);
      const delta = Math.max(0, vMine - vBest) / M.Wlow;
      const bestA = bestHere.best && bestHere.best.path[0];
      const same = bestA && ((bestA.sw != null && bestA.sw === a.sw) || (bestA.mv != null && bestA.mv === a.mv));
      out.push({n, delta: Math.round(delta * 1000) / 1000, grade: same ? {k: 'best', n: 'Best'} : grade(delta), best: bestA ? describe(M, bestA, S) : null, mine: describe(M, a, S)});
      // a send isn't the whole step: the move after it belongs to the same plan step
      if (a.sw != null && st.type === 'move' && (S.need || S.free || a.sw !== S.a)) { S = S2; if (progress) progress({p: (n + 0.5) / steps.length}); continue; }
      S = S2; n++; if (progress) progress({p: n / steps.length});
      if (!multi) {}
    }
    const graded = out.filter(o => !o.skip);
    const acc = graded.length ? Math.round(graded.reduce((s2, o) => s2 + Math.max(0, 100 - 660 * o.delta), 0) / graded.length) : null;
    return {steps: out, accuracy: acc, end: {sac: S.acc.sac, risk: S.acc.risk, pAny: 1 - (S.acc.surv == null ? 1 : S.acc.surv), done: S.done}};
  }
  // every option at one point of a plan, ranked
  function alts(req, path, at, v, progress) {
    const M = build(req); markBench(M, req);
    let S = start(M, v || {});
    for (let n = 0; n < at && n < path.length; n++) S = step(M, S, path[n]);
    const acts = actions(M, S);
    const per = Math.max(250, Math.round((req.opts && req.opts.ms || 5000) / Math.max(1, acts.length)));
    // the plan's own line from here is a known result for its own action
    let E2 = S; for (let n = at; n < path.length; n++) E2 = step(M, E2, path[n]);
    const planEnd = cost(M, E2), planA = path[at];
    const res = acts.map((a, x) => {
      const S2 = step(M, S, a);
      const r = S2.done ? {best: {c: cost(M, S2)}} : solve(M, S2, {ms: per, widths: [10, 24, 60]});
      if (progress) progress({p: (x + 1) / acts.length});
      const T = {lines: [], risks: []}; step(M, S, a, T);
      const now = T.risks.filter(r2 => r2.kind !== 'brk').reduce((s2, r2) => s2 + r2.p, 0);
      let val = r.best ? r.best.c : 99;
      if (planA && ((planA.sw != null && planA.sw === a.sw) || (planA.mv != null && planA.mv === a.mv))) val = Math.min(val, planEnd);
      return {a, d: describe(M, a, S), v: val, now, mine: !!(planA && ((planA.sw != null && planA.sw === a.sw) || (planA.mv != null && planA.mv === a.mv))), lines: T.lines.map(l => l.txt)};
    }).sort((x, y) => x.v - y.v);
    const b = res.length ? res[0].v : 0;
    return res.map(o => Object.assign(o, {delta: Math.round((o.v - b) / M.Wlow * 1000) / 1000, grade: grade((o.v - b) / M.Wlow)}));
  }
  function markBench(M, req) { if (req.picked) M.team.forEach(m => { m.bench = !req.picked.includes(m.k); }); }
  // best six from a big box: cover every one of their mons with a cheap answer and a backup
  function pickTeam(M, ms) {
    const S0 = start(M, {});
    const n = M.team.length, J = M.foes.length;
    const full = M.team.map((m, x) => maxHPAt(M, x, S0.lv[x]));
    const C = M.team.map((m, x) => M.foes.map((f, j) => duel(M, S0, x, j, full[x], M.fmx[j]).c));
    const score = team => { let s2 = 0; for (let j = 0; j < J; j++) { const v = team.map(x => C[x][j]).sort((a, b) => a - b); s2 += (v[0] == null ? 5 : v[0]) + 0.35 * (v[1] == null ? 3 : v[1]); } return s2; };
    const team = [];
    while (team.length < Math.min(6, n)) {
      let pick = -1, bestS = Infinity;
      for (let x = 0; x < n; x++) { if (team.includes(x)) continue; const sc = score(team.concat(x)) - 0.00001 * full[x]; if (sc < bestS) { bestS = sc; pick = x; } }
      if (pick < 0) break; team.push(pick);
    }
    return team;
  }

  const API = {build, start, step, actions, solve, replay, cost, run, rate, alts, summarise, variants, grade, aiDist, aiPair, matchup, E};
  root.EKSolve = API;
  // web worker entry
  if (typeof WorkerGlobalScope !== 'undefined' && typeof importScripts === 'function') {
    self.onmessage = ev => {
      const q = ev.data || {};
      try {
        if (q.kind === 'run') self.postMessage({id: q.id, done: true, res: run(q.req, p => self.postMessage({id: q.id, progress: p}))});
        else if (q.kind === 'rate') self.postMessage({id: q.id, done: true, res: rate(q.req, q.steps, q.v, p => self.postMessage({id: q.id, progress: p}))});
        else if (q.kind === 'alts') self.postMessage({id: q.id, done: true, res: alts(q.req, q.path, q.at, q.v, p => self.postMessage({id: q.id, progress: p}))});
      } catch (e) { self.postMessage({id: q.id, done: true, error: String(e && e.stack || e)}); }
    };
  }
})(typeof self !== 'undefined' ? self : typeof window !== 'undefined' ? window : globalThis);
