# BANIER — middeleeuwse territoriumstrategie

Realtime browserstrategie: kleur de kaart, maar win met echte legers, counters, terrein, bevoorrading, versterkingen en een middeleeuwse economie.

## Starten

```bash
cd banier
npm install
npm run dev        # ontwikkelserver
npm run build      # statische build in dist/
npm test           # vitest (pure logica)
```

URL-parameters: `?seed=1234&factions=8&start=1` (start meteen zonder menu).

## Besturing

| Actie | Invoer |
|---|---|
| Kaart verschuiven | slepen (links of middelste muisknop), WASD/pijltjes |
| Zoomen | scrollwiel |
| Selecteren | klik op leger / nederzetting / gebouw |
| Meerdere legers | Shift + slepen |
| Bewegen / aanvallen | rechtsklik |
| Bouwen / uitbreiden | knoppen onderaan, daarna klikken op de kaart |
| Pauze / snelheid | spatie, 1 / 2 / 3 |
| Annuleren | Esc of rechtsklik |
| Aanvallen / standhouden | H / G |
| Naar hoofdstad | C of Home |
| Volgend leger | Tab |
| Help | `?` of F1 |

## Mechanieken in het kort

- **Territorium**: elke tegel heeft eigenaar + controle (0–100). Ver van nederzettingen/torens/kerken vervalt controle; onder 25 kan land in opstand komen en neutraal worden.
- **Uitbreiden** naar neutraal land kost voedsel, goud en kolonisten (pakket Klein/Middel/Groot). Het land groeit als een golf in de richting die je aanklikt.
- **Frontdruk**: legers bij de grens duwen de grens op vijandig land in. Sterkte = soldaten × counters × terrein × moreel × bevoorrading, tegen verdediging + versterkingen.
- **Gevechten**: counter-matrix (speer > ruiter > schutter > speer, enz.), pantser, terrein, muren, moreel en vluchten.
- **Belegering**: stenen muren en burchten kunnen alleen echt kapot met stormram of blijde; voetvolk tegen intacte muren doet maar de helft.
- **Bevoorrading**: buiten ~22 tegels via eigen land (wegen tellen goedkoper) verliezen legers moreel en mannen.
- **Economie**: 15 gebouwen, nederzettingen met slots (gehucht → dorp → stad), belasting, markt om overschot te verkopen.
- **Winnen**: 55% van het land, of alle anderen uitgeschakeld.

Alle balansgetallen staan in `src/config/balance.ts`.

## Aannames (spec was afgekapt)

De aangeleverde spec stopte midden in de eenhedentabel. Zelf ingevuld:
kruisboog-, verkenner-, ridder-, ram- en blijdestats; belegeringsregels; de AI;
winvoorwaarde (55% land of eliminatie); mist van oorlog alleen voor vijandelijke
legers; muren als upgrade van een nederzetting; extra gebouw **Goudmijn**; marktverkoop.

## Bekende beperkingen

- De AI is eenvoudig (regelgebaseerd); oorlogen beginnen pas rond minuut 12–18.
- Balans is alleen getest met AI-tegen-AI-runs en korte handmatige tests.
- Geen opslaan/laden, geen multiplayer.
- De AI-bouwplekzoeker kan af en toe een hapering van ~25 ms geven.
