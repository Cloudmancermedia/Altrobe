# Look format (v1)

A look is a small JSON object that names a character and what it wears, by game IDs only. The web app saves it to a file and puts it in share links. The code is `web/src/look/look.ts`.

```json
{
  "v": 1,
  "game": "forever",
  "build": "1.60.1.70009",
  "models": "hd",
  "race": 2,
  "sex": 0,
  "custom": { "20": 390 },
  "items": { "head": 12640, "mainhand": 19019 },
  "hide": ["head"],
  "cam": { "view": "side" },
  "compare": [{ "race": 5, "sex": 1, "models": "sd" }]
}
```

| Field | Meaning |
| --- | --- |
| `v` | Schema version. Always 1. |
| `game` | Always `"forever"`. |
| `build` | Game build the look was made with. A different build shows a notice, not an error. |
| `models` | `"hd"` or `"sd"`, as the game's graphics setting switches the character bodies. |
| `race`, `sex` | ChrRaces ID, and 0 male or 1 female. |
| `custom` | Customization option ID to choice ID, only for choices that differ from the defaults. |
| `items` | Slot name to item ID. Slots: `head neck shoulder shirt chest waist legs feet wrist hands back mainhand offhand ranged tabard`. A character holds hand weapons or a ranged one: equipping a bow, gun, crossbow, thrown weapon or wand in `ranged` takes off `mainhand` and `offhand`, and the reverse. |
| `hide` | Slots whose item is equipped but not drawn. |
| `cam.view` | `front`, `side`, `back` or `head`. |
| `anim` | Optional animation name the characters play, such as `"Run"`; absent means `"Stand"`. A side-by-side character with its own `anim` plays that instead. A character whose body model lacks it stands, with a notice. |
| `spell` | Optional spell ID (any rank), or a list of up to 5 cast in order (a chain, such as `[116, 133, 122]` for Frostbolt, Fireball, then Frost Nova), that every character casts in place of `anim`, except a compared character with its own `anim`. One spell is written as a plain ID. Each cast plays in turn, then the chain starts again: the precast for the spell's cast time (skipped for an instant), then the cast or the channel, then 1.5 seconds standing, each part with its own effect models on the body. A missile leaves 200 ms into the cast and flies at the spell's speed to an enemy 10 yards ahead, out of the default view, where what lands on it shows for 1.5 seconds (a channel's for the channel). A channel that fires a spell each tick fires its missile every period, the first one period in: Arcane Missiles sends one a second. The stand stretches until the last hit ends. Pause and Replay buttons on the character hold the cast or start it again; they aren't saved in the look. A ranged shot fires the worn bow or gun. A druid ability casts in its form: Claw as a cat, Maul as a bear, a shapeshift as the form it turns into; a spell the chosen `form` can cast keeps it, and one it can't shows the caster. The link keeps the chosen `form`, not the cast one. A chain shows in one form, its first spell's (see `spellForm`), with a notice for a later spell that form can't cast. An ID that isn't a positive integer is dropped with a notice, as are spells past the fifth. |
| `spellForm` | Optional, with `spell`: the druid form the spells are cast in, `caster`, `cat`, `bear` or `moonkin`, as picked from the Spell list's form groups. It wins when the first spell can be cast in it (a shapeshift first shows its own form); without it the form follows `form` as described under `spell`. It doesn't change `form`, so the character's customizations stay. |
| `spellTwoHand` | Optional, with `spell`: `true` plays the chain's one-hand attacks with their two-hand animations, such as Execute swung two-handed. It applies to warrior, paladin, hunter, shaman and druid abilities whose casts use a one-hand attack or ready animation; the Spell list shows those twice, as one-hand and two-hand. It doesn't look at the weapon worn. A value that isn't `true` or `false` is dropped with a notice. |
| `compare` | Up to five more characters shown side by side, in screen order. Each wears the main outfit unless it has its own `items`; see below. |
| `form` | Optional druid form shown instead of the race's body: `"cat"`, `"bear"`, `"travel"` or `"moonkin"`. A form has no customizations, so `custom` is left out of the link; it shows no gear, but `items` stays for side-by-side characters wearing the main outfit. A race without that form shows its body, with a notice. |
| `formChoice` | With `form`, the form's color: a form choice ID from `/forms` (`forms.json` in a bundle). Absent, or one the race doesn't have, means the default color. |
| `mount` | Optional Mount ID (the game's `Mount` table) the character rides, from `/mounts` (`mounts.json` in a bundle). Any race rides any mount. The mount plays `anim` while the rider holds its Mount pose; `MountSpecial` plays on both, and `Jump` plays a running jump (`Run`, `JumpStart`, `Jump`, then `JumpLandRun` or `JumpEnd`, in turn), rising off the ground and back under the game's gravity while `Jump` plays. The rider rises and falls with the seat but never tilts or drifts with it. Getting on a mount from on foot sets `sheathed`, as the game does; switching mounts leaves it alone. Getting on or off keeps `anim` only when it's a movement both play (`Stand`, `Walk`, `Run`, `Walkbackwards`, `ShuffleLeft`, `ShuffleRight`, `Sprint`, `Jump`) and drops it otherwise. A druid form doesn't ride, so a look with `form` drops it, with a notice. A mount the build doesn't have, or whose model is locked (unreleased and encrypted), shows the character on foot, with a notice. |

### Side-by-side characters

Each `compare` entry has `race` and `sex`, and may also have:

| Field | Meaning |
| --- | --- |
| `models` | `hd` or `sd`. Absent means `hd`, so canonical JSON leaves `hd` out to keep links short. |
| `label` | Shown above the character, up to 40 characters, such as `"Level 30"`. |
| `items` | The character's own outfit, slot name to item ID. Present, even empty, means "wears this"; absent means "wears the main outfit". |
| `hide` | Hidden slots of the character's own outfit. |
| `custom` | Customization choices for this character's body model, only those that differ from its defaults. |
| `identity` | The character's own name, title, guild, level, class and PvP flag, read and checked like the main `identity`. |
| `anim` | The character's own animation, `"Stand"` included. Absent means it plays the main `anim`. |
| `sheathe` | With its own `items` or `anim`, its weapons put away: `"hip"` or `"back"` for one-handers, as the main look's `sheathed` and `sheatheOnBack`. Absent means drawn. In the main outfit and animation, it sheathes as the main character does. |
| `mount` | The mount this character rides, as on the main character. It doesn't take the main character's. |
| `form`, `formChoice` | A druid form and its color, as on the main character. A form wears nothing, so its `items`, `hide`, `custom` and `sheathe` are left out of the link. |

```json
"compare": [{ "race": 2, "sex": 0, "label": "Level 30", "items": { "chest": 7418, "legs": 7919 },
  "identity": { "firstName": "Velka", "guild": "Ashen Vanguard" }, "anim": "Run" }]
```

## Share links

A share link is the app URL plus `#look=` and the look in three dot-separated parts: `2`, the card, and the body. The card is the base64url encoding of the canonical JSON's `race`, `sex`, `form` and `identity`, the fields a link preview shows. The body is the rest of the canonical JSON, compressed with raw DEFLATE (`fflate`) and base64url-encoded. The card stays uncompressed because the preview function cannot inflate. The fragment never reaches a server.

Links made before 2026-10-26 are the base64url encoding of the whole canonical JSON, with no dots; they always start `ey`, and they still open. Compression shortened a single dressed character from 620 to 463 characters, and the largest look the format allows from 6,311 to 901.

On altrobe.com, Copy link gives the preview form instead: `https://altrobe.com/l/` and the same encoding. Chat apps and social sites read a link's Open Graph tags and never see a fragment, so the look goes in the path. A CloudFront Function on `/l/*` (`infra/functions/look-preview.js`) answers with that look's tags: the name, level, race and class as the title, the guild and faction as the description, and a portrait of the race and sex (`web/public/og/<race>-<sex>.jpg`) as the image. It reads only the card of a compressed link, and checks that every part is base64url. A look longer than the function reads for a card (`MAX_LOOK`, 6,500 characters, set by its CloudFront compute) gets the plain Altrobe preview and is passed on unread, so the link still opens; only links made before compression get that long. It then sends people on to `/shared/<site>#look=` and the same encoding, where `<site>` is the host the link was opened from (or `/shared#look=` without a Referer), so the app opens the look as before and the visit counter can tell shared looks apart (`docs/deployment.md`, "Traffic"). The app also reads a look from a `/l/` path (`lookFromLocation`), for the dev server. Canonical JSON sorts keys at every level and leaves out empty or default fields: `custom` choices equal to the defaults, empty `items`, `hide` and `compare`, and a `front` camera. The same look always encodes to the same link.

## Sheathed weapons

`sheathed: true` puts the weapons away, each by its sheath type: a one-hander or a two-hander on the
back, a dagger or other hip weapon on the hip, a shield on the back. As in game, the main-hand weapon
goes on the left side and the off-hand one on the right, so each is drawn across the body. A ranged weapon
isn't shown when sheathed, as in Classic. Left out of the link when false.

`sheatheOnBack: true` sheathes hip weapons (sheath type 3, such as daggers and most one-handers) on the
back instead, at the one-hand back points, as Forever's option allows; large weapons and shields stay
where they go. It only matters while `sheathed` is true. Left out of the link when false.

## Identity addition

A look may have an `identity` object: who the character is, shown over its head and in its tooltip.
Every field is optional, and the look stays version 1. A viewer from before the addition ignores it
and still draws the outfit.

| Field | Holds |
| --- | --- |
| `firstName`, `lastName` | up to 24 characters each, trimmed. Forever characters have both. |
| `titleId` | a `CharTitles` ID. The title's male or female wording follows the look's `sex`. |
| `guild` | up to 24 characters, trimmed |
| `level` | 1 to 60 |
| `classId` | a `ChrClasses` ID |
| `pvp` | `true` when flagged for PvP; left out otherwise |

Faction is not stored: it follows from the race. A generated name is stored as the name itself, not
the seed that picked it, so a link shows the same name whatever later builds do to the name lists.
Blank text, `pvp: false` and an empty `identity` are left out of the canonical JSON. A field that fails
these rules is dropped with a notice, like any other bad entry.

## Reading a look

Reading is forgiving. Unknown fields are ignored, bad entries are dropped, and each drop is reported as a notice in the app. Only a look that cannot be drawn at all fails: not an object, a `v` below 1 or not an integer, another `game`, or no valid race and sex. A look with no `v` is read as v1, and a look with a higher `v` is read as v1 with its unknown fields ignored.

Against the loaded game data, the app also drops items it has no data for, items in a slot their inventory type does not fit (a one-hander may go in `offhand`), and customization options or choices the character does not have. Each drop comes with a notice.

## Compatibility

Every field added after the first version (`compare` and its entries' `label`, `items`, `hide` and
`custom`, `anim`, `sheathed`, `sheatheOnBack`, `identity`, `spell`, `spellForm`, `spellTwoHand`, `form`, `formChoice`, `mount`) is optional, so older links read the same and the version
stays 1. A viewer that predates a field ignores it, and one that predates the five-character limit
drops `compare` entries past the third.
