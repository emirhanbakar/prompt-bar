# Master prompt in elke Claude-chat

## Wat wordt overgezet

De mod `prompt-bar` (map `hooks/` van deze repo) doet drie dingen in Claude Code:

1. de balk met ringen voor context, de 5-uurslimiet en de 7-daagse limiet;
2. de cachestatus (`warm` met minuten, of `cold`);
3. **Master prompt**: een concept herschrijven tot een sterkere, ambitieuzere prompt (de knop en `/master`).

Alleen **3. Master prompt** kan naar de gewone Claude-chat. De balk (1 en 2) is een mod van Claude Code en leest de cijfers van Claude Code zelf. De gewone chat kent geen mods, dus die blijft alleen in Claude Code.

## Welk mechanisme

**Hoofdroute: je persoonlijke voorkeuren** (`voorkeuren.txt`). Die gelden in al je chats, zonder dat je iets aanzet, en dat is wat je vroeg: in elke chat, zonder steeds te plakken.

**Extra (optioneel): de skill** (`master-prompt-skill.zip`). Een skill werkt ook in elke chat zodra hij aanstaat, en reageert daarnaast op gewone zinnen als "maak hier een master prompt van". Hij kost alleen ruimte als hij gebruikt wordt. Je hebt er een van de twee nodig. Gebruik je ze allebei, dan geven ze hetzelfde resultaat.

**Een Project** valt af: dat geldt alleen binnen dat ene project. **Een MCP-server of connector** valt ook af: voor dit gedrag is geen tool nodig, alleen een instructie, en een connector zou een server vragen die online bereikbaar is.

## Stappen (een paar minuten)

Ik weet niet zeker hoe de menu's op dit moment precies heten. Zie je een andere naam, zoek dan het onderdeel dat er het meest op lijkt.

**Voorkeuren (aanrader)**
1. Open claude.ai of de Claude-app en ga naar **Settings → Your Claude**.
2. Bovenaan staat het veld **Instructions** (met de grijze voorbeeldtekst "e.g. keep explanations brief and to the point").
3. Plak daar de hele inhoud van `voorkeuren.txt` (1195 tekens). Staat er al tekst, zet dit er dan onder.
4. Sla op. Dit geldt voor claude.ai, de desktop-app en de mobiele app samen, omdat het bij je account hoort.

**Skill (optioneel)**
1. Download `master-prompt-skill.zip` uit deze map op GitHub.
2. Zoek in **Settings** naar een onderdeel **Skills**: scroll onder **Capabilities** helemaal naar beneden, of kijk bij **Plugins**. Niet elk account toont het op dezelfde plek, en vind je het niet, sla de skill dan over: **Instructions** alleen is genoeg.
3. Kies daar **Upload skill** (of iets vergelijkbaars) en selecteer de zip.
4. Zet de skill **master-prompt** aan.

## Testen

1. Open een **nieuwe** chat.
2. Typ: `master: maak een todo app`
3. Je hoort **geen** todo-app terug te krijgen, maar één codeblok met een uitgebreide, betere prompt in het Nederlands en verder niets.
4. Kopieer die prompt (knop rechtsboven het codeblok), pas hem aan en verstuur hem.

Krijg je toch meteen een todo-app, of zegt Claude dat het er een gaat bouwen?
- Kijk of de voorkeuren echt zijn opgeslagen. Ze gelden alleen in chats die je daarna opent, dus test in een nieuwe chat.
- Staat er nog een oudere versie van deze tekst? Vervang die dan door de nieuwe.
- Zet ook de skill aan. Voorkeuren zijn voor Claude een richtlijn, geen harde regel. Met de skill erbij is de kans groter dat Claude `master:` herkent.

## Verschillen met de Claude Code-versie

- **Niet in je promptvak.** In de chat komt de verbeterde prompt als antwoord in het gesprek. Je kopieert en verstuurt hem zelf: één bericht extra.
- **Begin met `master:`.** In de app kan `/` een menu openen. `master:` werkt altijd, en `/master` ook als het menu niet in de weg zit.
- **Geen balk** met ringen en cachestatus.
- **Geen apart model.** De herschrijving gebeurt door het model van die chat, binnen dat gesprek, en telt mee voor je gebruik zoals elk bericht.
- **Algemener.** In Claude Code was de opdracht "a prompt for Claude Code, a coding agent", met files en tests. Voor de chat heb ik dat veranderd in "a prompt for Claude", met "files" → "details" en "tests" → "checks", zodat het ook voor andere taken dan code werkt. Ook staat er strenger bij dat Claude de taak niet zelf mag uitvoeren, met een voorbeeld; in de chat bleek dat nodig. De kwaliteitseisen zijn verder woordelijk gelijk.

## In elke Claude Code-sessie

Dit is al zo. Je hebt de mod op je Mac geïnstalleerd met scope **user**, en daarmee laadt hij in al je Claude Code-sessies, ook in elk project. Er hoeft niets naar `~/.claude/` gekopieerd te worden.
