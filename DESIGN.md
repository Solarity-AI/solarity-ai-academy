# Design: Solarity AI Academy

The Academy wears the Solarity AI brand from the [Solarity AI brand and press kit](https://github.com/Solarity-AI/solarity-brand-and-press-kit) and [solarityai.com/press](https://solarityai.com/press/). When this file and the kit disagree, the kit wins.

## Direction

"Sun over the night sky" (owner, 2026-12-09): a navy library, the logo's own blue, lit by cerulean and sky blues, with 1 warm gold. Calm and direct, the content is the hero.

- 1 visual style: flat navy surfaces with thin Navy line borders.
- 1 showpiece effect: the sky glow, cerulean light over the logo navy, behind the hero and the sun mark (its job: brand light and a focal point). The footer repeats it at 12%.
- Voice: short headlines, plain sentences, no hype and no superlatives. The headline is "Practical AI resources" (until 2026-12-22 it said "The most practical AI resources", a claim without proof); "Practical" is set in Sunlight.
- Never pink or magenta, and never HP's sky blues (`#0284C7`, `#38BDF8`).

## Colors (brand kit: `brand/colors`, blue palette)

Contrast is the WCAG ratio on `--bg`; `scripts/site.test.mjs` checks every pair below.

| Token | Value | Brand name | Use |
| --- | --- | --- | --- |
| `--bg` | `#0D1120` | Deep navy | Page background, `theme-color` (the logo glow's edge, so the navy logo files blend in) |
| `--surface` | `#161B3D` | Midnight | Cards, inputs |
| `--surface-2` | `#1F225C` | Navy | Chips, pressed and hover fills (the logo glow's centre) |
| `--line` | `#2A2F6B` | Navy line | Borders, dividers |
| `--line-hover` | `#5B6BB0` | | Hover borders, progress track |
| `--hover-fill`, `--press-fill` | Cerulean at 16% / 28% | Cerulean | Hover and pressed fills (never `filter: brightness`) |
| `--text` | `#F3F7FC` | Cloud | Headings and body, 17.46:1 |
| `--muted` | `#C3D3E6` | Mist | Secondary text, 12.32:1 |
| `--faint` | `#94A8C4` | Haze | Captions, step numbers, 7.74:1 |
| `--label` | `#BAE6FD` | Ice | Eyebrows and footer labels, 14.15:1 |
| `--link`, `--focus` | `#90E0EF` | Sky | Links, text accents, focus ring, 12.61:1 |
| `--accent` | `#0077B6` | Cerulean | Primary buttons, active tab, progress fill. A fill only, never text (3.86:1) |
| `--accent-hover` | `#00669A` | Deep cerulean | Button hover; hovers go deeper, never lighter, under white text |
| `--accent-ink` | `#FFFFFF` | | Text on Cerulean (4.87:1) and Deep cerulean (6.24:1) |
| `--sunlight` | `#FFD166` | Sunlight | The one warm accent: New badges and the headline word "Practical", 13.03:1 |
| Role chips | Azure `#48CAE4` · Ice `#BAE6FD` · Seafoam `#62E6BA` · Mist | | Software engineers · Marketing engineers · Security engineers · Everyone. Seafoam (`--sec`, 12.12:1) is the 1 color outside the kit: a green-blue, used only for this chip (owner, 2026-12-22) |

Sun yellow (`#FFCD07`) belongs to the logo: never use it as an interface color. The logo files keep their navy glow, Navy `#1F225C` → Deep navy `#0D1120` (owner, 2026-12-09: navy is Solarity's blue); the page uses the same navy, so they sit on it seamlessly.

## Type (brand kit: `brand/typography`)

| Role | Face | Where |
| --- | --- | --- |
| Display and headings | Newsreader 400, `Georgia, serif` fallback | `h1`, card titles, level goals, brief headings |
| Body, interface, labels | Manrope 200–800, `Arial, sans-serif` fallback | Everything else; eyebrows and footer labels bold Ice (`--label`) in their own case (the kit never writes "SOLARITY") |

Both are self-hosted in `docs/assets/fonts/` (SIL Open Font License) and preloaded.

## The sun mark (brand kit: `brand/logos`)

- Files in `docs/assets/brand/` are the kit's scaled copies, used as supplied: no recolor, stretch, rotation, outline or effects.
- Lockup: the transparent mark at 34 px, then "Solarity AI" in Manrope 800 (normal case, never "SOLARITY"), then "Academy" in Newsreader Sky (`--link`) after a 1 px `--line-hover` divider.
- Hero: the transparent mark at 168 px at the right, from 1100 px wide; hidden on phones. On-navy files only where the kit names them (Apple touch icon, RSS image), never cropped or rounded.
- Clear space at least a quarter of the mark's width on every side.
- Favicon: the 64 px mark; Apple touch icon and RSS image: the navy 192 px version; share image: the kit's `solarity-ai-og-default.jpg`.

## Spacing and shape

| Token | Value |
| --- | --- |
| Spacing | 8 · 16 · 24 · 40 · 64 px; when in doubt, add space |
| Radius | 14 px cards, 10 px controls, pill tabs and chips |
| Widths | Library shell 1120 px (1680 px on monitors, hero spanning the shell); roadmaps align header, hero, content and footer on 1 reading rail at 960 px (1080 px on monitors, still 1 column of steps); briefs keep the shell on header/footer with a 680 px reading column, 980 px with the "In this brief" column from 1200 px, 1040 px on monitors |
| Monitor scale | From 2200 px wide, `html { zoom: 1.2 }`, so a 2560 px screen reads like the laptop |
| Tap targets | At least 24 px on desktop and 44 px on the phone, links included |

## Patterns

- Resource = collapsible card. Closed: title, publisher · type · level · price, why it matters, role chips, Open ↗ and Details. Open: a details table, then "Open resource ↗" (from 1200 px the table sits beside the summary and "Open resource" under the summary, so both halves end together) and the quieter "Link to this resource" (the card's own address, `?open=<id>`). A shared link to a card lands with "Shared resource" and an outlined 44 px "Back to all resources" button (the same button as "Link to this brief") right above the opened card, that line 16 px under the top of the screen; "Back to all resources" shows the whole library from the top, unfiltered. Only the shared-link landing shows the line, never a card a visitor opens.
- Library grid: 3 cards a row on laptops, 4 on monitors; closed rows stretch cards in the same row to equal height (a short last row stays left-aligned on the column lines, never stretched horizontally, blind critic #230). An opened card spans exactly 2 cards on monitors (never the full row), the full row on laptops. While a card is open on a monitor, the cards before it keep their rows and it starts on a row line, and the cards after it flow down the columns in list order (each to the shortest column), so the cards beside it fill its height with no hole; while open-card packing is active every card keeps its own natural height, and with no card open the grid is plain even rows.
- Role tabs follow the data: a role with no resource (library) or no roadmap (roadmaps) has no tab, so a new role goes live with its content.
- Library page: role tabs, search, type/level/price filters, sort, a count ("24 of 144 shown"), "Show more" paging, filter state in the address.
- Search answers to what a card shows: its words plus its type, level, price and role ("free beginner course"); a search that finds nothing offers the closest library words as 1 button ("Search “prompt” (23)").
- A resource this browser opened shows a quiet dashed "✓ Opened" chip on its card and "✓ Opened" on roadmap steps.
- Roadmap steps are 1 ordered column at every width. An open step shows its Do / Done when / Use rows under its title, running to the How control's right edge (on the phone, inside the row's 16 px edges).
- Roadmap steps list each resource with publisher · type · price and an "In the library" link to its card.
- Weekly briefs: the newest 10, then "Show 10 older briefs", with a count. Each brief ends with "Link to this brief" (its own address, `?date=YYYY-MM-DD`, also the briefs feed's link) as the action, an outlined 44 px button that copies the address and says "Link copied" for 2 s (a plain link without clipboard access), then "↑ Back to top" as a quiet Mist text link with a soft underline, 16 px and a 44 px tap target.
- States: skeleton cards while loading, a panel with "Try again" on error, and an empty result in the same kind of panel: what matched nothing, then a likely typo fix as the panel's only heading ("Did you mean “prompt”?", with "Nothing matches" as a small line above it) and its buttons, then the other ways on under a divider. While that panel offers "Suggest it", the footer drops its own Suggest it line.
- Phone card order (Open and Details under the title) is for library cards only; roadmap levels and briefs keep their reading order (meta, title, text, then the toggle).
- Footer on every page: the Solarity AI sign-off with the approved 1-line description, Academy links, source links (GitHub, suggest a resource, the library data) and Solarity AI links (site, apps, company, press kit), then "© 2026 Solarity AI LLC · Dallas, Texas · Free to use under the Solarity AI Use License", the license name linking to `LICENSE` on GitHub.
- Check widths: 360 px, 1536 px, 2560 px.
