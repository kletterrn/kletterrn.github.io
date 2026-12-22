# Portfolio

The portfolio of David Khaliqi, served by GitHub Pages at <https://kletterrn.github.io/>. Plain HTML, CSS and JavaScript, no build step.

## Design

The site is printed in two inks, pink (`#ff86b0`) and green (`#1fbf83`), on a cool white. Where they overlap they make a third colour (`#1f645a`). The logo is a pink d and a green k that share one stem. Colours, type and spacing are variables at the top of `site.css`.

- Headings: Parkinsans. Text: Atkinson Hyperlegible Next. Packet logs: Atkinson Hyperlegible Mono. All are served from `assets/fonts` under the SIL Open Font License.
- `site.css` styles every page, including the print version of the CV.
- `site.js` holds the small interactions, `orion.js` the 3D aircraft.
- The header, contact section and footer are repeated in each page, so change them in every `index.html`.

## Preview locally

```bash
python3 -m http.server 8000
```

`tools/decimate_orion.py` makes the light aircraft model for the home page from the full one.
