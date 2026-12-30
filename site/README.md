# Rootkitlings website

The course rendered as a website, in the design of learnrootkits.com.

The pages are the exercise READMEs. `sync.mjs` reads them from `../exercises/`,
in the order of `required_route` in `../course.toml`, and
writes one page per exercise into `src/content/docs/`. Those files are generated
and git-ignored, so the READMEs stay the only source.

## Run it

```sh
npm install
npm run dev       # regenerates the pages, then serves them
```

`npm run build` writes the static site to `dist/`, and `npm run preview` serves
that build. `npm run sync` only regenerates the pages.

Both start with an empty cache, because Astro doesn't notice a change to a plugin.
Restart `npm run dev` after editing `ec.config.mjs` or a file in `src/plugins/`.

## How it is put together

- `sync.mjs` turns each README into a page, with a title from its first heading.
  A bare `<pid>` in prose is escaped so Markdown keeps it.
- `diagrams.mjs` draws the ASCII diagrams of the READMEs as SVG. Each drawing is
  keyed by the hash of the block it replaces. If you edit a diagram in a README,
  the build stops and names the key: update the drawing, then the key. A new
  ASCII diagram without a drawing is shown as text.
  It also turns file trees and aligned columns into lists and tables.
- `astro.config.mjs` builds the sidebar from the phases in `course.toml`.
- `src/plugins/todo.mjs` highlights the TODO comments in the starter files.
- `src/components/Board.astro` draws the board on the home page, one block for
  each exercise in the order of `course.toml`.
- `previews.mjs` picks what the board shows from each README: a sentence of the
  mission and a few console lines. If a README no longer contains them, the
  build stops and names the exercise: update its entry. A new exercise without an
  entry shows the first sentence of its mission.
- `src/styles/custom.css` and `ec.config.mjs` hold the design: white, black and
  one red, square corners, and lines in ink. The fonts are in `public/fonts/`.
