# Image assets

A place for picture files, laid out the same way as `assets/audio/`.

```
assets/images/
  shared/          used by any game
    icons/  ui/  backgrounds/
  brinkhold/
  swarmbreak/
    sprites/  backgrounds/  ui/
```

**Status: nothing loads these, and the existing games do not need them.** Today every game draws its art in code (canvas drawing, inline SVG or its own `cover.svg`). Putting a file here changes nothing. A game uses an image only after that game's own code is changed to load it, so adopting images is per-game work, not a rewrite of the app. If you never add one, nothing is lost.

Game covers stay where they are: `games/<id>/cover.svg`, picked up by `games/registry.js`. The registry's `cover` field can point anywhere, including here, if you want to move one.

## One thing to know before adding any

Chrome and Edge treat every file opened from `file://` as its own origin. A canvas that has drawn a PNG or SVG loaded that way is **tainted**: `getImageData`, `toDataURL` and `toBlob` then throw. That was tested in Chromium for both PNG and SVG. A game that reads pixels back from its canvas (Atom Works records GIF replays that way) cannot draw loaded images onto that canvas. Images as page elements (`<img>`, CSS backgrounds) are not affected. If a game ever needs both, the image has to be embedded as a `data:` URL in a script instead.

## File rules

- **SVG** for icons, UI, covers and anything flat. **PNG** for painted sprites and backgrounds. WebP is fine in Chrome and Edge. No animated GIFs.
- Lower-case file names, hyphens, no spaces.
- Draw sprites at twice the size they show at, so they stay sharp on high-density screens.
- Transparent background for anything that is not a full-screen backdrop.
- Keep a file under 300 KB where you can.
- Same licence rules as audio: CC0 first, CC BY if credited, never NC or ND. Record each file's source page, author and licence in `assets/images/CREDITS.md` (create it when you add the first file). See `assets/audio/README.md` for the sources and what to avoid.
