# hoi-pax (werktitel)

Grand strategy in 2026: de engine rekent, de AI (later) vertelt en onderhandelt. Geen dobbelsteen: elke uitkomst volgt uit de toestand, en elk bevel wordt vooraf doorgerekend.

```
npm install
npm run speel -- NL     # speel in de terminal (land: VS CN RU DE FR VK JP IN TR PL NL BE IR UA)
npm test                # 15 tests: determinisme, grootboek, scenario, bevelen, feedback, balans
npm run balans -- 50    # 14 landen × 6 strategieën × 50 jaar
npm run typecheck
```

- `engine/` pure TypeScript, geen toeval, geen klok. `resolveTurn(state, orders)` is één maand.
- `engine/core/ledger.ts` de enige plek waar getallen veranderen, elk met een oorzaak.
- `engine/feedback/quote.ts` de vooruitblik: met en zonder bevel, 1/3/12 maanden, verschil per oorzaak.
- `scenario/2026.ts` startcijfers (afgeronde schattingen rond eind 2025, geen officiële cijfers).

Plan en status: [PLAN.md](PLAN.md).
