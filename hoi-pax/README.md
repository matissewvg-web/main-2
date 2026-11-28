# Grootmacht 2026 (hoi-pax) · versie 0.1.0

Grand strategy in 2026: de engine rekent, de AI (later) vertelt en onderhandelt. Geen dobbelsteen: elke uitkomst volgt uit de toestand, en elk bevel wordt vooraf doorgerekend.

```
npm install
npm run web             # speel in de browser: http://localhost:5173 (1471 provincies, 47 landen, chats, vooruitblik)
npm run speel -- NL     # speel in de terminal (land: VS CN RU DE FR VK JP IN TR PL NL BE IR UA)
npm test                # 63 tests: kern, economie, bestuur, oorlog, vloot, diplomatie, binnenland, inlichtingen, vertaler, AI-leiders, saves
npm run eval            # vertaler-eval: 40 opdrachten tegen het echte model (API-sleutel nodig)
npm run balans -- 50    # alle landen × 6 strategieën × 50 jaar (duurt lang; snelle check: npx tsx tools/europa-check.ts 30)
npm run typecheck
```

- `engine/` pure TypeScript, geen toeval, geen klok. `resolveTurn(state, orders)` is één maand.
- `engine/core/ledger.ts` de enige plek waar getallen veranderen, elk met een oorzaak.
- `engine/feedback/quote.ts` de vooruitblik: met en zonder bevel, 1/3/12 maanden, verschil per oorzaak.
- `scenario/2026.ts` startcijfers (afgeronde schattingen rond eind 2025, geen officiële cijfers).

AI (vertaler, leiders van de 8 grootmachten, gesprekken) loopt via de lokale server of de terminal, nooit vanuit de browser. Vrije tekst ("bouw een fabriek in het oosten en verhoog de btw") gaat via de AI-vertaler; zet daarvoor `ANTHROPIC_API_KEY` of log in met `ant auth login`. Zonder sleutel werken alle commando's uit `hulp`.

Plan en status: [PLAN.md](PLAN.md).

Kaartdata opnieuw bouwen (alleen nodig als je de bron wilt verversen): download `ne_10m_admin_1_states_provinces.geojson` van Natural Earth en draai `npx tsx tools/kaart-bouw.ts <pad>`.

Statische versie zonder AI: `npm run web:build` maakt `dist/`, een losse website die overal draait (AI-functies melden dan dat er geen server is).
