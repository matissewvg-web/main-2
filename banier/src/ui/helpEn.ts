/** Engelse uitleg (F1). De Nederlandse staat in index.html. */
export const HELP_EN = `
        <h2>How to play Banier</h2>
        <div class="cols">
          <div>
            <h3>Goal</h3>
            <p>Defeat all other houses, or control 55% of the land.</p>
            <h3>Battle style</h3>
            <p>Pure war: the map is divided from the start and everyone is at war. Only <b>armies</b> take land. The game starts paused: pick an army type (mixed, infantry, archers, cavalry) and a size at the bottom and click own ground to deploy; then press space. <b>Supply:</b> own land connected through own ground to a city or fort is supplied. You can only deploy there, and not right next to an enemy army. <b>Encirclement:</b> cut-off land (red hatching) crumbles to the enemy after 12 seconds unless an own army stands there; armies inside lose morale and supply. Enemy pockets are yellow.</p>
            <h3>Deeper combat (all styles)</h3>
            <p><b>Digging in:</b> an army standing still digs in, up to +30% defence after 30 seconds; moving loses it. <b>Flanking:</b> an army attacked from two directions (more than 100° apart) takes 35% more losses and morale loss.</p>
            <h3>Designing and moving armies</h3>
            <p>Click <b>+ New</b> at the bottom: choose how many men of each type (with − and +), name the army and click <b>Save and place</b>. Then click your own land and the whole army appears. The design stays as a button, so next time it is one click (right-click the button to edit or delete it). <b>Moving:</b> click your army, then click the map where it should go; dragging or right-clicking works too. <b>Q</b> selects everything in view, <b>Shift+drag</b> box-selects, <b>Esc</b> deselects.</p>
            <h3>Territorial style (default)</h3>
            <p>No gold, buildings or armies to manage: you have <b>one troop pool</b> that grows by itself, fastest around half your maximum (more land and cities = higher maximum). Pick the <b>attack size</b> at the bottom (10–100%, or Z/X) and <b>left-click</b> neutral or enemy land: that share of your troops goes that way as a wave and takes tile after tile until the troops run out. Whatever is left returns. At most 4 waves at once; click ✕ in the overview to recall one.</p>
            <p><b>War</b> is expensive: enemy land costs much more than neutral land, multiplied by the terrain's defence (hills, forests, mountains), plus the enemy's troop density. Within reach of a <b>fort</b> each tile costs 2.5× as much, and taking a city costs extra. Click a realm you are at peace with and the game asks whether to declare war. <b>City</b>, <b>Fort</b> and <b>Harbour</b> are bought with troops; with a harbour, click land across the sea for a landing.</p>
            <p><b>Armies:</b> click an own city and instantly recruit militia, spears, swords, bows, crossbows, knights or a ram, paid with troops from your pool. Soldiers in armies count towards your troop maximum, so a big army slows your growth. Right-click with an army to march or attack (right-drag draws a route). When your army meets an enemy army a battle follows that you can lead yourself. An army on enemy land takes it and besieges cities; around an army enemy waves pay 3× per tile. "Back to the pool" disbands an army on own land (80% back).</p>
            <h3>Territory</h3>
            <p><b>Neutral land</b> is taken with <b>Expand</b>: pay food, gold and colonists, then click in the direction you want to grow. The border creeps forward, slower through forest, hills and swamp, and stops at mountains and rivers without a pass, ford or bridge.</p>
            <p><b>Enemy land</b> can only be taken with armies. An army set to <b>Attack</b> pushes the border. The pressure depends on the actual units: attack, numbers, morale, terrain and counters, against what the enemy has on that stretch of front.</p>
            <p>Land far from your settlements, towers and castles loses control and can turn neutral.</p>
            <h3>Levy and professional army</h3>
            <p>You start without barracks. In an emergency you raise the <b>levy</b> (select a settlement, R): free peasants, ready at once, but weak and quick to flee. While they serve they do not work the land: your land yield drops. Send them home after the war (Disband levy). Real soldiers are recruited with <b>barracks</b>, a range, a stable or a siege workshop.</p>
            <h3>Land and production</h3>
            <p>Own land around a settlement yields food, wood, stone or gold by itself, depending on terrain: plains food, forest wood, hills stone, heath some gold. One tile is worked per 2 inhabitants. Buildings come on top of that.</p>
            <h3>Supply</h3>
            <p>Armies are supplied through own land from settlements, castles and <b>granaries</b>. Roads increase the range. Without supply they lose strength, morale and soldiers. The <b>supply map</b> (B, or select an army) shows green, yellow and red. Out of range you send a <b>convoy</b> (wagons with food): on arrival the army is supplied again. With <b>Auto</b> this happens by itself. Enemies can plunder convoys.</p>
            <h3>Trade</h3>
            <p>Each <b>market</b> opens one trade route (select a settlement → New trade route → click a village or town, your own or of a house you are at peace with). A caravan takes food along and brings back gold: more for longer routes and for trade with another house (which gets a share too and likes you more). An enemy army within 2 tiles of the road plunders the caravan. Right-click an enemy caravan with your army to intercept it.</p>
            <h3>Terrain</h3>
            <p><b>Forest</b>: slow, cavalry and siege even slower, infantry fights better (ambush), armies are hidden. <b>Hills</b>: strong defence, more vision, archers stronger. <b>Heath</b>: fast and open, ideal for cavalry, poor farms. <b>Swamp</b>: very slow and sickly (losses). Roads cancel the terrain penalty. Hover a tile for the exact numbers.</p>
          </div>
          <div>
            <h3>Counters</h3>
            <p>Spearmen beat knights. Swordsmen beat spearmen and militia. Archers beat infantry, especially behind walls. Knights beat archers in the open. Crossbows pierce armour. Cavalry suffers in forest and swamp, defenders get a bonus in hills and forest.</p>
            <h3>Field battles</h3>
            <p>When one of your armies (at least 60 men) clashes with a large enemy field army, the map stops and you choose: <b>lead it yourself</b> or <b>auto-resolve</b>. The battlefield comes from the real tiles: forest, hills, swamp, rivers with fords. You deploy your blocks (templates Line, Defence, Hook, Wedge, or drag them) and give orders: click, drag a box, right-click to move or attack, right-click-drag for facing.</p>
            <p><b>Flank</b> ×1.5 and <b>rear</b> ×2 damage plus a morale blow. Only the front ranks fight: a wide <b>line</b> beats a narrow <b>column</b>. Cavalry <b>charges</b> after a run-up but breaks on spears from the front or a <b>square</b>. Archers have range and ammo; spread out <b>loose</b> you take fewer arrows. Tired = slower and weaker. A routing block scares its neighbours. Without scouts you cannot see the enemy deployment.</p>
            <p><b>Lines</b>: every block has a position (I front line, II second line, R reserve, F flank, S skirmishers). The front line advances together, the second follows, <b>relieves tired blocks</b> and plugs gaps, the reserve steps in on a breakthrough or flanking move. A block with friends right behind it is <b>supported</b> and loses less morale. <b>Shield wall</b> (shield or pike): stops charges and arrows from the front, but slow and weak in the flank. Long <b>pikes</b> punish a charge even harder, but without shields they do not help against arrows. <b>Wedge</b>: hard charge and breakthrough, vulnerable at the sides. Changing formation takes a few seconds in which the block stands still and is weaker. Whoever clearly wins a fight <b>pushes</b> the enemy back (shield wall and square hold better). <b>Fall back</b> (W): move back while facing the enemy. The AI picks its gear too: lots of cavalry on your side = pikes on his, lots of archers = shields.</p>
            <h3>Vassals</h3>
            <p>In Diplomacy (P) you can demand that a weaker realm becomes your <b>vassal</b>. They accept if you are much stronger or clearly winning the war; refusal often means war. A vassal pays 30% of its gold income, follows all your wars and lets your armies pass. After 4 minutes you can <b>annex</b> it for gold: all its land, towns and armies become yours. A vassal that grows too strong declares independence. Vassals count towards victory.</p>
            <h3>Mode and pace</h3>
            <p><b>Total war</b>: everyone is at war from the start, every realm begins with an army and gets free reinforcements at its capital every 30 s. There is no peace, but there are vassals. <b>Fast pace</b> (default): double starting resources, half the build times, faster recruiting and expansion, and armies wear down much more slowly outside your land.</p>
            <h3>Quick orders</h3>
            <p><b>Left-click a neutral hamlet</b> (or an enemy village you are at war with): the levy of your nearest settlements attacks it. Nothing selected and <b>left-click neutral land</b>: you expand that way. <b>Right-drag</b> with a selected army draws an arrow: the army follows that route point by point and attacks if the arrow ends in hostile land. In the new-game menu, <b>Choose my own starting spot</b> lets you click where your capital goes.</p>
            <h3>Sea and fleets</h3>
            <p>Build a <b>harbour</b> (Military tab, on the coast). Then all your armies can <b>embark</b>: just order them to a place across the sea and they sail there (embarking and landing take some time). At sea armies are vulnerable and a <b>landing</b> does only 60% damage. In the harbour you build <b>warships</b>; they form a <b>fleet</b>. Select a fleet and right-click the water to sail. Fleets attack nearby enemy fleets and embarked armies by themselves, and an enemy fleet off a harbour <b>blockades</b> it (no gold). On the <b>Island realm</b> map you go nowhere without a harbour.</p>
            <h3>Maps</h3>
            <p>Mainland, River country, Highlands, Heath and forest (autumn), <b>Island realm</b>, <b>Inland sea</b>, <b>Two realms</b> (strait with one isthmus), <b>The North</b> (fjords, snow) and <b>Southern steppe</b>. <b>Random</b> also rolls the shape and the climate.</p>
            <h3>Market and mercenaries</h3>
            <p>With a <b>market</b> you buy and sell wood, stone, iron and food in lots of 50 for gold (Trade tab). Every purchase makes the next one dearer, every sale the next one cheaper; prices slowly recover. With barracks, a range or a stable you hire <b>mercenaries</b> (Army tab): they cost only gold (a lot) and no population, and are ready in half the time.</p>
            <h3>After the battle</h3>
            <p>After every tactical battle you get a <b>debrief</b>: what killed most of your men (melee, flank, rear, arrows, charge), which block routed first and where, how often you were flanked, and a timeline of both armies.</p>
            <h3>Saving</h3>
            <p>The game autosaves every 2 minutes of game time. Manually: the check mark at the top or Ctrl+S. Load from the start menu. Saves live only in this browser (IndexedDB). You cannot save during a field battle.</p>
            <h3>Culture and equipment</h3>
            <p>Every house has a <b>culture</b> (Forest folk, Heath riders, Highlanders, Burghers, Coast folk) with its own strengths. Under Overview → <b>Equipment</b> you pick a variant per unit type, such as long pikes, greatswords, longbows or heavy lances. It changes stats and counters, in automatic fights too.</p>
            <h3>Lines and offensives</h3>
            <p>Select armies and draw a <b>line</b> (L, click points, Enter). The armies spread out evenly and hold. With <b>Plan</b> you draw an offensive arrow; <b>Execute</b> sends all armies of the line side by side along the arrow. Then the line moves up. Right-click an enemy army to <b>chase</b> it, an own army to <b>reinforce</b> it. ★ Recruits here: new soldiers march to that army.</p>
            <h3>Diplomacy (P)</h3>
            <p>Everyone starts at peace: you may not enter peaceful land. Declare war, make peace (the loser pays by war score) and form alliances. Allies come to each other's aid. The AI declares war on weak neighbours and asks for peace when it is losing. Enemy armies you have seen stay on the map for a while as 'last seen'.</p>
            <h3>Sieges</h3>
            <p>Stone walls and castles can only be damaged by rams and trebuchets (siege workshop in a town). A settlement falls only when the wall is broken and the garrison defeated.</p>
            <h3>Controls</h3>
            <ul>
              <li>Left-click: select · drag: pan map · scroll: zoom</li>
              <li>Shift+drag: select armies · Shift+click: add army</li>
              <li>Right-click: move or attack with selected armies (or fleet) · right-drag: draw a march route</li>
              <li>Left-click neutral hamlet/enemy village: levy attacks · neutral land (nothing selected): expand</li>
              <li>Right-click enemy: chase · own army: reinforce · Shift+right-click: waypoint</li>
              <li>H: attack · G: defend · Tab: next army · C: capital</li>
              <li>R: raise levy (settlement) or rally army · L: line · P: diplomacy · B: supply map · Enter: finish drawing</li>
              <li>Space: pause · 1/2/3: speed · Esc: cancel · WASD: pan</li>
            </ul>
          </div>
        </div>
        <button data-menu="close-help">Close</button>
`;
