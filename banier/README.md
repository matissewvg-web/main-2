# BANIER — middeleeuwse territoriumstrategie

Realtime browserstrategie: kleur de kaart, maar win met echte legers, counters, terrein, bevoorrading, versterkingen en een middeleeuwse economie.

## Starten

```bash
cd banier
npm install
npm run dev        # ontwikkelserver
npm run build      # statische build in dist/
npm test           # vitest (pure logica)
npm run balance    # balanstabellen voor veldslagen (BAL_N=40 voor meer runs)
```

URL-parameters: `?seed=1234&factions=8&start=1` (start meteen zonder menu), `?lang=en` (Engels).

**Taal / Language:** Nederlands of Engels, te kiezen in het startmenu (wordt onthouden). Alle teksten in het spel, de uitleg (F1) en de namen van gebouwen, eenheden, terrein en huizen worden vertaald. Plaatsnamen blijven Nederlands.

## Spelstijlen

- **Territoriaal (standaard):** één troepenpool die vanzelf groeit (logistisch: het snelst rond de helft van het maximum). Kies een aanvalsgrootte (10/25/50/75/100%, Z/X) en linksklik op neutraal of vijandelijk land om een golf te sturen. Vijandelijk land kost `basis × 2 × terreinverdediging + 2 × vijandelijke troependichtheid`, ×2,5 bij een fort; nederzettingen kosten extra. Steden, forten en havens koop je met troepen; met een haven klik je over zee voor een landing. Max. 4 golven tegelijk. Legers: klik een eigen stad en rekruteer meteen met troepen (`TERR.unitTroops`, 5 compagnieën per klik); ze vechten veldslagen (tactisch voor de speler), nemen land in, belegeren steden en maken vijandelijke golven 3× duurder in een straal van 3 tegels. Soldaten in legers tellen mee voor het troepenmaximum. Getallen in `TERR` in `src/config/balance.ts`.
- **Strijd:** de kaart is meteen verdeeld, iedereen is in oorlog en alleen legers nemen land in. Bevoorrading = eigen land verbonden (via eigen grond) met een nederzetting of fort (`src/sim/encircle.ts`). Afgesneden land brokkelt na 12 s af naar een aangrenzende vijand, tenzij er een eigen leger staat; legers erin verliezen moraal en bevoorrading. Inzetten alleen op bevoorrade eigen grond en niet binnen 5 tegels van een vijandelijk leger. Het spel begint gepauzeerd voor de inzet. Getallen in `STRIJD`.
- **Dieper gevecht (alle stijlen):** ingraven (stilstaan, tot +30% verdediging na 30 s) en flankering (aangevallen uit richtingen ≥100° uit elkaar: +35% verliezen en moraalverlies). Getallen in `COMBAT_X`. Een leger dat 30 s voor vijandelijk land staat zonder dat het valt (te sterke verdediging of een fort), stopt en meldt dat; de AI kiest dan 90 s lang een ander doel.
- **Klassiek:** de volledige economie met goud, voedsel, gebouwen, legers, bevoorrading en tactische veldslagen (zie hieronder).

## Besturing

| Actie | Invoer |
|---|---|
| Bevoorradingskaart | B |
| Kaart verschuiven | slepen (links of middelste muisknop), WASD/pijltjes |
| Zoomen | scrollwiel |
| Selecteren | klik op leger / nederzetting / gebouw |
| Meerdere legers | Shift + slepen |
| Bewegen / aanvallen | rechtsklik (meerdere legers houden hun formatie) |
| Tussenpunt toevoegen | Shift + rechtsklik |
| Vijandelijk leger achtervolgen | rechtsklik op dat leger |
| Eigen leger versterken | rechtsklik op een eigen leger |
| Heerban oproepen | R (nederzetting geselecteerd) of knop *Alle heerban oproepen* |
| Verzamelleger (★) | R (leger geselecteerd): nieuwe rekruten marcheren erheen |
| Linie tekenen | L, punten klikken, Enter of rechtsklik |
| Diplomatie | P of knop bovenaan |
| Bouwen / uitbreiden | knoppen onderaan, daarna klikken op de kaart |
| Pauze / snelheid | spatie, 1 / 2 / 3 |
| Annuleren | Esc of rechtsklik |
| Aanvallen / standhouden | H / G |
| Naar hoofdstad | C of Home |
| Volgend leger | Tab |
| Snel uitbreiden | linksklik op neutraal land (niets geselecteerd) |
| Heerban aanvallen | linksklik op een neutraal gehucht of een vijandelijk dorp (in oorlog) |
| Marsroute tekenen | rechts slepen met een geselecteerd leger: het leger volgt de pijl |
| Vloot varen | vloot aanklikken, rechtsklik op het water |
| Help | `?` of F1 |
| Opslaan | Ctrl+S of het vinkje bovenaan (autosave elke 2 min speltijd) |

## Mechanieken in het kort

- **Territorium**: elke tegel heeft eigenaar + controle (0–100). Ver van nederzettingen/torens/burchten vervalt controle; onder 25 kan land in opstand komen en neutraal worden.
- **Uitbreiden** naar neutraal land kost voedsel, goud en kolonisten (één knop: Uitbreiden). Het land groeit als een golf in de richting die je aanklikt.
- **Frontdruk**: legers bij de grens duwen de grens op vijandig land in. Sterkte = soldaten × counters × terrein × moreel × bevoorrading, tegen verdediging + versterkingen.
- **Gevechten**: counter-matrix (speer > ruiter > schutter > speer, enz.), pantser, terrein, muren, moreel en vluchten.
- **Belegering**: stenen muren en burchten kunnen alleen echt kapot met stormram of blijde; voetvolk tegen intacte muren doet maar de helft.
- **Bevoorrading**: buiten ~22 tegels via eigen land (wegen tellen goedkoper) verliezen legers moreel en mannen.
- **Economie**: 14 gebouwen, nederzettingen met slots (gehucht → dorp → stad), belasting, markt voor goud. Boerderijen naast elkaar versterken elkaar (akkerbouw).
- **Voorraadschuur**: bevoorradingspunt aan het front, legers herstellen er sneller.
- **Handelsroutes**: elke markt opent één route naar een dorp of stad (eigen of van een huis in vrede). Een karavaan rijdt zichtbaar heen en weer, zet voedsel om in goud (meer voor langere routes en buitenlandse handel; de partner krijgt een deel en mening). Vijandelijke legers binnen 2,2 tegels plunderen haar; rechtsklik op een vijandelijke karavaan om te onderscheppen. De AI opent ook routes en jaagt met stilstaande legers op karavanen in de buurt.
- **Bevoorradingskonvooien**: een leger buiten bereik krijgt wagens van de dichtstbijzijnde nederzetting/burcht/voorraadschuur (knop *Konvooi sturen* of *Auto*). Bij aankomst volledig bevoorraad; onderweg plunderbaar.
- **Bevoorradingskaart** (B, of automatisch bij een geselecteerd leger): groen = goed, geel = rand, rood = geen bevoorrading.
- **Vereenvoudigd**: molen, kerk, visserij en herberg, verkopen op de markt, geschenken, schatting eisen en de drie uitbreidingspakketten zijn geschrapt. Het militaire deel is onaangetast.
- **Heerban**: je begint zonder kazerne. Elke nederzetting kan tot 35% van haar inwoners oproepen (max. 30/80/160 per niveau): gratis en meteen, maar zwak (aanval 3, verdediging 2), met lage moraal die anderhalf keer zo snel daalt. Zolang ze dienen, bewerken ze het land niet. Ontbinden op eigen land brengt de overlevenden terug; gesneuvelde boeren zijn weg. Beroepssoldaten vragen een kazerne, schietbaan, stal of belegeringswerkplaats.
- **Landopbrengst**: eigen land binnen de invloed van een nederzetting levert per terrein (vlakte voedsel, bos hout, heuvels steen/ijzer, heide wat goud, extra op vruchtbare grond en aan het water). Per 2 inwoners wordt één tegel bewerkt. Te zien in het nederzettingspaneel.
- **Marktruil**: met een markt koop/verkoop je hout, steen, ijzer en voedsel per 50 tegen goud. Prijsdruk per factie stijgt per lot en zakt langzaam terug.
- **Huurlingen**: met kazerne/schietbaan/stal; alleen goud (2,2× de goudwaarde van de normale kost), geen inwoners, halve trainingstijd.
- **Eigen land**: naam, hoofdstad, kleur (24 + eigen kleur), wapen (12 figuren) en een startbonus (Handelaars, Krijgers, Kolonisten, Bouwers), onthouden tussen spellen.
- **Tot 24 landen**: de kaart groeit mee (tot dubbele oppervlakte).
- **Tempo snel** (standaard): dubbele startmiddelen, halve bouwtijd, 40% sneller rekruteren, dubbel zo snel uitbreiden, bevoorrading raakt 70% trager op.
- **Vazallen**: eisen in Diplomatie; een vazal betaalt 30% van zijn goudinkomen, volgt je oorlogen; na 4 min inlijven voor goud. AI doet het ook en wordt onafhankelijk als hij te sterk wordt.
- **Modus Alleen oorlog**: iedereen in oorlog vanaf de start, startleger, elke 30 s gratis versterkingen, geen vrede.
- **Willekeurige kaart**: kaarttype Willekeurig dobbelt zeeniveau, bergen, bossen, rivieren en meren per seed.
- **Startplek kiezen**: vinkje in het startmenu, daarna klik je je hoofdstad op de kaart.
- **Cultuurkeuze**: in het startmenu. Het huis dat die cultuur had krijgt de jouwe.
- **Slagverslag**: na een tactische slag: verliezen per oorzaak, eerste vluchter, flanken, charges op een muur, tijdlijn.
- **Opslaan/laden**: volledige spelstaat, gzip in IndexedDB (een standaardkaart is ~4,6 MB tekst, gecomprimeerd veel minder). Een geladen spel loopt tick voor tick gelijk met het origineel (getest).
- **Bots**: kopen tekorten (vaak steen) op de markt, verkopen overschotten, huren huurlingen als ze rijk zijn, breken een boerderij af voor een markt, trekken zich terug voor een veel sterker leger, vallen zwakke vijandelijke legers in de buurt aan, verkiezen in oorlog vijandelijke dorpen boven gehuchten en sturen vroeg konvooien op veldtocht (en wachten erop in plaats van om te keren). Ingesloten bots verklaren sneller oorlog. In een veldslag trekt de AI zich terug bij zware verliezen en lage moraal.
- **Bevelen**: legers kunnen een vijand achtervolgen, zich bij een ander leger voegen, tussenpunten volgen en rekruten naar een verzamelleger sturen.
- **Linies en plannen**: teken een linie, wijs legers toe; ze verdelen zich gelijkmatig en houden stand. Teken een offensiefpijl en voer hem uit: de legers trekken naast elkaar langs de pijl in de aanval, daarna schuift de linie op.
- **Diplomatie**: iedereen begint in vrede en vredesland is verboden terrein (neutrale gehuchten niet). Oorlog verklaren, vrede (de verliezer betaalt volgens de oorlogsscore), bondgenootschappen (bondgenoten komen te hulp). Mening drijft naar een basis (grens −10, bondgenoot +25, oorlog −40, gemeenschappelijke vijand +10). De AI verklaart zwakkere buren de oorlog, zoekt bondgenoten tegen gemeenschappelijke vijanden, en vraagt vrede als het verliest of bij een patstelling.
- **Inlichtingen**: vijandelijke legers die uit zicht verdwijnen, blijven 90 s als ‘laatst gezien’ op de kaart. Een melding als een vijand in oorlog op je land opduikt. Tooltip op legers: naam, eigenaar, relatie, samenstelling, moraal.
- **Veldslagen** (`src/battle/`): botst een leger van de speler (≥ 60 man) op een groot vijandelijk veldleger, dan pauzeert de kaart: *zelf leiden* of *automatisch*. Het slagveld (80×50 cellen) wordt gemaakt uit de echte kaarttegels rond het gevecht (bos, heuvels, moeras, rivier met doorwaadbare plaats of brug, bergen), gedraaid langs de as tussen beide legers, met wat losse bosjes en heuveltjes. Legers worden blokken van 20–40 man. Opstelling met sjablonen of slepen; zonder verkenners zie je de vijand niet. Mechanieken: frontbreedte (alleen de voorste rijen vechten), flank ×1,5 / rug ×2 met moraalklap, charge na aanloop (breekt op speren van voren of een kring), afstand + munitie + over eigen linies schieten, formaties (linie, kolom, kring, los), vermoeidheid, terrein per cel, heuvels (bereik en bergop zwakker), moraal-kettingreactie en herstel. Na de slag: verliezen terug naar de legers, achtervolging door ruiters, oorlogsscore, de verliezer vlucht, 40 s rust. *Automatisch* = dezelfde simulatie met de slag-AI aan beide kanten (getest: leiden met standaardopstelling en 'alle blokken aanval' geeft exact hetzelfde resultaat). AI tegen AI blijft het snelle kaartgevecht.
- **Linies en schildmuren**: blokken hebben een positie (voorste, tweede, reserve, flank, schutters). De slag-AI rukt op als linie, lost vermoeide frontblokken af met de tweede linie, zet de reserve in bij doorbraak of omtrekking. Formaties *schildmuur* (alleen met schild of piek: ×1,4 verdediging, pijlen ×0,4, charge breekt erop; zwak in flank en rug, draait traag) en *wig* (charge ×1,35). Formatie wisselen kost 2–3,5 s. Steun van achteren (moraalverlies ×0,7), terugduwen bij een duidelijk winnend gevecht, terugvallen met het gezicht naar de vijand, rust herstelt moraal. Varianten bepalen schild/piek (`VARIANTS` in balance.ts). De AI kiest een cultuurgebonden startuitrusting en schoolt om tegen jouw leger (`AI_GEAR`, `aiReviewGear`).
- **Cultuur** per huis (Woudvolk, Heidevolk, Hooglanders, Stedelingen, Kustvolk) en **uitrusting** per eenheidstype (Overzicht → Uitrusting, omscholen kost goud en ijzer): bv. lange pieken, groot schild, tweehanders, maliën, langboog, brandpijlen, pavese, zware kruisboog, ruiterboogschutters, zware lansen, lichte ruiterij. Beide wijzigen stats en counters, op het slagveld én in het kaartgevecht (`src/sim/doctrine.ts`).
- **Winnen**: 55% van het land, of alle anderen uitgeschakeld.

Alle balansgetallen staan in `src/config/balance.ts`.

## Terrein

| Terrein | Beweging | Ruiters (snelheid) | Belegering (snelheid) | Verdediging | Bijzonder |
|---|---|---|---|---|---|
| Vlakte | 1 | +15% | normaal | – | ruiters vechten +20% |
| Heide | sneller (0,9) | +20% | normaal | −10% | ruiters vechten +30%, zicht +1, boerderij −45% |
| Bos | 1,8 | −30% | −45% | +30% | voetvolk +15% (hinderlaag), zicht −2, verbergt legers |
| Heuvels | 1,6 | −20% | −35% | +40% | schutters +15%, zicht +3 |
| Moeras | 2,4 | −40% | −50% | +10% | ziekte (verliezen), voetvolk −10% |
| Bergpas | 2,6 | −40% | −55% | +70% | lichte uitputting |
| Doorwaadbare plaats | 2,2 | −20% | −40% | – | aanvaller −30% |

Wegen en bruggen heffen de klassestraf op. Alles staat in `TERRAIN` in `balance.ts`.

## Kaarttypes

- **Vasteland**: één groot land met kusten, rivieren, meren en bergketens.
- **Rivierland**: vlak en nat, veel rivieren, moerassen en meren.
- **Hooglanden**: ruige bergketens met passen; verdedigers hebben het makkelijk.
- **Heide en bos**: droge heide (ruiterland) naast grote wouden, in herfstkleuren.
- **Eilandenrijk**: grote en kleine eilanden; zonder haven en vloot geen oorlog.
- **Binnenzee**: land rond een grote zee in het midden (zuiders klimaat).
- **Twee rijken**: twee landmassa's, gescheiden door een zeestraat met één landengte.
- **Het Noorden**: fjordkust, sneeuw, dennenbossen, eilanden voor de kust.
- **Zuiderse steppe**: droog en open, veel heide.
- **Willekeurig**: vorm (vasteland, eilanden, binnenzee, zeestraat, kust), klimaat en alle knoppen gedobbeld per seed.

## Zee

Een **haven** (aan zee) laat al je legers inschepen: een bevel over zee volstaat. In- en ontschepen kost tijd, op zee zijn legers kwetsbaar en een landing doet 60% schade. In de haven bouw je **oorlogsschepen**, die een vloot vormen. Vloten vallen vijandelijke vloten en ingescheepte legers aan en blokkeren vijandelijke havens (geen goud). De AI bouwt havens (vroeg op eilandkaarten), schepen en vaart zelf over zee. Getallen: `NAVAL` in `balance.ts`.

Elke kaart heeft ook oude handelswegen tussen gehuchten. URL: `?map=hooglanden`.

## Aannames (spec was afgekapt)

De aangeleverde spec stopte midden in de eenhedentabel. Zelf ingevuld:
kruisboog-, verkenner-, ridder-, ram- en blijdestats; belegeringsregels; de AI;
winvoorwaarde (55% land of eliminatie); mist van oorlog alleen voor vijandelijke
legers; muren als upgrade van een nederzetting; extra gebouw **Goudmijn**; marktverkoop.

## Bekende beperkingen

- Territoriaal: golven kunnen elkaar niet tegenhouden: twee golven die tegen elkaar inlopen, nemen gewoon elkaars tegels in. De AI kiest doelen eenvoudig (zwakste buur, dichtstbijzijnde stad) en plant geen omsingelingen. Een tick kan af en toe 40–55 ms duren als veel AI's tegelijk een landing zoeken.

- De AI is eenvoudig (regelgebaseerd). Oorlogen beginnen rond minuut 6–10 (na verklaring), grensgevechten daarna; het innemen van dorpen en steden duurt lang. De AI gebruikt zelf geen linies of plannen.
- Linies zijn een eenvoudige verdeling langs een lijn: geen slimme reserves en geen automatische aanpassing aan de vijand.
- Veldslagen: alleen speler-tegen-AI wordt tactisch; AI tegen AI en belegeringen blijven automatisch op de kaart. Geen aanvoerders, veteranen, weer of reserves die later binnenkomen. Bondgenoten doen niet mee aan een veldslag.
- De slag-AI reageert, maar plant niet: ze kiest een opstelling en uitrusting, houdt alleen stand als haar schutters minstens even sterk zijn, wisselt formatie tegen ruiters en pijlen en trekt zich terug bij zware verliezen. Geen schijnaanvallen of geplande omtrekkingen.
- Balans is alleen getest met AI-tegen-AI-runs en korte handmatige tests.
- Geen multiplayer. Saves staan alleen in de browser waarin je speelt; browserdata wissen = saves weg.
- Af en toe (zelden) een simulatietick van 30–50 ms (een lange padzoektocht).
- Bots nemen nog steeds weinig echte dorpen in: in 20 minuten AI-tegen-AI wisselen een handvol factienederzettingen van eigenaar, de rest zijn neutrale gehuchten. Geen enkele factie wordt in die tijd uitgeschakeld.
- Bij gelijke mankracht winnen ridders van speren; bij gelijke kosten winnen speren. Militie is erg kostenefficiënt.
- Zee is eenvoudig: één soort oorlogsschip, geen aparte transportschepen (elk leger kan met een haven inschepen), geen kustbombardement. Vloten van de speler vechten alleen automatisch; je kunt een vijandelijke vloot niet "achtervolgen".
- Een leger dat al op zee is, kun je niet van koers laten veranderen naar een ander continent als je haven intussen verloren is: het vaart verder, maar nieuwe zeepaden worden niet meer gezocht.
- De terugtrek-AI in veldslagen bespaart weinig: de meeste verliezen vallen in de eerste 20 seconden.
