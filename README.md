# PokeKoruCombat

An interactive combat game for Twitch streams.

## Korusest Combat · Twitch Channel Points

Redeem **Fight Koru Bot** to play solo, or **Challenge a Viewer** and enter the
other viewer's Twitch username. Both fighters start at **100 HP**. The game
automatically draws who starts, with an equal chance for either fighter.

| Command | Move | Description |
| --- | --- | --- |
| `!puños` | Puños | Reliable hit |
| `!patada` | Patada | Stronger, less consistent hit |
| `!arriesgado` | Ataque arriesgado | Weak or devastating hit |
| `!magia` | Magia | Can miss and can independently heal 18 HP, up to 100 |
| `!bloqueo` | Bloqueo | During Koru Bot's 8-second windup, cuts the charged hit to 25% damage and adds 15 damage to your next successful attack |

Each attack rolls a base power. The game scales it by
`sqrt((attacker level + 12) / (defender level + 12)) × (1 + 0.002 × (attacker level - 1))`,
limits that multiplier to 0.75–1.35, and rounds to whole HP. `!punos` also works, as do
the previous attack commands. Koru Bot chooses its own moves. Chat reports the remaining HP
and the next turn. The overlay uses the bundled Pixelify Sans font and animates
the fighters when they attack, take damage, or heal.
One fight uses the overlay at a time. Completed fights use the redemption and record the outcome.
Wins award XP. Busy redemptions and fights idle for 60 seconds are canceled to refund the points.

### Try it locally

With Node.js 22 or later, run `node solo.js --demo`. Open the URL printed by the
launcher and type `redeem` in the terminal. When the game says it's
your turn, try `!puños`, `!patada`, `!arriesgado`, or `!magia`.
Koru Bot always charges on its first turn in the demo. If you go first, land an
attack to get to the windup. Type `!bloqueo` when prompted, then use `!punos`
on your next turn to see the counter and its big-hit effect. Click the overlay
once to enable sound in a regular browser.
For a viewer duel demo, type `redeem rival` and wait for the draw.
Prefix the other fighter's moves with `rival `.
The demo needs no npm install or Twitch account and saves to a separate file from live play.

### Connect your Twitch channel

1. Use a broadcaster account that can create Channel Points rewards. Register a
   [Twitch developer application](https://dev.twitch.tv/docs/authentication/register-app/)
   with the OAuth redirect `http://localhost:3000` and configure the
   [Twitch CLI](https://dev.twitch.tv/docs/cli/configure-command/) for that app.
2. Run `twitch token -u -s "channel:manage:redemptions user:read:chat user:write:chat"`.
   Sign in as the broadcaster. Put the returned **User Access Token** in the
   project's local `.env` as `TWITCH_ACCESS_TOKEN=your_token`.
   The launcher currently uses this token directly. Generate a fresh token with the
   same Twitch app and restart when it expires.
3. Run `node solo.js --create-reward 100` once, changing 100 to your preferred cost.
   Copy the printed `TWITCH_REWARD_ID=...` line into `.env`. Twitch requires
   the same app to create and fulfill this reward. Leave its request queue enabled
   and use the reward only for this game.
   To enable viewer duels, also run `node solo.js --create-viewer-reward 100` and
   copy the printed `TWITCH_VIEWER_REWARD_ID=...` into `.env`. This second
   reward asks the redeemer for their opponent's username. For an existing bot
   reward with outdated instructions, update its Twitch description to say
   the game draws who starts automatically.
4. Run `node solo.js`. Add `http://127.0.0.1:5000` as an OBS Browser Source
   and set its Width and Height to the space you want the game to fill.
   The fighters sit side by side in landscape and stack in portrait.
   The launcher supports a different `PORT` if needed.
   Game messages appear under the broadcaster's Twitch account.
5. Test one redemption from a viewer account before the stream. Pause the reward
   in Twitch while the game is offline. If Twitch rejects an automatic fulfillment
   or refund, use the redemption ID printed in the terminal to review the request
   in Twitch's reward queue.

Use one solo launcher per channel. Live progress uses the original
`public/data/players.json` format. Stop the legacy duel server before launching
solo mode so the two processes do not share a port or write the same player file.
## Project wiki

See the [project wiki](https://github.com/g5fighter/PokeKoruCombat/wiki) for installation, configuration, and usage details.

## Game preview

![PokeKoruCombat gameplay preview](https://user-images.githubusercontent.com/12586810/133242667-d3d1a401-fc97-4bf4-9330-ea3fe75e70d1.png)

## Development status

The project is in active development. See the [Trello board](https://trello.com/b/38kVjFYo) for progress and planned work.
