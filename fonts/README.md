# Bundled fonts

These open-licence web fonts are compiled into `dist/themes/<id>.css` as `data:` URLs by `npm run build`, so the four themes that use them load nothing from a font service. A theme refers to one as `url("fonts/<file>.woff2")`.

| Files | Family | Used by | Licence |
| --- | --- | --- | --- |
| `spectral-*.woff2` | Spectral (Production Type) | Substack | SIL Open Font License 1.1 |
| `libre-franklin-*.woff2` | Libre Franklin (Impallari Type) | Redfin | SIL Open Font License 1.1 |
| `open-sans-*.woff2` | Open Sans (Steve Matteson) | FundRazr | SIL Open Font License 1.1 |
| `roboto-*.woff2` | Roboto (Christian Robertson) | FundRazr | SIL Open Font License 1.1 |
| `lato-*.woff2` | Lato (Łukasz Dziedzic) | FreeFunder | SIL Open Font License 1.1 |
| `raleway-*.woff2` | Raleway (The League of Moveable Type) | FreeFunder | SIL Open Font License 1.1 |

The files are the Latin subsets Google Fonts serves, unmodified. The licence text is at https://openfontlicense.org/open-font-license-official-text/.
