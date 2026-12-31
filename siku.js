'use strict';
// Siku ("eat pairs"): match the open card by number, then throw one card. First empty hand wins.
const { shuffledDeck, rank } = require('./game');

const SIKU = {
  matchSeconds: 12,
  throwSeconds: 20,
  loserPays: 20, // each loser pays the winner
};

class Siku {
  // starter: the dealer (last winner), who gets 6 cards instead of 5
  constructor(n, randomInt, { starter = null } = {}) {
    this.n = n;
    this.deck = shuffledDeck(randomInt);
    this.dealer = starter === null ? randomInt(n) : starter;
    this.pairs = Array.from({ length: n }, () => []);
    this.hands = Array.from({ length: n }, (_, i) =>
      this.deck.splice(-(i === this.dealer ? 6 : 5)).sort((a, b) => a - b));
    this.hands.forEach((h, i) => this.layPairs(i, h));
    this.open = null;   // the card that can be eaten now
    this.openBy = -1;   // seat that threw it, -1 = flipped from the deck
    this.pile = [];     // cards nobody ate: { c, by }, visible to everyone
    this.from = (this.dealer + 1) % n; // who may answer first
    this.turn = null;
    this.stage = 0;
    this.over = false;
    this.finished = [];
    this.deltas = null;
    this.go('deal', 2);
  }

  // Three of a kind lays one pair and keeps the third card; four of a kind lays two pairs.
  layPairs(seat, h) {
    for (let i = 0; i < h.length - 1;) {
      if (rank(h[i]) === rank(h[i + 1])) this.pairs[seat].push(h.splice(i, 2)); else i++;
    }
  }

  go(step, seconds, turn = null) {
    this.step = step;
    this.seconds = seconds;
    this.turn = turn;
    this.stage++;
  }
  waiting(seat) { return !this.over && seat === this.turn; }
  count(seat) { return this.hands[seat].length; }
  fits(seat) { return this.hands[seat].find((c) => rank(c) === rank(this.open)); }

  flip() {
    if (this.open !== null) this.pile.push({ c: this.open, by: this.openBy });
    this.open = null;
    if (!this.deck.length) { this.end(null); return; }
    this.open = this.deck.pop();
    this.openBy = -1;
    this.look();
  }

  // The first person around the table with the same number has to eat it.
  look() {
    for (let i = 0; i < this.n; i++) {
      const s = (this.from + i) % this.n;
      if (this.fits(s) !== undefined) { this.go('match', SIKU.matchSeconds, s); return; }
    }
    this.go('none', 1.6);
  }

  move(seat, m) {
    if (!this.waiting(seat)) return 'not_your_turn';
    const h = this.hands[seat];
    if (m.t !== 'card' || !h.includes(m.card)) return 'invalid';
    if (this.step === 'match') {
      if (rank(m.card) !== rank(this.open)) return 'no_match';
      h.splice(h.indexOf(m.card), 1);
      this.pairs[seat].push([this.open, m.card]);
      this.open = null;
      if (!h.length) this.end(seat); else this.go('throw', SIKU.throwSeconds, seat);
      return null;
    }
    h.splice(h.indexOf(m.card), 1);
    this.open = m.card;
    this.openBy = seat;
    if (!h.length) { this.end(seat); return null; }
    this.from = (seat + 1) % this.n;
    this.go('look', 1.1);
    return null;
  }

  // Runs when time is up, and for the steps where nobody has to act.
  auto() {
    if (this.step === 'deal') {
      if (!this.hands[this.dealer].length) this.end(this.dealer); else this.flip(); // dealt three pairs: wins at once
    } else if (this.step === 'look') this.look();
    else if (this.step === 'none') this.flip();
    else this.move(this.turn, this.bot(this.turn));
  }

  end(w) {
    this.go('over', 1);
    this.over = true;
    this.deltas = Array(this.n).fill(0);
    if (w === null) return; // the deck ran out: nobody wins
    const rest = [...Array(this.n).keys()].filter((i) => i !== w).sort((a, b) => this.count(a) - this.count(b));
    this.finished = [w, ...rest];
    for (const i of rest) { this.deltas[i] = -SIKU.loserPays; this.deltas[w] += SIKU.loserPays; }
  }

  bot(seat) {
    if (this.step === 'match') return { t: 'card', card: this.fits(seat) };
    // Throw the number that has been seen most: it is the least likely to be eaten.
    const seen = [...this.pile.map((p) => p.c), ...this.pairs.flat(2)];
    const safe = (c) => seen.filter((x) => rank(x) === rank(c)).length;
    return { t: 'card', card: [...this.hands[seat]].sort((a, b) => safe(b) - safe(a))[0] };
  }
  idle(seat) { return this.bot(seat); } // played for someone who is away

  view(seat) {
    return {
      hand: seat >= 0 ? this.hands[seat] : [],
      pairs: this.pairs, open: this.open, openBy: this.openBy, pile: this.pile,
      step: this.step, deck: this.deck.length, dealer: this.dealer,
    };
  }
}

module.exports = { Siku, SIKU };
