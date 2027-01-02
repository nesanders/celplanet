Measuring by hand (not part of the game or its checks). Each drives the built game in a headless browser:
`npx vite build --outDir /tmp/new && npx vite preview --outDir /tmp/new --port 5180`, and an older build on
5181 to compare with.

- `split.cjs`: memory through a load, by step: script objects, buffers, the whole page (`PORT`). Run it by itself:
  it takes the biggest browser page on the machine for its own.
- `pix.cjs at tag`: the same street views from two builds, compared dot by dot (`PA`, `PB`, `DEV=desk`).
- `horizon.cjs at secs`: the same frames of play with what's hidden left out and not, compared (`PIC`: a picture of
  the worst).
- `gc.cjs at`: how long the browser takes to go through everything there is (`PORT`).
- `fp.cjs at`: whether two builds (5181 and 5180) make the same city, ground and rails.
- `threads.cjs secs`: processor time by thread while it's played.

`../readlog.mjs` reads a performance log from a real phone.
