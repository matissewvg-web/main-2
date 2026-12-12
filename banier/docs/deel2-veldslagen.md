# Deel 2: veldslagen. Ontwerpvoorstel

Status: **gebouwd (versie 1)**, zie README. Niet gebouwd: aanvoerders, veteranen, weer, belegeringsslag, reserves die later binnenkomen.

Oorspronkelijke status: ontwerp. Dit document vult jouw idee verder in:
"als 2 legers vechten, zie je de eenheden van elk leger op een slagveld, met
opstelling en echte gevechtsmechanieken". Het staat nog niet vast, dus hieronder
staan keuzes met een aanbeveling. Waar iets duur of riskant is, staat dat erbij.

---

## 1. Eerst de eerlijke afweging

Een tactisch slagveld is in feite een **tweede spel** binnen het spel. Het moet
mooi zijn, de AI moet het kunnen spelen en het moet in balans zijn met de kaart.
Drie risico's:

1. **Tempo.** Op een kaart met 8 facties vechten er tientallen legers tegelijk.
   Je kan niet elke schermutseling tactisch spelen. Dan is het spel na een uur
   nog niet voorbij.
2. **Dubbele balans.** Elk getal (counters, terrein, moraal) moet in beide
   systemen hetzelfde resultaat geven. Anders kies je altijd de modus die het
   voordeligst uitvalt.
3. **AI.** Een tactische AI die opstelt, flankeert en reserves inzet, is minstens
   zoveel werk als de hele huidige strategische AI.

Daarom stel ik voor:

- **Alleen grote slagen worden tactisch gespeeld.** Bijvoorbeeld: beide kanten
  minstens 150 man, of de speler kiest er zelf voor. De rest blijft
  automatisch, zoals nu.
- **Eén gevechtsmodel voor allebei.** Het tactische slagveld gebruikt dezelfde
  `combat.ts`-formules per blok. Automatisch uitvechten is dan gewoon "de AI
  bestuurt beide kanten, versneld". Zo kan het niet uit elkaar groeien.
- **De pauze-knop is je vriend.** Realtime met pauze, net als de kaart. Je kan
  rustig bevelen geven.

---

## 2. Wanneer start een veldslag?

| Situatie | Wat gebeurt er |
|---|---|
| Speler-leger raakt in gevecht met vijandelijk veldleger, beide > drempel | Melding "Veldslag bij X!" met knoppen **Leiden** / **Automatisch**. De kaart pauzeert. |
| Kleine schermutseling of AI tegen AI | Automatisch, zoals nu. |
| Belegering (garnizoen achter muren) | Later: een aparte belegeringsslag. Voorlopig automatisch. |

Meerdere legers die binnen een paar tegels staan, doen mee (aankomende
versterkingen komen na X seconden aan de rand binnen: **reserves**).

---

## 3. Het slagveld

- **Grootte:** ongeveer 64 × 40 cellen. Een cel is een stukje van de kaarttegel,
  geen hele tegel.
- **Terrein komt van de kaart:** neem de 5×3 tegels rond het gevecht en vergroot
  ze. Bos wordt bosvlakken, heuvels worden hoogtes, een rivier wordt een rivier
  met doorwaadbare plaats of brug als die er echt is. Zo telt de plek die je op
  de kaart kiest echt mee (verdedigen achter een rivier, op een heuvel).
- **Weer en tijd van de dag:** later, optioneel (regen = boogschutters zwakker).

---

## 4. Eenheden op het veld

- **Blokken per compagnie.** Elk leger bestaat al uit eenheden. Op het veld
  wordt dat een aantal blokken van ongeveer 20 tot 40 man (bijvoorbeeld 120
  speerdragers worden 4 blokken van 30).
- **Een blok** heeft: type, mannen, moraal, vermoeidheid, formatie, richting.
- **Getekend als** een rechthoek met kleine figuurtjes of strepen in de kleur
  van het huis, het eenheidsicoon (dat bestaat al) en een balkje voor moraal.
- **Heerban** is een rommelig blok zonder formatie: snel vermoeid, breekt snel.

---

## 5. Opstellingsfase (deployment)

- Elke kant krijgt een **opstellingszone** (bijvoorbeeld het eerste derde van
  het veld, aan de kant waar het leger vandaan kwam).
- **Sjablonen** met één klik: *Linie* (infanterie voor, schutters achter,
  ruiters op de flanken), *Verdediging* (speren voor, alles dicht), *Haak*
  (sterke flank), *Wig*.
- Blokken slepen om ze te verplaatsen, R om ze te draaien.
- **Verkenners** onthullen (een deel van) de vijandelijke opstelling. Zonder
  verkenners zie je alleen de vijandelijke blokken die dichtbij staan. Zo is
  de verkennerseenheid eindelijk echt nuttig.
- Een **tijdslimiet** (bijvoorbeeld 60 s spelertijd) of de knop *Ten aanval*.

---

## 6. Gevechtsmechanieken

Alles bouwt op de bestaande cijfers (`UNITS`, `COUNTER`, `TERRAIN`):

| Mechaniek | Idee |
|---|---|
| **Frontbreedte** | Alleen de voorste rij van een blok vecht. Een smal front tegen een breed front verliest. Hiervoor heb je opstelling nodig. |
| **Flanken en rug** | Aanval in de flank ×1,5, in de rug ×2 schade, en een flinke moraalklap. Ruiters zijn hier koning. |
| **Charge** | Ruiters die op snelheid inslaan, doen een eenmalige grote klap, behalve tegen speren van voren (die countert). |
| **Afstand** | Schutters hebben bereik en munitie. Ze schieten over eigen linies heen, maar minder goed. Ze zijn zwak als ze ingehaald worden. |
| **Moraal** | Verliezen, flankaanvallen, een gevluchte buur en de dood van de aanvoerder doen moraal dalen. Een vluchtend blok kan zich herstellen als het niet achtervolgd wordt. **Kettingreactie:** één brekend blok trekt buren mee. |
| **Vermoeidheid** | Lopen en vechten maken moe. Moe = trager en zwakker. Reserves zijn fris. |
| **Terrein** | Bos: geen formatie, ruiters zwak, verborgen. Heuvel: wie omhoog vecht, is zwakker en schutters op de heuvel schieten verder. Rivier: oversteken is traag en kwetsbaar. |
| **Aanvoerder** (optioneel) | Een generaalsblok met een moraalaura. Sneuvelt hij, dan krijgt het hele leger een klap. Hier hoort later een personagesysteem bij. |

Het slagveld loopt op dezelfde 10 ticks per seconde. Schade per tick =
dezelfde Lanchester-formule als nu, maar per paar blokken in contact, met
de flank-, charge- en frontbreedtefactoren erbij.

---

## 7. Bevelen tijdens de slag

- Blok(ken) selecteren, rechtsklik = bewegen of aanvallen. Hetzelfde
  bedieningsgevoel als op de kaart.
- **Formaties:** linie (breed), kolom (snel), schiltrom/igel (speren in een
  kring, anti-ruiter, kan niet bewegen), los (schutters, minder verliezen door
  pijlen).
- **Houden / vrij aanvallen / terugtrekken.**
- **Reserves** komen na een tijd aan de eigen rand binnen. Je kan zelf blokken
  achterhouden als reserve.
- **Algemene terugtocht:** het leger verlaat het veld. Je verliest minder dan
  bij een totale vlucht, maar de vijand houdt het veld.

---

## 8. Na de slag

- Verliezen worden teruggeschreven naar de `comp` van de legers op de kaart.
- **Gevangenen en achtervolging:** de winnaar met ruiters doodt extra
  vluchters. Zo krijgen ruiters strategisch nut.
- **Oorlogsscore** volgt de verliezen (bestaat al).
- **Veteranen** (optioneel): blokken die een slag overleven, krijgen ervaring
  (+5% per niveau). Dat maakt een beroepsleger kostbaar om te verliezen, en
  heerban blijft heerban.

---

## 9. Automatisch uitvechten

- Dezelfde simulatie, maar beide kanten worden door de slag-AI bestuurd, zonder
  tekenen en versneld (honderden ticks per frame).
- Optie *Snel uitrekenen*: wat er nu al gebeurt (huidige `tickCombat`), voor
  kleine gevechten en AI tegen AI.
- Toets daarna met een test dat "leiden met de standaardopstelling" en
  "automatisch" gemiddeld ongeveer even goed uitvallen. Anders klopt de balans
  niet.

---

## 10. Technische opzet (zodat het past bij wat er is)

- `src/battle/` als aparte, pure module, net als `src/sim/`:
  - `field.ts`: slagveld maken uit de kaarttegels.
  - `blocks.ts`: legers omzetten naar blokken en terug.
  - `tick.ts`: beweging, contact, schade, moraal.
  - `ai.ts`: slag-AI (opstelling kiezen, doel per blok).
- `src/render/battle.ts`: tekent het slagveld (Canvas 2D, hergebruikt `icons.ts`).
- De kaartsimulatie **pauzeert** tijdens een geleide slag. De slag zelf draait
  op de eigen tick.
- Alles blijft testbaar met Vitest: "flankaanval doet meer schade",
  "schiltrom stopt een charge", "standaardopstelling ≈ auto-resultaat".

---

## 11. Voorgestelde volgorde (klein beginnen)

1. **Slagveld bekijken (alleen lezen):** het automatische gevecht wordt
   getoond als blokken die tegen elkaar botsen. Zo zie je meteen of het er goed
   uitziet, zonder nieuwe regels. *Ongeveer 1 sessie.*
2. **Blokken + frontbreedte + flanken**, nog zonder opstelling (vaste
   standaardopstelling). *1 tot 2 sessies.*
3. **Opstellingsfase + sjablonen + bevelen.** *1 sessie.*
4. **Moraal-kettingreactie, charge, formaties, vermoeidheid.** *1 sessie.*
5. **Slag-AI en het gelijkheidstest auto ↔ geleid.** *1 tot 2 sessies.*
6. Extra's: veteranen, aanvoerders, weer, belegeringsslag.

Stap 1 is een goed beslismoment: als het er saai uitziet of het tempo van het
grote spel breekt, weet je dat voordat er veel werk in zit.

---

## 12. Vragen die jij moet beslissen

- **Tempo:** realtime met pauze (aanbevolen, past bij de kaart) of beurten?
- **Drempel:** vanaf hoeveel man wordt een slag tactisch? Of altijd vragen?
- **Aanvoerders/personages:** wil je die (meer verhaal, meer werk) of niet?
- **Belegeringen tactisch:** ja (muren, poorten, ladders) of voorlopig niet?
