# Design: Solarity AI Academy

The Academy wears the Solarity AI brand from the [Solarity AI brand and press kit](https://github.com/Solarity-AI/solarity-brand-and-press-kit) and [solarityai.com/press](https://solarityai.com/press/). When this file and the kit disagree, the kit wins.

## Direction

"Sunrise over the night": a warm, dark library (Night background, cream text, gold accents) lit by one ember glow. Calm and direct, the content is the hero.

- 1 visual style: flat warm-dark surfaces with thin Umber borders.
- 1 showpiece effect: the soft Ember glow behind the hero and the sun mark (its job: brand warmth and a focal point).
- Voice: short headlines, plain sentences, no hype. The one superlative is the owner-chosen headline "The most practical AI resources" (owner pick, 2026-12-09).
- Never pink or magenta.

## Colors (brand kit: `brand/colors`)

| Token | Value | Brand name | Use |
| --- | --- | --- | --- |
| `--bg` | `#0F0D0B` | Night | Page background, `theme-color` |
| `--surface` | `#221C16` | Raised | Cards, inputs |
| `--line`, `--surface-2` | `#2A231C` | Umber | Borders, dividers, chips |
| `--line-hover` | Bronze `#9C7446` at 70% | Bronze | Hover borders |
| `--hover-fill`, `--press-fill` | Bronze at 16% / 26% | Bronze | Hover and pressed fills (never `filter: brightness`) |
| `--text` | `#F5F1E8` | Cream | Headings and body |
| `--muted` | `#C9C0B2` | Stone | Secondary text |
| `--faint` | `#A99F91` | Taupe | Captions, step numbers |
| `--label` | `#D6BF9A` | Sand | Eyebrows and footer labels |
| `--link` | `#E9B56A` | Gold | Links and accents |
| `--accent` | `#FFCF7A` | Light gold | Primary buttons, active tab, focus ring |
| `--accent-ink` | `#1A140E` | Ink | Text on Light gold |
| `--ember` | `#D9782F` | Ember | The hero and footer glow only |
| Role chips | Gold · Sand · Taupe | | Engineers · Marketers · AI video creators |

Sun yellow (`#FFCD07`) belongs to the logo: never use it as an interface color. Navy `#1F225C` → Deep navy `#0D1120` is the logo files' own background; on the Night page the site uses the transparent mark.

## Type (brand kit: `brand/typography`)

| Role | Face | Where |
| --- | --- | --- |
| Display and headings | Newsreader 400, `Georgia, serif` fallback | `h1`, card titles, level goals, brief headings |
| Body, interface, labels | Manrope 200–800, `Arial, sans-serif` fallback | Everything else; eyebrows and footer labels bold Sand in their own case (the kit never writes "SOLARITY") |

Both are self-hosted in `docs/assets/fonts/` (SIL Open Font License) and preloaded.

## The sun mark (brand kit: `brand/logos`)

- Files in `docs/assets/brand/` are the kit's scaled copies, used as supplied: no recolor, stretch, rotation, outline or effects.
- Lockup: the transparent mark at 34 px, then "Solarity AI" in Manrope 800 (normal case, never "SOLARITY"), then "Academy" in Newsreader Gold after an Umber divider.
- Hero: the transparent mark at 168 px at the right, from 1100 px wide; hidden on phones. On-navy files only where the kit names them (Apple touch icon, RSS image), never cropped or rounded.
- Clear space at least a quarter of the mark's width on every side.
- Favicon: the 64 px mark; Apple touch icon and RSS image: the navy 192 px version; share image: the kit's `solarity-ai-og-default.jpg`.

## Spacing and shape

| Token | Value |
| --- | --- |
| Spacing | 8 · 16 · 24 · 40 · 64 px; when in doubt, add space |
| Radius | 14 px cards, 10 px controls, pill tabs and chips |
| Widths | Library 1120 px (1840 px on monitors); roadmaps 880 px and briefs 680 px, 1 centred column |
| Monitor scale | From 2200 px wide, `html { zoom: 1.2 }`, so a 2560 px screen reads like the laptop |
| Tap targets | At least 24 px on desktop and 44 px on the phone, links included |

## Patterns

- Resource = collapsible card. Closed: title, publisher · type · level · price, why it matters, role chips, Open ↗ and Details. Open: a details table (side by side with the summary from 1200 px) and "Open resource ↗".
- Library page: role tabs, search, type/level/price filters, sort, a count ("24 of 144 shown"), "Show more" paging, filter state in the address.
- States: skeleton cards while loading, a panel with "Try again" on error, "clear them" on an empty result.
- Footer on every page: the Solarity AI sign-off with the approved 1-line description, Academy links, open-source links and Solarity AI links (site, apps, company, press kit), then "© 2026 Solarity AI LLC · Dallas, Texas".
- Check widths: 360 px, 1536 px, 2560 px.
