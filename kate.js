'use strict';
// Kate (Catte): six cards each. Win a round in the first four to stay in; the last round decides the game.
// Same card numbers as game.js, but here 2 is the lowest and A the highest.
const { shuffledDeck } = require('./game');

const KATE = {
  seconds: 25,
  loserPays: 20,      // each loser pays the winner
  knockedOutPays: 40, // ...or this, if they won no round in the first four
};

const suit = (c) => c % 4;
const power = (c) => (Math.floor(c / 4) + 1) % 13; // "2" = 0 ... "A" = 12
const beatsCard = (a, b) => suit(a) === suit(b) && power(a) > power(b);

class Kate {
  constructor(n, randomInt, { starter = null } = {}) {
    const deck = shuffledDeck(randomInt);
    this.n = n;
    this.randomInt = randomInt;
    this.hands = Array.from({ length: n }, (_, i) =>
      deck.slice(i * 6, i * 6 + 6).sort((a, b) => suit(a) - suit(b) || power(a) - power(b)));
    this.round = 1;
    this.wins = Array(n).fill(0);
    this.out = new Set();
    this.turn = starter === null ? randomInt(n) : starter;
    this.plays = []; // { seat, card, up }
    this.best = null;
    this.last = null; // the round that just ended
    this.final = null;
    this.stage = 0;
    this.seconds = KATE.seconds;
    this.over = false;
    this.finished = [];
    this.deltas = null;
  }

  waiting(seat) { return !this.over && seat === this.turn; }
  count(seat) { return this.hands[seat].length; }

  move(seat, m) {
    if (!this.waiting(seat)) return 'not_your_turn';
    if (m.t !== 'card' || !this.hands[seat].includes(m.card)) return 'invalid';
    const leads = !this.plays.length;
    let up = leads;
    if (!leads && this.round <= 4 && m.up) {
      if (!beatsCard(m.card, this.best.card)) return 'too_low';
      up = true;
    }
    const play = { seat, card: m.card, up };
    this.hands[seat] = this.hands[seat].filter((c) => c !== m.card);
    this.plays.push(play);
    if (up) this.best = play;
    this.stage++;
    for (let i = 1; i < this.n; i++) {
      const q = (seat + i) % this.n;
      if (!this.out.has(q) && !this.plays.some((p) => p.seat === q)) { this.turn = q; return null; }
    }
    this.endRound();
    return null;
  }

  endRound() {
    if (this.round === 5) {
      // Everyone shows. The strongest card of the led suit wins, and that player's last card leads round 6.
      const strongest = (plays) => plays.reduce((a, b) => (beatsCard(b.card, a.card) ? b : a));
      const five = this.plays.map((p) => ({ ...p, up: true }));
      const w5 = strongest(five).seat;
      const order = [...five.slice(five.findIndex((p) => p.seat === w5)), ...five.slice(0, five.findIndex((p) => p.seat === w5))];
      const six = order.map((p) => ({ seat: p.seat, card: this.hands[p.seat][0], up: true }));
      this.final = { five, w5, six };
      this.wins[w5]++;
      this.plays = [];
      this.finish(strongest(six).seat);
      return;
    }
    const w = this.best.seat;
    this.wins[w]++;
    this.last = { plays: this.plays, winner: w, round: this.round };
    this.plays = [];
    this.best = null;
    this.turn = w;
    if (this.round === 4) {
      this.wins.forEach((x, i) => { if (!x) this.out.add(i); });
      if (this.out.size === this.n - 1) { this.finish(w); return; }
    }
    this.round++;
  }

  finish(w) {
    this.over = true;
    this.turn = null;
    const rest = [...Array(this.n).keys()].filter((i) => i !== w)
      .sort((a, b) => this.out.has(a) - this.out.has(b) || this.wins[b] - this.wins[a]);
    this.finished = [w, ...rest];
    this.deltas = Array(this.n).fill(0);
    for (const i of rest) {
      const pay = this.out.has(i) ? KATE.knockedOutPays : KATE.loserPays;
      this.deltas[i] -= pay;
      this.deltas[w] += pay;
    }
  }

  weakest(seat) { return [...this.hands[seat]].sort((a, b) => power(a) - power(b))[0]; }
  auto() { this.move(this.turn, { t: 'card', card: this.weakest(this.turn), up: false }); }

  idle(seat) { return this.bot(seat); } // played for someone who is away
  bot(seat) {
    const hand = [...this.hands[seat]].sort((a, b) => power(a) - power(b));
    const card = (c, up) => ({ t: 'card', card: c, up });
    if (!this.plays.length) {
      if (this.round >= 5) return card(hand[1], true);
      return card(this.wins[seat] ? hand[0] : hand[hand.length - 1], true);
    }
    const good = hand.filter((c) => beatsCard(c, this.best.card));
    if (this.round === 5) return card(good.length === 1 && good[0] === hand[0] ? good[0] : hand[0], false);
    if (good.length && (!this.wins[seat] || this.randomInt(4) === 0)) return card(good[0], true);
    return card(hand[0], false);
  }

  // Face-down cards stay secret, except your own.
  view(seat) {
    const show = (p) => ({ seat: p.seat, up: p.up, card: p.up || p.seat === seat ? p.card : null });
    return {
      hand: seat >= 0 ? this.hands[seat] : [],
      round: this.round,
      wins: this.wins,
      out: [...this.out],
      plays: this.plays.map(show),
      best: this.best && this.best.card,
      last: this.last && { ...this.last, plays: this.last.plays.map(show) },
      final: this.over ? this.final : null,
    };
  }
}

module.exports = { Kate, KATE, beatsCard, power };
