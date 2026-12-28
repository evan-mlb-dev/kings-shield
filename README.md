# King's Shield

[![Version](https://img.shields.io/github/package-json/v/evan-mlb-dev/kings-shield?label=version&color=8774f5)](CHANGELOG.md)
[![Deploy](https://github.com/evan-mlb-dev/kings-shield/actions/workflows/deploy.yml/badge.svg)](https://github.com/evan-mlb-dev/kings-shield/actions/workflows/deploy.yml)

![King's Shield: team builder, save editor and Dex](public/link-preview.png)

A team builder, save editor and Dex for **Pokémon Elite Redux**, **Pokémon Radical Red**, **Pokémon Unbound**, **Pokémon Renegade Platinum**, **Pokémon Run & Bun**, **Pokémon Emerald Kaizo**, **Pokémon Emerald Imperium**, **Pokémon Emerald Seaglass** and **Pokémon SoulGold** (Nuzlocke friendly). Load your `.sav` file, build a team from your party and PC, check its type coverage and edit your Pokémon.

**Live site:** https://evan-mlb-dev.github.io/kings-shield/

Works on desktop and on phones, with nothing to install.

## Features

### Every game

- **Save file loading**: reads the party and the PC boxes, and works out the levels of the Pokémon in the PC.
- **Team builder**: drag & drop between the team and the PC, lock team members, set fainted Pokémon aside.
- **PC filters**: search, type, "effective vs" a type (with match-up badges), sort by base stats or Smogon tier.
- **Coverage**: defensive and offensive tables, critical weaknesses, well resisted types and 0–100 team scores.
- **Save Editor**: change the level, nature, ability, item, moves, EVs, IVs and shininess of your Pokémon, then download the edited save. The moves can be searched and filtered by type, category or effect. Always keep a copy of your original save. An optional **Unrestricted** mode gives any move, adds any Pokémon and, in Elite Redux and Renegade Platinum, gives almost any ability.
- **Builds**: the builds of the players and the recommended ones, to filter, vote for and load into your save. Share yours, with or without an account.
- **Dex**: every Pokémon of the game of the loaded save, with its stats, match-ups, forms, evolutions, abilities and moves. Search by name, number, type, ability or move. What you caught stands out; the Captures list sorts it by area, ticks the areas done in a Nuzlocke, and gives the wild Pokémon of every place, with their levels and chances. Randomized runs too: worked out from the save for Radical Red, Unbound, Elite Redux and Emerald Imperium, read from your own ROM (in the browser, never sent) for Renegade Platinum, Run & Bun, Emerald Kaizo, Emerald Seaglass and SoulGold.
- **Calc**: the damage of your team and PC against every trainer of the game, both ways, with the rules of each hack (abilities, innates, items, weather, hazards, screens…). Battle Readiness shows your six against the whole team of the trainer at a glance.
- **Type chart**: interactive 18×18 chart with the strengths and weaknesses of each type.
- **Soul Link**: connect with another player (peer to peer, room code), see your linked Pokémon (same met location, or linked by hand) and run a turn-based champ select that fills both teams pair by pair.
- **History**: in the Soul Link tab, the finished runs, each with its deaths on a timeline and both players' body counts.

### Elite Redux

Made for versions 2.65.5.2b and 2.65 final. The site tells them apart from the save and loads the data of the right one.

- **Innates** everywhere, with the level that unlocks each of them.
- **Locations**: the wild, gift and static Pokémon of each place, in the order of a run, with their levels and chances. The type, ability and move filters help to plan a monotype run.
- **Recommended builds** (beta) for every Pokémon, and the best items for each.
- **Random runs**: the random moves, types, abilities and innates of your Pokémon are worked out like the game does.
- **Soul Link draft** (Radical Red, Elite Redux): two players pick their starters in turn, then each gets a save to start the run.

### Privacy

Everything runs in the browser: your save and runs are stored in `localStorage` and are never uploaded. Only what you share goes to a database ([Neon](https://neon.tech/)): the builds you post, with your nickname, your votes, and the feedback you send (its category and text alone, anonymous). An account, which is optional, also keeps your builds there, and your name, email and picture if you sign in with Google. With Soul Link, the public PeerJS server only introduces the two browsers; your Pokémon then go straight to the other player. [GoatCounter](https://www.goatcounter.com/) counts the page views and a few actions, such as a save being loaded, never what the save holds.

## Getting started

Requirements: Node.js 22+ and npm.

```bash
npm install
npm start
```

Then open http://localhost:4200/.

| Command         | Description                                     |
| --------------- | ----------------------------------------------- |
| `npm start`     | Development server with live reload             |
| `npm run build` | Production build in `dist/kings-shield/browser` |
| `npm test`      | Unit tests                                      |

## Data

The Pokémon data lives in `src/app/data/`. Scripts to refresh it:

| Script                                                            | Output                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node src/app/data/build-pokemon-db.mjs <rawDir>`                 | Species, moves, abilities, items, natures and types from the Radical Red dex export                                                                                                                                                     |
| `node src/app/data/fetch-growth-rates.mjs`                        | `growth-rates.json`: experience curves (used to compute PC levels)                                                                                                                                                                      |
| `node src/app/data/build-radical-red-species.mjs <rom.gba>`       | `radical-red/growth-rates.json`, `ability-names.json`: experience curves and ability names of Radical Red, read from the ROM                                                                                                            |
| `node src/app/data/fetch-smogon-data.mjs`                         | `smogon.json`: Smogon tiers and dex links                                                                                                                                                                                               |
| `node src/app/data/fetch-evolutions.mjs`                          | `evolutions.json`: evolutions of every species (Save Editor)                                                                                                                                                                            |
| `node src/app/data/fetch-shiny-sprites.mjs`                       | `public/images/pokemon/shiny/`: shiny front sprites                                                                                                                                                                                     |
| `node src/app/data/fetch-learnsets.mjs`                           | `learnsets.json`: level-up moves, TMs and move tutors (with where and when they are reached) of every species (Save Editor)                                                                                                             |
| `node src/app/data/fetch-move-descriptions.mjs`                   | Move descriptions from Smogon in `moves.json` (run after `build-pokemon-db.mjs`)                                                                                                                                                        |
| `node src/app/data/build-unbound-data.mjs`                        | `unbound/game-data.json`: Pokémon Unbound species, moves, abilities, items, learnsets and evolutions (loaded only for Unbound saves)                                                                                                    |
| `node src/app/data/build-elite-redux-data.mjs`                    | `elite-redux/game-data.json` and the sprites only Elite Redux has (loaded only for Elite Redux saves)                                                                                                                                   |
| `node src/app/data/build-run-and-bun-data.mjs <rom.gba>`          | `run-and-bun/game-data.json`, read from your own ROM of Run & Bun 1.07 (loaded only for Run & Bun saves)                                                                                                                                |
| `node src/app/data/build-emerald-kaizo-data.mjs <rom.gba>`        | `emerald-kaizo/game-data.json` and `trainers.json`, read from your own ROM of Emerald Kaizo (loaded only for its saves)                                                                                                                 |
| `node src/app/data/build-emerald-imperium-data.mjs <rom.gba>`     | `emerald-imperium/game-data.json`, `trainers.json` and `random-species.json`, read from your own ROM of Emerald Imperium 1.3.1 (loaded only for its saves)                                                                              |
| `node src/app/data/build-emerald-seaglass-data.mjs <rom.gba>`     | `emerald-seaglass/game-data.json` and `trainers.json`, read from your own ROM of Emerald Seaglass 3.0 (loaded only for its saves)                                                                                                       |
| `node src/app/data/build-soul-gold-data.mjs <rom.gba>`            | `soul-gold/game-data.json`, `megas.json`, `trainers.json` and `trainers-hard.json`, read from your own ROM of SoulGold 1.2.1 (loaded only for its saves)                                                                                |
| `node src/app/data/build-renegade-platinum-data.mjs <rom.nds>`    | `renegade-platinum/game-data.json`, read from your own ROM of the hack, not randomized (loaded only for Renegade Platinum saves)                                                                                                        |
| `node src/app/data/build-renegade-platinum-complete.mjs <decomp>` | `renegade-platinum/complete.json` (what the Complete version changes) and `trainers-complete.json`, from the sources of renegade-platinum-decomp                                                                                        |
| `node src/app/data/build-encounters.mjs <game> <rom>`             | `<game>/encounters.json`: the wild Pokémon of each place, read from your own ROM (`radical-red`, `unbound`, `renegade-platinum`, `run-and-bun`, `emerald-kaizo`, `emerald-imperium`, `emerald-seaglass` or `soul-gold`, not randomized) |
| `node src/app/data/build-random-species.mjs <rom>`                | `radical-red/random-species.json`: what Radical Red's own randomizer draws from, read from your own ROM                                                                                                                                 |
| `node src/app/data/fetch-move-targets.mjs`                        | Spread moves (everyone / both foes) and priorities in `moves.json` (run after `build-pokemon-db.mjs`)                                                                                                                                   |
| `node src/app/data/build-<game>-trainers.mjs <rom>`               | `<game>/trainers*.json`: the teams of the trainers for the Calc, read from your own ROM (`radical-red`, `unbound` or `renegade-platinum`); those of the hacks of Emerald come with their game data                                      |
| `node src/app/data/build-elite-redux-trainers.mjs`                | `elite-redux/trainers-*.json` and `calc-data.json`: teams, moves and items for the Calc                                                                                                                                                 |
| `node src/app/data/fetch-trainer-sprites.mjs`                     | `public/images/trainers/`: the sprites of the trainer classes                                                                                                                                                                           |

## Versioning

The app follows [Semantic Versioning](https://semver.org/): **major** for breaking changes (old saves or runs no longer read), **minor** for new features, **patch** for fixes. The version lives in `package.json` and is shown in the header and the footer. Every release is listed in [CHANGELOG.md](CHANGELOG.md).

To release a version:

1. Bump the version without creating a commit: `npm version minor --no-git-tag-version` (or `patch` / `major`).
2. Move the changes into a new section of `CHANGELOG.md`.
3. Commit, then tag the release: `git tag v1.3.0` and `git push --tags`.

## Deployment

Every push to `main` builds the app and publishes it on GitHub Pages (`.github/workflows/deploy.yml`).

## Credits

- Radical Red data and sprites: [Radical Red Pokédex](https://github.com/JwowSquared/Radical-Red-Pokedex)
- Random abilities and learnsets (in-game randomizer options, formulas and ROM tables): [sangvo1991's Radical Red Pokédex](https://github.com/sangvo1991/Radical-Red-Pokedex)
- Pokémon Elite Redux data and sprites: [ForwardFeed/ER-nextdex](https://github.com/ForwardFeed/ER-nextdex) (GPL-3.0) and [er-config](https://github.com/mattfleu99/er-config) (forms, bag pockets); rare shiny palettes and item icons from [eliteredux-source](https://github.com/uepoch/eliteredux-source)
- Pokémon Unbound data: [Skeli789/Dynamic-Pokemon-Expansion](https://github.com/Skeli789/Dynamic-Pokemon-Expansion/tree/Unbound) (Unbound branch, WTFPL) and [Skeli789/Complete-Fire-Red-Upgrade](https://github.com/Skeli789/Complete-Fire-Red-Upgrade) (move stats, move and ability names); place names from [ydarissep/Unbound-Pokedex](https://github.com/ydarissep/Unbound-Pokedex)
- Pokémon Renegade Platinum by Drayano: species, moves, learnsets and evolutions read from the hack (1.2.0 Classic). The Complete version (1.3.0) comes from [renegade-platinum-decomp](https://github.com/Scrapper38-alt/renegade-platinum-decomp)
- Pokémon Run & Bun by dekzeh: species, moves, learnsets, evolutions and wild Pokémon read from the hack
- Pokémon Emerald Kaizo by SinisterHoodedFigure: species, moves, learnsets, evolutions, wild Pokémon and trainers read from the hack (version of March 2020). The order of the trainers is that of Elite Redux, made on the same map
- Pokémon Emerald Imperium by iriv24: species, moves, learnsets, evolutions, wild Pokémon, trainers and randomizer read from the hack (1.3.1)
- Pokémon Emerald Seaglass by Nemo622: species, moves, learnsets, evolutions, wild Pokémon and trainers read from the hack (3.0)
- Pokémon SoulGold by RahTak: species, moves, learnsets, evolutions, wild Pokémon, trainers and Mega Stones read from the hack (1.2.1)
- Damage calc: the engine of [smogon/damage-calc](https://github.com/smogon/damage-calc) (MIT), with the rules of each hack. Run & Bun: rules and trainer order of [dekzeh's calc](https://github.com/dekzeh/calc) (MIT). Radical Red: [cedricharb/RRCalc](https://github.com/cedricharb/RRCalc) (MIT). Unbound: Complete-Fire-Red-Upgrade, the Unbound calc by SkiDY and Owakeningowl, and hzla's calc for the main battles. Renegade Platinum: trainer order of hzla's calc. Elite Redux: own engine written from eliteredux-source and er-config. The trainers are read from the hacks, those of Elite Redux from ER-nextdex
- The Run & Bun documentation ("Changements de mécaniques"): its level caps and the boss that raises each one
- Smogon tiers, the trainer sprites and some others: [Pokémon Showdown](https://play.pokemonshowdown.com/)
- Smogon analyses (dex links to the highest tier): [data.pkmn.cc](https://data.pkmn.cc/)
- Item sprites and growth rates: [PokeAPI](https://pokeapi.co/)
- Type icons: [partywhale/pokemon-type-icons](https://github.com/partywhale/pokemon-type-icons) (MIT)

Pokémon and all related names and images are © Nintendo, Game Freak and The Pokémon Company. This is an unofficial fan project, not affiliated with or endorsed by them.
