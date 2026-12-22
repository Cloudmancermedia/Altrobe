using Altrobe.Core.Spells;
using Altrobe.Core.Tables;
using static Altrobe.Core.Tests.Fake;
using T = Altrobe.Core.Tables.GameTableNames;

namespace Altrobe.Core.Tests;

// Spells as the game data builds their visuals (Phase 3 — Spell Casts Spec). Made-up rows, shaped like
// build 1.60.1.71139's unless a test says otherwise.
public class SpellCatalogTests
{
    const int Mage = 8, Rogue = 4, Hunter = 3, Druid = 11;
    // Skill lines (SkillLine.ID) the fixtures use, with their tree names. 2851 is Season of Discovery's
    // rune engraving and 261 the hunter's pet training; 136 is a weapon skill (category 6).
    static readonly (int Id, string Name, int Category)[] Lines =
        [(237, "Arcane", 7), (8, "Fire", 7), (6, "Frost", 7), (38, "Combat", 7), (163, "Marksmanship", 7), (134, "Feral Combat", 7),
         (574, "Balance", 7), (2851, "Engraving", 7), (261, "Beast Training", 7), (136, "Staves", 6), (777, "Mounts", 7), (210, "Pet - Bear", 7)];
    const int Passive = 0x40, Ranged = 0x2, CastableUnshifted = 0x80000;

    sealed class Fixture
    {
        readonly InMemoryTables _t = new();
        int _next = 1000;
        int Next() => _next++;

        public Fixture()
        {
            foreach (var (id, name, category) in Lines) _t.Add(T.SkillLine, R(("ID", id), ("DisplayName_lang", name), ("CategoryID", category)));
        }

        // A player spell: its name, the class and skill line that learn it, its visual, cast time, duration
        // and flags (SpellMisc.Attributes[0] and [2]).
        public Fixture Spell(int id, string name, int classId, int visual, int castMs = 0, int durationMs = 0, int acquireMethod = 2, float speed = 0,
            int line = 237, int attr0 = 0, int attr2 = 0, int? classMask = null)
        {
            _t.Add(T.SpellName, R(("ID", id), ("Name_lang", name)))
                .Add(T.SkillLineAbility, R(("ID", Next()), ("SkillLine", line), ("Spell", id), ("ClassMask", classMask ?? 1 << (classId - 1)), ("AcquireMethod", acquireMethod)))
                .Add(T.SpellXSpellVisual, R(("ID", Next()), ("SpellID", id), ("SpellVisualID", visual), ("DifficultyID", 0)));
            var cast = Next(); var duration = Next();
            _t.Add(T.SpellCastTimes, R(("ID", cast), ("Base", castMs)))
                .Add(T.SpellDuration, R(("ID", duration), ("Duration", durationMs)))
                .Add(T.SpellMisc, R(("ID", Next()), ("SpellID", id), ("DifficultyID", 0), ("CastingTimeIndex", cast), ("DurationIndex", duration), ("Speed", speed),
                    ("LaunchDelay", 0f), ("MinDuration", 0f), ("Attributes", new[] { attr0, 0, attr2 })));
            return this;
        }

        // The classes that have a skill line (SkillRaceClassInfo.ClassMask; -1 is every class).
        public Fixture LineClasses(int line, int classMask)
        {
            _t.Add(T.SkillRaceClassInfo, R(("ID", Next()), ("SkillID", line), ("RaceMask", 0), ("ClassMask", classMask)));
            return this;
        }

        // The forms a spell can be cast in (SpellShapeshift.ShapeshiftMask, bit n-1 for form n).
        public Fixture Shapeshift(int spell, int mask)
        {
            _t.Add(T.SpellShapeshift, R(("ID", Next()), ("SpellID", spell), ("ShapeshiftMask", new[] { mask, 0 }), ("ShapeshiftExclude", new[] { 0, 0 })));
            return this;
        }
        // An event of a visual: its kit, with an animation (loop or AnimKit) and models on attachments.
        public Fixture Event(int visual, int start, int end, int target, int kit, int loopAnim = 0, int animKitFirst = 0, params (int fdid, int attachment)[] models)
        {
            _t.Add(T.SpellVisualEvent, R(("ID", Next()), ("SpellVisualID", visual), ("StartEvent", start), ("EndEvent", end), ("TargetType", target), ("SpellVisualKitID", kit)));
            if (loopAnim != 0 || animKitFirst != 0)
            {
                var anim = Next(); var animKit = animKitFirst != 0 ? Next() : 0;
                _t.Add(T.SpellVisualAnim, R(("ID", anim), ("InitialAnimID", -1), ("LoopAnimID", loopAnim == 0 ? -1 : loopAnim), ("AnimKitID", animKit)))
                    .Add(T.SpellVisualKitEffect, R(("ID", Next()), ("ParentSpellVisualKitID", kit), ("EffectType", 6), ("Effect", anim)));
                if (animKit != 0)
                    _t.Add(T.AnimKitSegment, R(("ID", Next()), ("ParentAnimKitID", animKit), ("OrderIndex", 0), ("AnimID", animKitFirst)));
            }
            foreach (var (fdid, attachment) in models)
            {
                var name = Next(); var attach = Next();
                _t.Add(T.SpellVisualEffectName, R(("ID", name), ("ModelFileDataID", fdid), ("Scale", 1f)))
                    .Add(T.SpellVisualKitModelAttach, R(("ID", attach), ("ParentSpellVisualKitID", kit), ("SpellVisualEffectNameID", name),
                        ("AttachmentID", attachment), ("Scale", 0.9f), ("Offset", new[] { 0f, 0f, 0.5f }), ("Yaw", 0f), ("Pitch", 0f), ("Roll", 0f)))
                    .Add(T.SpellVisualKitEffect, R(("ID", Next()), ("ParentSpellVisualKitID", kit), ("EffectType", 2), ("Effect", attach)));
            }
            // A sound (effect type 5) on every kit, which the resolver skips.
            _t.Add(T.SpellVisualKitEffect, R(("ID", Next()), ("ParentSpellVisualKitID", kit), ("EffectType", 5), ("Effect", 1)));
            return this;
        }

        public Fixture Missile(int visual, int set, int fdid, int from, int to)
        {
            var name = Next();
            _t.Add(T.SpellVisual, R(("ID", visual), ("SpellVisualMissileSetID", set)))
                .Add(T.SpellVisualEffectName, R(("ID", name), ("ModelFileDataID", fdid), ("Scale", 1f)))
                .Add(T.SpellVisualMissile, R(("ID", Next()), ("SpellVisualMissileSetID", set), ("SpellVisualEffectNameID", name), ("Attachment", from),
                    ("DestinationAttachment", to), ("SpellMissileMotionID", 0), ("DecayTimeAfterImpact", 0)));
            return this;
        }

        // A periodic aura (SpellEffect): EffectAura 23 fires `trigger` every `periodMs` while it lasts.
        public Fixture Effect(int spell, int aura, int trigger, int periodMs)
        {
            _t.Add(T.SpellEffect, R(("ID", Next()), ("SpellID", spell), ("DifficultyID", 0), ("EffectIndex", 0), ("Effect", 6), ("EffectAura", aura),
                ("EffectAuraPeriod", periodMs), ("EffectTriggerSpell", trigger)));
            return this;
        }

        // One of a spell's effects and the units it reaches (SpellEffect.ImplicitTarget[0] and [1]).
        public Fixture Targets(int spell, int index, int first, int second = 0)
        {
            _t.Add(T.SpellEffect, R(("ID", Next()), ("SpellID", spell), ("DifficultyID", 0), ("EffectIndex", index), ("Effect", 6), ("ImplicitTarget", new[] { first, second })));
            return this;
        }

        // A spell no class learns, with only a visual and SpellMisc (speed), as triggered spells are.
        public Fixture Triggered(int id, string name, int visual, float speed)
        {
            _t.Add(T.SpellName, R(("ID", id), ("Name_lang", name)))
                .Add(T.SpellXSpellVisual, R(("ID", Next()), ("SpellID", id), ("SpellVisualID", visual), ("DifficultyID", 0)))
                .Add(T.SpellMisc, R(("ID", Next()), ("SpellID", id), ("DifficultyID", 0), ("CastingTimeIndex", 0), ("DurationIndex", 0), ("Speed", speed),
                    ("LaunchDelay", 0f), ("MinDuration", 0f), ("Attributes", new[] { 0, 0, 0 })));
            return this;
        }

        public SpellCatalog Build() => new(_t);
    }

    // Fireball rank 1 (133) and rank 2 (143) share visual 67: precast on 1-2, cast on 3-13, impact on 6.
    static Fixture Fireball() => new Fixture()
        .Spell(133, "Fireball", Mage, 67, castMs: 1500, speed: 24, line: 8).Spell(143, "Fireball", Mage, 67, castMs: 2000, speed: 24, line: 8)
        .Event(67, 1, 2, 1, 30, loopAnim: 51, models: [(166120, 21), (166120, 22)])
        .Event(67, 3, 13, 1, 38, loopAnim: 53, models: [(166110, 21), (166110, 22)])
        .Event(67, 6, 13, 2, 286, loopAnim: 9, models: [(166583, 34)])
        .Missile(67, 9834, 166129, 38, 34);

    // Presence of Mind and Stormstrike learn with SkillLineAbility.ClassMask 0: the tree's class comes
    // from SkillRaceClassInfo. Mounts are every class's (-1) and pet lines have no row; neither counts.
    [Fact]
    public void AnAbilityWithNoClassMaskBelongsToItsTreesClass()
    {
        var catalog = new Fixture()
            .Spell(12043, "Presence of Mind", Mage, 70, classMask: 0).Event(70, 3, 13, 1, 71, loopAnim: 53)
            .Spell(458, "Brown Horse", Mage, 72, classMask: 0, line: 777).Event(72, 3, 13, 1, 73, loopAnim: 53)
            .Spell(16827, "Claw", Mage, 74, classMask: 0, line: 210).Event(74, 3, 13, 1, 75, loopAnim: 53)
            .LineClasses(237, 1 << (Mage - 1)).LineClasses(777, -1)
            .Build();
        Assert.Equal(["Presence of Mind"], catalog.ForClass(Mage).Select(s => s.Name));
        Assert.Equal("Arcane", catalog.Get(12043)!.Tree);
    }

    [Fact]
    public void ASpellsVisualFollowsTheChainToItsKitsAnimationsModelsAndMissile()
    {
        var fireball = Fireball().Build().Get(133)!;
        Assert.Equal(("Fireball", Mage, "Fire", 1500), (fireball.Name, fireball.ClassId, fireball.Tree, fireball.CastMs));
        Assert.Equal([133, 143], fireball.Ranks);
        Assert.Equal([(1, 2, 1, 51), (3, 13, 1, 53), (6, 13, 2, 9)], fireball.Kits.Select(k => (k.Start, k.End, k.Target, k.Anim ?? 0)));
        var cast = fireball.Kits[1];
        Assert.Equal([(166110, 21), (166110, 22)], cast.Models.Select(m => (m.FileDataId, m.Attachment)));
        Assert.Equal(0.9f, cast.Models[0].Scale, 3);
        Assert.Equal([0f, 0f, 0.5f], cast.Models[0].Offset);
        Assert.Equal((166129, 38, 34, 24f), (fireball.Missile!.FileDataId, fireball.Missile.From, fireball.Missile.To, fireball.Missile.Speed));
    }

    [Fact]
    public void AnAnimKitGivesItsFirstSegmentsAnimation()
    {
        // Kick: the cast kit's animation is an AnimKit whose first segment plays Kick (95).
        var kick = new Fixture().Spell(1766, "Kick", Rogue, 90, line: 38).Event(90, 3, 13, 1, 162, animKitFirst: 95).Build().Get(1766)!;
        Assert.Equal(95, kick.Kits.Single().Anim);
        Assert.Null(kick.Missile);
    }

    [Fact]
    public void RanksLeaveOutRowsThatAreNotPlayerRanks()
    {
        // AcquireMethod 3 marks triggered spells and Season of Discovery copies, such as Lightning Bolt 408439.
        var catalog = Fireball().Spell(408439, "Fireball", Mage, 192758, acquireMethod: 3, line: 8).Build();
        Assert.Equal([133, 143], catalog.Get(133)!.Ranks);
        Assert.Null(catalog.Get(408439));
        Assert.Empty(catalog.Problems());
    }

    [Fact]
    public void ARankWithAnotherVisualIsLeftOut()
    {
        // Polymorph's later ranks turn the target into other animals: the ability keeps its first rank's look.
        var catalog = Fireball().Spell(145, "Fireball", Mage, 999, line: 8).Build();
        Assert.Equal([133, 143], catalog.Get(133)!.Ranks);
        Assert.Empty(catalog.Problems());
    }

    [Fact]
    public void TheLibraryIsEveryActiveClassAbilityWithAVisualByTreeThenName()
    {
        var catalog = Fireball()
            .Spell(116, "Frostbolt", Mage, 13, castMs: 1500, line: 6).Event(13, 3, 13, 1, 40, loopAnim: 53)
            .Spell(1449, "Arcane Explosion", Mage, 14, line: 237).Event(14, 3, 13, 1, 41, loopAnim: 54)
            .Spell(30482, "Arcane Missiles", Mage, 15, line: 237).Event(15, 11, 12, 2, 42, loopAnim: 124)
            // Left out: a passive, one with no visual, one whose visual shows nothing on the caster, a rune
            // engraving and a weapon skill.
            .Spell(11071, "Frostbite", Mage, 16, line: 6, attr0: Passive).Event(16, 3, 13, 1, 43, loopAnim: 53)
            .Spell(1953, "Blink", Mage, 0, line: 237)
            .Spell(2139, "Counterspell", Mage, 17, line: 237).Event(17, 6, 13, 2, 44, models: [(1, 34)])
            .Spell(410000, "Engrave Gloves - Ice Lance", Mage, 18, castMs: 3000, line: 2851).Event(18, 3, 13, 1, 45, loopAnim: 123)
            .Spell(227, "Staves", Mage, 19, line: 136).Event(19, 3, 13, 1, 46, loopAnim: 53)
            .Build();
        Assert.Equal([("Arcane", "Arcane Explosion"), ("Arcane", "Arcane Missiles"), ("Fire", "Fireball"), ("Frost", "Frostbolt")],
            catalog.ForClass(Mage).Select(s => (s.Tree, s.Name)));
        Assert.Equal(catalog.ForClass(Mage), catalog.All);
        Assert.Empty(catalog.ForClass(Rogue));
    }

    [Fact]
    public void CasterModelsAreThePrecastCastAndChannelOnes()
    {
        // The impact kit's model (166583) lands on the target: EnemyModels.
        Assert.Equal([166110, 166120], Fireball().Build().CasterModels());
    }

    [Fact]
    public void EnemyModelsAreTheMissileAndWhatLandsOnTheTarget()
    {
        Assert.Equal([166129, 166583], Fireball().Build().EnemyModels());
    }

    // Arcane Missiles (5143) channels for 3 s; its aura (23) fires Arcane Missile (7268) each second, which
    // flies from the caster (-1) to the chest at 20 yards a second and lands on the target (kit 419).
    static Fixture ArcaneMissiles() => new Fixture()
        .Spell(5143, "Arcane Missiles", Mage, 225, durationMs: 3000).Event(225, 11, 12, 2, 729, loopAnim: 124, models: [(166526, 21), (166526, 22)])
        .Effect(5143, 23, 7268, 1000)
        .Triggered(7268, "Arcane Missile", 268, 20).Event(268, 3, 13, 1, 4509).Event(268, 6, 13, 2, 419, models: [(166530, 34)])
        .Missile(268, 9932, 166531, -1, 34);

    [Fact]
    public void AChannelNamesTheSpellItFiresEachTick()
    {
        var missiles = ArcaneMissiles().Build().Get(5143)!;
        var t = missiles.Triggered!;
        Assert.Equal((7268, 1000), (t.SpellId, t.PeriodMs));
        Assert.Equal((166531, -1, 34, 20f), (t.Missile!.FileDataId, t.Missile.From, t.Missile.To, t.Missile.Speed));
        Assert.Equal([(6, 2, 166530)], t.Kits.Where(k => k.Models.Count > 0).SelectMany(k => k.Models.Select(m => (k.Start, k.Target, m.FileDataId))));
        // The triggered missile and what it lands are drawn away from the caster.
        Assert.Equal([166530, 166531], ArcaneMissiles().Build().EnemyModels());
    }

    [Fact]
    public void OnlyAChannelFiresATriggeredSpell()
    {
        // Abolish Disease is a periodic aura on its target, not a channel; and a trigger with no visual shows nothing.
        var catalog = Fireball().Effect(133, 23, 7268, 1000).Triggered(7268, "Arcane Missile", 268, 20).Missile(268, 9932, 166531, -1, 34)
            .Spell(1515, "Tame Beast", Hunter, 300, durationMs: 20000, line: 163).Event(300, 11, 12, 1, 800, loopAnim: 124).Effect(1515, 23, 13535, 20000)
            .Build();
        Assert.Null(catalog.Get(133)!.Triggered);
        Assert.Null(catalog.Get(1515)!.Triggered);
    }

    [Fact]
    public void AnAbilityWhoseOnlyEffectIsOnTheCasterIsKept()
    {
        // Shield Wall and the druid's forms show their effect on the caster as it lands (event 6 or 7, target 1).
        var catalog = new Fixture().Spell(871, "Shield Wall", Rogue, 345, line: 38).Event(345, 6, 13, 1, 500, models: [(2, 0)]).Build();
        Assert.Equal(["Shield Wall"], catalog.All.Select(s => s.Name));
        Assert.Equal([2], catalog.CasterModels());
    }

    [Fact]
    public void ASpellLandsOnTheCasterWhenNoneOfItsEffectsReachesAnEnemy()
    {
        // TrinityCore's Targets: 1 the caster, 21 an ally, 6 an enemy, 15 enemies around a point, 22 the caster's position.
        var catalog = new Fixture()
            .Spell(642, "Divine Shield", Mage, 70).Event(70, 7, 8, 1, 71, models: [(165961, 19)]).Targets(642, 0, 1).Targets(642, 1, 1)
            .Spell(17, "Power Word: Shield", Mage, 72).Event(72, 7, 8, 1, 73, models: [(166342, 19)]).Targets(17, 0, 21)
            .Spell(686, "Shadow Bolt", Mage, 74).Event(74, 6, 13, 1, 75, models: [(165890, 34)]).Targets(686, 0, 6)
            .Spell(6343, "Thunder Clap", Mage, 76).Event(76, 6, 13, 1, 77, models: [(166496, 34)]).Targets(6343, 0, 22, 15)
            .Spell(1953, "Blink", Mage, 78).Event(78, 6, 13, 1, 79, models: [(1, 0)])
            .Build();
        Assert.Equal([true, true, false, false, true], new[] { 642, 17, 686, 6343, 1953 }.Select(id => catalog.Get(id)!.OnSelf));
    }

    [Fact]
    public void ARangedShotIsMarkedAndKeptWithoutACasterKit()
    {
        // Arcane Shot's visual only lands on the target; SpellMisc's ranged flag says it fires the bow or gun.
        var shot = new Fixture().Spell(3044, "Arcane Shot", Hunter, 3299, line: 163, attr0: Ranged).Event(3299, 6, 13, 2, 600, models: [(3, 34)]).Build().Get(3044)!;
        Assert.True(shot.Ranged);
        Assert.False(new Fixture().Spell(1, "x", Hunter, 2, line: 163).Event(2, 3, 13, 1, 3, loopAnim: 53).Build().Get(1)!.Ranged);
    }

    [Fact]
    public void PetTrainingIsLeftOut()
    {
        var catalog = new Fixture().Spell(2649, "Growl", Hunter, 107, line: 261).Event(107, 3, 13, 1, 700, loopAnim: 53).Build();
        Assert.Empty(catalog.All);
    }

    [Fact]
    public void ADruidAbilityNamesTheFormsItIsCastInAndWhetherItNeedsOne()
    {
        var catalog = new Fixture()
            // Claw: cat only (form 1). Maul: bear or dire bear (forms 5 and 8), shown as the bear.
            .Spell(1082, "Claw", Druid, 3882, line: 134).Event(3882, 3, 13, 1, 800, loopAnim: 174).Shapeshift(1082, 0x1)
            .Spell(6807, "Maul", Druid, 166, line: 134).Event(166, 3, 13, 1, 801, loopAnim: 178).Shapeshift(6807, 0x90)
            // Wrath: moonkin (form 31), and castable unshifted.
            .Spell(5176, "Wrath", Druid, 3860, castMs: 1500, line: 574, attr2: CastableUnshifted).Event(3860, 3, 13, 1, 802, loopAnim: 53).Shapeshift(5176, 0x40000000)
            // Cat Form turns the druid into a cat.
            .Spell(768, "Cat Form", Druid, 4228, line: 134).Event(4228, 6, 13, 1, 803, models: [(4, 0)])
            .Build();
        string Of(int id) => catalog.Get(id) is { } s ? $"{string.Join(",", s.Forms)} {s.NeedsForm} {s.ShiftsTo ?? "-"}" : "missing";
        Assert.Equal("cat True -", Of(1082));
        Assert.Equal("bear True -", Of(6807));
        Assert.Equal("moonkin False -", Of(5176));
        Assert.Equal(" False cat", Of(768));
    }

    [Fact]
    public void AClassWithAbilitiesButNoneInTheLibraryIsAProblem()
    {
        // The bake fails rather than ship a class with an empty list, as a table layout change could cause.
        var catalog = Fireball().Spell(1766, "Kick", Rogue, 0, line: 38).Build();
        Assert.Equal(["class 4 has no spells with a visual"], catalog.Problems());
    }

    [Fact]
    public void ANegativeCastTimeIsInstant()
    {
        // Arcane Shot's SpellCastTimes.Base is -1000000 on 1.60.1.70425: a ranged shot, not a cast.
        var shot = new Fixture().Spell(3044, "Arcane Shot", Hunter, 3299, castMs: -1000000, line: 163, attr0: Ranged).Build().Get(3044)!;
        Assert.Equal(0, shot.CastMs);
    }

    [Fact]
    public void RowsReadFloatsAndFloatArrays()
    {
        var row = new Row(R(("Scale", 0.9f), ("Offset", new[] { 1f, 2f, 3f })));
        Assert.Equal(0.9f, row.Float("Scale"), 3);
        Assert.Equal([1f, 2f, 3f], row.Floats("Offset"));
        Assert.Equal(0f, row.Float("Missing"));
    }
}
