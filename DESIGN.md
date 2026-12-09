# Design: Solarity AI Academy

## Direction

"Sunrise on a night sky": a calm dark navy library with one warm amber accent. Serious, fast, readable; the content is the hero.

- 1 visual style: flat dark surfaces with thin borders.
- 1 showpiece effect: the soft amber sunrise glow in the hero (its job: brand warmth and a focal point).
- Never pink or magenta.

## Tokens

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0b1220` | Page background |
| `--surface` | `#121b2e` | Cards, inputs |
| `--line` | `#24314d` | Borders, dividers |
| `--text` | `#e8ecf4` | Body text |
| `--muted` | `#9aa6bf` | Secondary text |
| `--accent` | `#f5a524` | Primary actions, active tab, links |
| `--eng` / `--mkt` / `--vid` | `#5aa9ff` / `#3ecf8e` / `#ff8a4c` | Audience chips |
| Spacing | 8 · 16 · 24 · 40 · 64 px | Generous room; when in doubt add space |
| Radius | 14 px cards, 10 px controls, pill tabs | |
| Font | System UI stack | No web font, fastest load |

## Patterns

- Resource = collapsible card: closed shows title, publisher, type, why it matters and chips; open shows a details table and the "Open resource ↗" button.
- Library page: audience tabs, search, type/level/price filters, sort, a count ("12 of 36 shown"), "Show more" paging, filter state in the address.
- Check widths: 360 px, 1536 px, 2560 px.
