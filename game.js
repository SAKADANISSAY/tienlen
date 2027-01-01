'use strict';
// Tien Len rules engine. No network code here.
// A card is a number 0-51: rank = floor(card / 4) (0 = "3" ... 11 = "A", 12 = "2"),
// suit = card % 4 (0 spade, 1 club, 2 diamond, 3 heart). A bigger number is a stronger card.

// ===== HOUSE RULES: change these to match your group =====
const RULES = {
  quadBeatsSingleTwo: true,      // four of a kind chops one 2
  consecutivePairsAllowed: true, // 4-4-5-5-6-6 may be played as a normal combination
  pairsRunBeatsSingleTwo: false, // ...and does it chop one 2?
  pureStraightNeedsPure: true,   // a one-suit straight ("police") is only beaten by a higher one-suit straight, of any suit
  winnerStartsNext: true,        // false: the lowest card always starts
  turnSeconds: 30,
};

const TWO = 12;
const rank = (c) => Math.floor(c / 4);
const asc = (a, b) => a - b;

function classify(cards) {
  const c = [...cards].sort(asc);
  const n = c.length;
  if (!n) return null;
  const r = c.map(rank);
  const high = c[n - 1];
  if (r.every((x) => x === r[0])) {
    return { type: ['single', 'pair', 'triple', 'quad'][n - 1], len: n, high };
  }
  if (r[n - 1] === TWO) return null; // 2s are never part of a run
  if (n >= 3 && r.every((x, i) => i === 0 || x === r[i - 1] + 1)) {
    return { type: 'straight', len: n, high, pure: c.every((x) => x % 4 === c[0] % 4) };
  }
  if (RULES.consecutivePairsAllowed && n >= 6 && n % 2 === 0 &&
      r.every((x, i) => x === r[0] + Math.floor(i / 2))) {
    return { type: 'pairs', len: n, high };
  }
  return null;
}

const needsPure = (play, last) => RULES.pureStraightNeedsPure && last.type === 'straight' && last.pure &&
  play.type === 'straight' && !play.pure;

function beats(play, last) {
  if (!last) return true;
  if (play.type === last.type && play.len === last.len) {
    if (needsPure(play, last)) return false;
    return play.high > last.high;
  }
  if (last.type === 'single' && rank(last.high) === TWO) {
    if (play.type === 'quad') return RULES.quadBeatsSingleTwo;
    if (play.type === 'pairs') return RULES.pairsRunBeatsSingleTwo;
  }
  return false;
}

function shuffledDeck(randomInt) {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = 51; i > 0; i--) {
    const j = randomInt(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

class Game {
  // starter: seat that leads, or null for "holder of the lowest card"
  constructor(playerCount, randomInt, starter = null) {
    const deck = shuffledDeck(randomInt);
    this.n = playerCount;
    this.hands = Array.from({ length: playerCount }, (_, i) =>
      deck.slice(i * 13, i * 13 + 13).sort(asc));
    this.mustInclude = null;
    if (starter === null) {
      this.mustInclude = Math.min(...this.hands.map((h) => h[0]));
      starter = this.hands.findIndex((h) => h[0] === this.mustInclude);
    }
    this.turn = starter;
    this.last = null;    // combination to beat; null = free lead
    this.table = [];     // cards shown in the middle
    this.tableBy = null;
    this.passed = new Set();
    this.finished = [];  // seats in finishing order
    this.over = false;
    this.stage = 0;      // goes up with every move, restarts the turn timer
    this.seconds = RULES.turnSeconds;
  }

  // The five methods every game has, so rooms can run any of them.
  waiting(seat) { return !this.over && seat === this.turn; }
  count(seat) { return this.hands[seat].length; }
  move(seat, m) {
    const err = m.t === 'play' ? this.play(seat, m.cards) : m.t === 'pass' ? this.pass(seat) : 'invalid';
    if (!err) this.stage++;
    return err;
  }
  auto() { this.move(this.turn, this.last ? { t: 'pass' } : { t: 'play', cards: [this.hands[this.turn][0]] }); }
  idle(seat) { return this.bot(seat); } // played for someone who is away
  bot(seat) {
    const cards = this.botMove(seat);
    return cards ? { t: 'play', cards } : { t: 'pass' };
  }
  view(seat) {
    return {
      hand: seat >= 0 ? this.hands[seat] : [], free: !this.last,
      mustInclude: seat >= 0 ? this.mustInclude : null,
      table: this.table, tableBy: this.tableBy, passed: [...this.passed],
    };
  }

  // Both return null when fine, or an error code.
  play(seat, cards) {
    if (this.over || seat !== this.turn) return 'not_your_turn';
    const hand = this.hands[seat];
    if (!Array.isArray(cards) || !cards.length || new Set(cards).size !== cards.length ||
        !cards.every((c) => hand.includes(c))) return 'invalid';
    const combo = classify(cards);
    if (!combo) return 'invalid';
    if (this.mustInclude !== null && !cards.includes(this.mustInclude)) return 'must_lowest';
    if (!beats(combo, this.last)) return needsPure(combo, this.last || {}) ? 'need_pure' : 'too_low';

    this.mustInclude = null;
    this.hands[seat] = hand.filter((c) => !cards.includes(c));
    this.last = combo;
    this.table = [...cards].sort(asc);
    this.tableBy = seat;
    if (!this.hands[seat].length) {
      this.finished.push(seat);
      if (this.finished.length === this.n - 1) {
        this.finished.push(this.hands.findIndex((h) => h.length > 0));
        this.over = true;
        this.turn = null;
        return null;
      }
    }
    this.advance();
    return null;
  }

  pass(seat) {
    if (this.over || seat !== this.turn) return 'not_your_turn';
    if (!this.last) return 'must_lead';
    this.passed.add(seat);
    this.advance();
    return null;
  }

  advance() {
    for (let i = 1; i < this.n; i++) {
      const q = (this.turn + i) % this.n;
      if (q !== this.tableBy && this.hands[q].length && !this.passed.has(q)) {
        this.turn = q;
        return;
      }
    }
    // Nobody left to answer: the last player to play leads. If they went out, the next seat does.
    this.last = null;
    this.passed.clear();
    let q = this.tableBy;
    while (!this.hands[q].length) q = (q + 1) % this.n;
    this.turn = q;
  }

  // Used by computer players.
  legalMoves(seat) {
    const by = Array.from({ length: 13 }, () => []);
    for (const c of this.hands[seat]) by[rank(c)].push(c);
    const out = [];
    for (let r = 0; r < 13; r++) {
      const g = by[r];
      for (const c of g) out.push([c]);
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) out.push([g[i], g[j]]);
      if (g.length >= 3) out.push(g.slice(0, 3));
      if (g.length === 4) out.push([...g]);
      if (r === TWO) continue;
      const run = [];
      for (let e = r; e < TWO && by[e].length; e++) {
        if (run.length >= 2) for (const top of by[e]) out.push([...run, top]);
        run.push(by[e][0]);
      }
      // One-suit straights
      for (const first of g) {
        const same = [first];
        for (let c = first + 4; rank(c) < TWO && this.hands[seat].includes(c); c += 4) {
          same.push(c);
          if (same.length >= 3) out.push([...same]);
        }
      }
      const pairs = [];
      for (let e = r; e < TWO && by[e].length >= 2; e++) {
        if (pairs.length >= 4) {
          for (let k = 1; k < by[e].length; k++) out.push([...pairs, by[e][0], by[e][k]]);
        }
        pairs.push(by[e][0], by[e][1]);
      }
    }
    return out.filter((m) => {
      const combo = classify(m);
      return combo && beats(combo, this.last) &&
        (this.mustInclude === null || m.includes(this.mustInclude));
    });
  }

  botMove(seat) {
    const moves = this.legalMoves(seat);
    if (!moves.length) return null;
    const hand = this.hands[seat];
    const count = (c) => hand.filter((x) => rank(x) === rank(c)).length;
    if (!this.last) {
      // Lead: get rid of the lowest card with as many cards as possible.
      const low = moves.filter((m) => m.includes(hand[0]));
      return low.sort((a, b) => b.length - a.length || Math.max(...a) - Math.max(...b))[0];
    }
    // Follow: weakest answer, preferring not to split pairs and triples.
    const cost = (m) => {
      const split = m.length < 3 ? count(m[0]) - m.length : 0;
      const quad = m.length === 4 && rank(m[0]) === rank(m[3]) ? 20 : 0;
      return Math.max(...m) + split * 8 + quad;
    };
    return moves.sort((a, b) => cost(a) - cost(b))[0];
  }
}

module.exports = { Game, RULES, shuffledDeck, classify, beats, rank };
