# ទៀនឡេន: Khmer party games for Telegram

Six games in one room, opened inside Telegram: ទៀនឡេន (4 players), កាតេ (6), ស៊ីគូ (6), ស៊ីគូខ្មែរ (6), ប៉ក់ក្តាំង (8) and ខ្លាឃ្លោក (8).

## Try it on your PC first

1. Install Node.js 20 or newer from nodejs.org.
2. Open PowerShell in this folder and run:

   ```powershell
   npm install
   $env:DEV="1"; npm start
   ```

3. Open `http://localhost:3000/?name=Sakada`, create a room and add computer players.

`DEV=1` skips the Telegram login, so never set it on the online server.

## Put it online

### 1. Create the bot
In Telegram, open @BotFather, send `/newbot` and follow the steps. It gives you a **token**.
Keep it secret: anyone who has it controls your bot.

### 2. Upload the code
Create a GitHub repository and upload everything in this folder except `node_modules`.
Keep `index.html` inside the `public` folder.

### 3. Start the server
On render.com, sign in with GitHub, choose **New > Blueprint** and pick the repository.
When it asks for `BOT_TOKEN`, paste your token. When it finishes you get an address like
`https://tienlen-xxxx.onrender.com`.

### 4. Connect Telegram to the server
In @BotFather: `/mybots` > your bot > **Bot Settings** > **Configure Mini App** >
**Enable Mini App**, then send the address from step 3.

### 5. Play
Add the bot to your group and send `/play`. Everyone taps the button to join the same room.

## Good to know

- The free server sleeps after 15 minutes without use and takes about a minute to wake up.
  If `/play` gets no answer at once, wait a minute.
- Rooms and win counts are kept in memory, so they reset when the server sleeps or restarts.
- On another host, set `BOT_TOKEN` and `PUBLIC_URL` (the https address). Run only one copy of the server.

## Viewers, the waiting line and comments

- When the table is full or a game is running, new people watch and wait in line (up to 10).
- Viewers see the table and card counts, never anyone's hand.
- Nobody in line gets a seat until the host taps **អនុញ្ញាត** in the room or on the results screen.
- An allowed person takes a free seat, then a computer player's seat. If four people are playing,
  whoever finished last goes to the line. The host is never moved.
- The room creator is the host. If they leave, the next player becomes host.
- Players and viewers can comment. The last 40 comments are kept while the room is open.

## Opening and closing rooms

- Each group has one open room. Sending `/play` again gives a new button to the same room.
- Close it with `/close` in the group, or **បិទបន្ទប់** in the room. Only the host or the person who
  sent `/play` can close a room while people are in it.
- A room also closes by itself about 10 minutes after everyone leaves.

## Slow or missing players

- After 2 missed turns in a row a player is marked 💤 and the computer plays for them right away, so nobody waits.
  In ប៉ក់ក្តាំង and ខ្លាឃ្លោក they sit out without losing points. One tap brings them back.
- The host can remove anyone: tap their picture, or ✕ in the room. During a round the computer finishes their hand.
  A removed person can only sit down again if the host allows it.
- If the host is away, the next active player hosts until they return.

## Profiles

Photo and name come from Telegram (the photo only if the person's privacy settings allow it).
Total games and wins are saved in each player's own Telegram, so they survive server restarts.

## Themes

Each player picks a background in their profile. Only they see it, and it is saved for next time.
The pictures are `public/theme-*.svg`, original drawings you can open in Illustrator or Figma.
To add one: put an SVG, PNG, JPG or WebP in `public`, copy a `[data-theme=...]` line at the top of
`index.html`, and add its name to `THEMES` in the same file.

## The other games

All points are free and only for fun. Everyone starts with 1000 in each room and gets 500 more after running out.
In ប៉ក់ក្តាំង and ខ្លាឃ្លោក the host chooses the banker before the game: **មេថេរ** (the
room's host is always banker), **មេប្តូរវេន** (a new banker each round) or the computer, and new rounds start
by themselves until the host taps **ឈប់**. After 3 rounds without anyone playing, the room goes back to the lobby.

**កាតេ** (`kate.js`): 6 cards, 2 lowest, A highest. Rounds 1-4: beat the card with a higher one of the same suit, or
throw a card face down. No round won in the first four means you are out. Round 5: the leader's card is open, the others
play face down, then all are shown. The winner's last card leads round 6, and whoever wins it wins the game.
Losers pay 20, knocked-out players pay 40.

**ស៊ីគូ** (`sikuthai.js`, the Thai style, ผสมสิบ): 5 cards each. On your turn take the top card of the deck or the card the
previous player just threw, then throw one card. A pair adds up to 10 (A+9, 2+8, 3+7, 4+6, 5+5) or is two equal 10, J, Q or K.
First to hold three pairs wins 20 from each player. When the deck runs out, the older thrown cards are
shuffled into a new deck. No jokers or wild cards.

**ស៊ីគូខ្មែរ** (`siku.js`): the dealer (last winner) gets 6 cards, the others 5. Pairs go down first. A card is flipped from the
deck, and the first person around the table with the same number must eat it, then throws one card. Cards nobody eats stay
on the table for everyone to see, but only the newest open card can be eaten. First empty hand wins 20 from each player.
If the deck runs out, nobody wins and the same person deals again.

**ប៉ក់ក្តាំង** (`pok.js`): 2 cards, optional third. 8 or 9 with two cards is a pok.
Strength: pok 9, pok 8, three of a kind (x5), straight flush (x5), straight (x3), three of J Q K (x3), then points.
Two cards of one suit or a pair x2, three of one suit x3. Equal is a draw. The computer banker draws on 4 or less.

**ខ្លាឃ្លោក** (`klok.js`): bet on six pictures, three dice. One match pays 1x, two 2x, three 3x.
The drawings are `public/klok-*.svg`, made for this game. You can replace them with your own.

## Rules of ទៀនឡេន

- 3 is lowest and 2 is highest. Suits: spade < club < diamond < heart.
- Singles, pairs, triples, four of a kind, straights of 3+, and 3+ consecutive pairs. Any suits.
- 2s cannot be in a straight.
- A one-suit straight (សុទ្ធ, "ប៉ូលិស") can only be beaten by a higher one-suit straight of the same length, in any suit.
  Mixed straights are still allowed.
- Only four of a kind chops a single 2. Nothing chops a pair of 2s except a higher pair.
- If you pass, you are out until the round ends.
- Play continues to decide 1st to 4th place.
- First game: the lowest card starts and must be played. After that the winner starts.
- 30 seconds per turn. When time runs out you pass, or your lowest card is played if you lead.
- The number of cards other players have left is hidden.
- No instant wins, penalties or money.

Change the main options in `RULES` at the top of `game.js`, then run `npm test`.
All Khmer text is in `public/index.html`, plus the bot messages in `server.js`.
