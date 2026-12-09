# Plan: a 0–100 score for every library item

Status: **draft for owner review** · written 2026-12-09 · build after approval: ~45 min of agent work, about $5–10 of OpenAI credit for the first full scoring.

---

## 1. One-minute summary

```mermaid
flowchart LR
  A[Library item] --> B[Measured signals<br/>stars · dates · price]
  A --> C[OpenAI rubric judge<br/>anchored 1–10 per area]
  B --> D[6 area scores 0–10]
  C --> D
  D --> E[Weighted total 0–100]
  E --> F[Site: badge, sort, filter<br/>gate: new items need 75+]
```

| Area | Weight | What it asks | Source |
| --- | --- | --- | --- |
| Practical impact | 30% | Will you work better this week? | AI judge |
| Quality and clarity | 20% | Accurate, clear, complete? | AI judge |
| Credibility | 15% | Primary source, trusted publisher? | AI judge + publisher list |
| Freshness | 15% | Current for today's models and tools? | Measured date, AI fallback |
| Access | 10% | Free, no signup, fast to first result? | Measured price + AI |
| Community signal | 10% | Do practitioners use and recommend it? | Measured stars, points, views |

**Total** = Σ (area score × weight) × 10, rounded → 0–100.

Example: impact 9, quality 8, credibility 10, freshness 7, access 10, community 8 → (2.7 + 1.6 + 1.5 + 1.05 + 1.0 + 0.8) × 10 = **87**.

---

## 2. Five-minute summary

### The 10 areas explored (pick the best 5–6)

| Area | Kept? | Why |
| --- | --- | --- |
| Practical impact | ⭐ Yes | The Academy's whole promise |
| Quality and clarity | ⭐ Yes | Separates good from merely useful |
| Credibility | ⭐ Yes | Stops spam, star-farmed repos and rumor |
| Freshness | ⭐ Yes | AI moves monthly; stale guides mislead |
| Access (cost, signup, time to value) | ⭐ Yes | Matters most for beginners |
| Community signal | ⭐ Yes | Real-world proof, measurable |
| Hands-on (exercises, code, prompts) | Folded into impact | Overlaps impact |
| Uniqueness in the library | Later | Needs embeddings; better as a dedupe rule |
| Longevity (evergreen) | Folded into freshness | An `evergreen` flag sets a freshness floor |
| Depth / time required | Shown, not scored | A label ("10 min", "6 h"), not a quality |

### How each area gets its number

| Area | Method |
| --- | --- |
| Impact, quality | OpenAI judge with anchored rubric (1 = news or hype, 4 = interesting but vague, 7 = clear and useful, 10 = changes how you work this week with copyable steps) and a page excerpt |
| Credibility | Judge + a publisher list (official vendors, known experts = floor 8; unknown individual repo < 6 months old = cap 5) |
| Freshness | Page date from GitHub `pushed_at`, JSON-LD `dateModified`, `article:modified_time`, `Last-Modified`: ≤ 90 days 10, ≤ 180 8, ≤ 1 year 6, ≤ 2 years 4, older 2; `evergreen` items floor at 6; no date → judge estimate, flagged |
| Access | free 10, freemium 7, paid 4; −1 if signup needed; +1 if first result in under 10 min (max 10) |
| Community | GitHub stars log scale (100 → 4, 1k → 6, 10k → 8, 50k+ → 10), HN points, YouTube views; no data → judge estimate, flagged |

Every area keeps a 1-line reason and its source (`measured` or `ai`), shown in the card.

### Quality controls

- **Anchors:** 12 hand-picked reference items with agreed scores go into every judge prompt.
- **Consistency:** each month 10 random items are scored twice; average gap must stay ≤ 5 points, else effort goes up.
- **Gate:** daily run admits only totals ≥ 75. Existing items under 60 are hidden by default (filter shows them), never deleted.
- **Refresh:** freshness and community recomputed weekly (no AI cost); full rescore monthly (~$5).

### On the site

- Closed card: score badge (90+ "Top pick", 75–89 standard, under 75 muted).
- Open card: 6 area bars with their reasons.
- New sort "Highest score" and filter "Score 80+", both kept in the address.

### Methods compared (best 3 of 9 explored)

| Method | Gains | Costs / risks |
| --- | --- | --- |
| ⭐ Hybrid: measured signals + anchored AI judge (reasoned) | Objective where data exists, cheap, explainable per area | ~45 min build; AI areas can drift (anchors + consistency check) |
| Pairwise ranking, Elo style, AI judge compares 2 items (reasoned, rarely suggested) | Most robust relative order, less scale drift | ~2 h build; ~5× more calls; scores are relative, not absolute |
| 2-model panel (OpenAI + Claude), flag disagreements (reasoned) | Less single-model bias | ~1 h build; 2× cost; needs an Anthropic API key |

---

## 3. Agent build spec

### Data schema (in each `docs/data/resources.json` entry)

```json
"score": {
  "total": 87,
  "version": 1,
  "scoredAt": "2026-12-10",
  "areas": {
    "impact":      { "value": 9,  "source": "ai",       "reason": "Copyable workflow for agent coding." },
    "quality":     { "value": 8,  "source": "ai",       "reason": "Clear, accurate, well structured." },
    "credibility": { "value": 10, "source": "ai",       "reason": "Official vendor docs." },
    "freshness":   { "value": 7,  "source": "measured", "reason": "Updated 2026-07-14." },
    "access":      { "value": 10, "source": "measured", "reason": "Free, no signup." },
    "community":   { "value": 8,  "source": "measured", "reason": "12.4k GitHub stars." }
  },
  "evergreen": false
}
```

Migration: today's integer `score` (1–10 from the daily run) is replaced by this object.

### Files

| File | Job |
| --- | --- |
| `research/rubric.mjs` | `WEIGHTS`, anchors text, `total(areas)` |
| `research/signals.mjs` | `pageDate(url)`, `githubStats(url)`, `accessScore(entry)`, `freshnessScore(date, evergreen)`, `communityScore(stats)` |
| `research/judge.mjs` | OpenAI call, strict JSON schema: impact, quality, credibility (+ reasons), estimated freshness/community when no data, `evergreen` |
| `research/rescore.mjs` | `--all`, `--stale 30`, `--ids a,b`, `--signals-only`; respects `DAILY_BUDGET_USD` |
| `research/score-anchors.json` | 12 reference items with agreed area scores |
| `scripts/validate.mjs` | Checks the score object: ranges, weights sum to 1, total matches areas ±1 |
| `docs/app.js`, `docs/styles.css` | Badge, sort, filter, area bars |

### Steps

1. Rubric + anchors (~8 min).
2. Signals with 1 retry and 15 s timeouts (~10 min).
3. Judge in batches of 10, reasoning effort low, page excerpt ≤ 1,500 characters (~8 min).
4. Rescore all items once; write the totals (~5 min run, ~$5–10).
5. Daily run: score new items at intake, gate ≥ 75 (~5 min).
6. Weekly `--signals-only` step in `daily-research.yml` on Mondays (~3 min).
7. UI and validator (~8 min).

### Checks

1. `node scripts/validate.mjs` passes with every item scored.
2. Re-run 10 random items: mean gap ≤ 5 points.
3. Spot check: the 5 highest and 5 lowest totals make sense to the owner.
4. Screenshots at 360, 1536, 2560 px; blind critic scores ≥ 8.
