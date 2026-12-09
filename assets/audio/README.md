# Audio assets

Sound files for the games. The list of what to source is [ASSETS.md](ASSETS.md); every file's source and licence goes in [CREDITS.md](CREDITS.md).

**Status: nothing loads these yet.** The games that make sound today (Apex Circuit, Contrail) synthesise it in code. The loader is a later step (see "How these will be played"), so dropping files in here changes nothing in the game until then.

## Where files go

```
assets/audio/
  shared/        used by any game through the kit
  brinkhold/
  swarmbreak/
    ui/          button and panel feedback
    sfx/         guns, impacts, work, events
    ambience/    quiet loops that sit under everything
    music/       tracks and stingers
```

The path and file name in ASSETS.md is the contract: `brinkhold/sfx/gun-howitzer` means `assets/audio/brinkhold/sfx/gun-howitzer.ogg` (or `.mp3` or `.wav`). Lower-case, hyphens, no spaces. Do not rename a file after it is listed without changing the list.

## File rules

| Rule | Why |
|---|---|
| Format `.ogg` (Vorbis), `.mp3` or `.wav`. Loops must be `.ogg` or `.wav`. | Chrome and Edge play all three. An `.mp3` loop often leaves a small gap at the join. |
| Short effects: mono, 44.1 kHz. Music and ambience: stereo is fine. | Mono halves the size and is all a game effect needs. |
| Trim silence off the start. Trim the tail where it has faded to nothing. | Silence at the start reads as lag, and every tail costs size and overlaps the next shot. |
| Peak no louder than -3 dB. Do not compress or normalise a quiet sound up to match a loud one. | Relative loudness is set in code, per game. |
| Size: effects 150 KB or less. Loops and ambience 1.5 MB or less. Music 3 MB or less. | The whole app is opened from a folder on a PC, and every file adds to its size. |
| A loop must join its own start with no click, gap or jump in volume. | It repeats for minutes. Test it by playing it on repeat. |
| No fade in or out on a loop. A stinger or jingle may fade out. | |
| No voice, speech or recognisable song. | Licensing, and it dates quickly. |

## Licences

Only use a sound you are allowed to ship inside the app. In order of preference:

1. **CC0 or public domain.** No credit needed. Kenney (kenney.nl) publishes CC0 sound packs; FreePD (freepd.com) is public-domain music; Freesound (freesound.org) and OpenGameArt (opengameart.org) let you filter by licence, so filter to CC0.
2. **CC BY.** Free to use if credited. Put the credit in CREDITS.md. Never take CC BY-NC (no commercial use, which can catch a company PC) or CC BY-ND (no changed versions, and trimming a file changes it).
3. **A royalty-free licence that allows use inside a product.** Sonniss's free GDC bundles and Pixabay's audio are examples. Read the licence page each time: terms change, and the terms of these sites were not checked when this was written. Check it also allows bundling the file in a product, not only streaming it.

Do not take sound from another game, a film, YouTube or a site that states no licence. Sound from an AI generator is fine only if the tool's terms allow commercial use; record the tool and terms in CREDITS.md.

For each file you add, add one row to [CREDITS.md](CREDITS.md): the file, where you got it (the page URL, not the home page), the author, and the licence. Keep the URL so the licence can be checked later.

## Checking progress

From the repository root:

```
node dev/audio-check.cjs
```

It reads ASSETS.md and reports what is missing, any file that breaks a rule above (a loop that is an `.mp3`, a file over its size budget), any file with no row in ASSETS.md, and any file with no row in CREDITS.md. It only reads files and changes nothing. Add `--missing` to list only the missing ones. It needs Node, which the machine you collect on may not have: if so, upload the files and ask Claude to run it, or just work down ASSETS.md.

## How these will be played

Two facts decide the design. Both were tested in Chromium on a `file://` page, the way the app is opened:

- An `<audio>` element loads a relative path to a `.wav`, `.mp3` or `.ogg` file without trouble.
- `fetch` and `XMLHttpRequest` of a local file are blocked, so Web Audio cannot load a file by itself. Audio embedded in a classic script as base64 can be decoded.

The plan is a small kit helper that plays by name, and a dev script that scans this folder and writes a manifest as a classic script (a page cannot list a folder). Music and ambience use `<audio>` elements. Short effects use whichever turns out better in a test: `<audio>` clones, or a generated base64 pack decoded with Web Audio, which gives faster starts and cheap pitch changes. A name with no file plays nothing, so the games keep working while the folder fills.
