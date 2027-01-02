# Lies & Lagers

A host-run bluffing party game for a group in one room: everyone gets a strange word, an odd question or a picture, writes a made-up answer that sounds true, and votes for the one they think is real.

- **Host:** open `host.html` on a laptop, then press **Open TV screen** and put that window on the TV.
- **Players:** scan the QR code on the TV with a phone camera and type your name.

Prompts come mostly from Wikipedia and Wiktionary, plus a few old books and lists; the deck file links each one to its source. Pictures come from Wikipedia and Wikimedia Commons; each picture's credit and licence is shown at the reveal.

## How it's put together

Plain HTML, CSS and JavaScript modules: no framework, and nothing to build or install. The host's browser runs the game, the phones connect straight to it with [PeerJS](https://peerjs.com), and the TV window listens to the host's window on the same computer.

| File | What it does |
|---|---|
| `index.html`, `js/player.js` | A player's phone |
| `host.html`, `js/host.js`, `js/host-screens.js` | The host's laptop: `host.js` does what the buttons say, `host-screens.js` has the pages |
| `tv.html`, `js/tv.js` | The TV |
| `js/game.js` | The game itself: rounds, rules and points |
| `js/answers.js` | The answer boxes (pictures have two, like a saint's name and what they're the patron saint of), and how answers read afterwards |
| `js/deck.js`, `deck/deck.json` | The prompts, and dealing them at random |
| `js/net.js` | Connecting the host, the phones and the TV |
| `js/wiki.js`, `js/covers.js` | For prompts the host makes up: searching Wikipedia, and covering part of a picture |
| `js/common.js`, `css/app.css` | Shared helpers, and the look |

To try it on one computer, run `python3 -m http.server` in this folder and open `http://localhost:8000/host.html?net=local`. The TV and the phones are then tabs in the same browser. Add `&rounds=2` for a short game.
