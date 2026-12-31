'use strict';
// Siku, Thai style ("mixing tens"): hold 5 cards, take one, throw one. First to make three pairs wins.
// A pair adds up to 10 (A+9, 2+8, 3+7, 4+6, 5+5) or is two 10s, two Jacks, two Queens or two Kings.
const { shuffledDeck, rank } = require('./game');

const SIKU_THAI = {
  takeSeconds: 15,
  throwSeconds: 20,
  loserPays: 20, // each loser pays the winner
  maxShuffles: 3, // after this many reshuffles nobody wins
};

const value = (c) => { const r = rank(c); return r === 12 ? 2 : r === 11 ? 1 : r + 3; }; // 10 J Q K = 10 11 12 13
const isPair = (a, b) => (value(a) >= 10 ? value(a) === value(b) : value(a) + value(b) === 10);

// Splits a hand into pairs and single cards. Each number has only one partner, so taking pairs greedily is best.
function split(hand) {
  const loose = [], pairs = [];
  for (const c of [...hand].sort((a, b) => value(a) - value(b) || a - b)) {
    const i = loose.findIndex((x) => isPair(x, c));
    if (i >= 0) pairs.push([loose.splice(i, 1)[0], c]); else loose.push(c);
  }
  return { pairs, loose };
}

class SikuThai {
  // starter: the dealer (last winner) plays first
  constructor(n, randomInt, { starter = null } = {}) {
    this.n = n;
    this.randomInt = randomInt;
    this.deck = shuffledDeck(randomInt);
    this.shuffles = 0;
    this.dealer = starter === null ? randomInt(n) : starter;
    this.hands = Array.from({ length: n }, () => this.deck.splice(-5));
    this.open = null;  // the card thrown last: only the next player may take it
    this.openBy = -1;
    this.pile = [];    // older thrown cards { c, by }, visible to everyone
    this.taken = null; // { seat, card, from }: the card just taken
    this.stage = 0;
    this.over = false;
    this.finished = [];
    this.deltas = null;
    this.go('take', this.dealer);
  }

  go(step, turn) {
    this.step = step;
    this.turn = turn;
    this.seconds = step === 'take' ? SIKU_THAI.takeSeconds : SIKU_THAI.throwSeconds;
    this.stage++;
  }
  waiting(seat) { return !this.over && seat === this.turn; }
  count(seat) { return this.hands[seat].length; }

  move(seat, m) {
    if (!this.waiting(seat)) return 'not_your_turn';
    const h = this.hands[seat];
    if (this.step === 'take') {
      if (m.t !== 'take' || (m.from !== 'deck' && m.from !== 'last')) return 'invalid';
      if (m.from === 'last' && this.open === null) return 'invalid';
      let card;
      if (m.from === 'last') { card = this.open; this.open = null; } else card = this.deck.pop();
      h.push(card);
      this.taken = { seat, card, from: m.from };
      if (split(h).pairs.length === 3) this.end(seat); else this.go('throw', seat);
      return null;
    }
    if (m.t !== 'card' || !h.includes(m.card)) return 'invalid';
    h.splice(h.indexOf(m.card), 1);
    if (this.open !== null) this.pile.push({ c: this.open, by: this.openBy });
    this.open = m.card;
    this.openBy = seat;
    this.taken = null;
    if (!this.deck.length && !this.reshuffle()) this.end(null); else this.go('take', (seat + 1) % this.n);
    return null;
  }

  // The deck ran out: the older thrown cards become the new deck. The newest one stays open.
  reshuffle() {
    if (!this.pile.length || this.shuffles >= SIKU_THAI.maxShuffles) return false;
    const d = this.pile.map((p) => p.c);
    for (let i = d.length - 1; i > 0; i--) {
      const j = this.randomInt(i + 1);
      [d[i], d[j]] = [d[j], d[i]];
    }
    this.deck = d;
    this.pile = [];
    this.shuffles++;
    return true;
  }

  end(w) {
    this.over = true;
    this.turn = null;
    this.step = 'over';
    this.stage++;
    this.deltas = Array(this.n).fill(0);
    if (w === null) return; // nobody wins
    const rest = [...Array(this.n).keys()].filter((i) => i !== w)
      .sort((a, b) => split(this.hands[b]).pairs.length - split(this.hands[a]).pairs.length);
    this.finished = [w, ...rest];
    for (const i of rest) { this.deltas[i] = -SIKU_THAI.loserPays; this.deltas[w] += SIKU_THAI.loserPays; }
  }

  auto() { this.move(this.turn, this.step === 'take' ? { t: 'take', from: 'deck' } : this.bot(this.turn)); }
  bot(seat) {
    const { loose } = split(this.hands[seat]);
    if (this.step === 'take') {
      return { t: 'take', from: this.open !== null && loose.some((c) => isPair(c, this.open)) ? 'last' : 'deck' };
    }
    // Throw the single card whose partners are mostly gone already.
    const seen = this.pile.map((p) => p.c);
    const gone = (c) => seen.filter((x) => isPair(x, c)).length;
    // Among equals pick at random. Always throwing the lowest makes everyone hoard the same high cards.
    const best = Math.max(...loose.map(gone)), choices = loose.filter((c) => gone(c) === best);
    return { t: 'card', card: choices[this.randomInt(choices.length)] };
  }
  idle(seat) { return this.bot(seat); } // played for someone who is away

  view(seat) {
    const mine = seat >= 0 ? split(this.hands[seat]) : { pairs: [], loose: [] };
    return {
      hand: [...mine.pairs.flat(), ...mine.loose],
      myPairs: mine.pairs.length,
      open: this.open, openBy: this.openBy, pile: this.pile, step: this.step,
      deck: this.deck.length, dealer: this.dealer, shuffles: this.shuffles,
      // Everyone sees where a card came from; only the player sees a card from the deck.
      taken: this.taken && {
        ...this.taken, card: this.taken.from === 'last' || this.taken.seat === seat ? this.taken.card : null,
      },
      winPairs: this.over && this.finished.length ? split(this.hands[this.finished[0]]).pairs : null,
    };
  }
}

module.exports = { SikuThai, SIKU_THAI, isPair, split };
