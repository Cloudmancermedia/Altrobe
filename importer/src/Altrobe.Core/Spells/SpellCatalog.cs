using System.Text.Json;
using Altrobe.Core.Tables;
using T = Altrobe.Core.Tables.GameTableNames;

namespace Altrobe.Core.Spells;

// A model a spell's kit hangs on the caster or target: on body attachment `Attachment` (-1: the world
// position), scaled, offset and turned as SpellVisualKitModelAttach says.
public sealed record SpellModel(int FileDataId, int Attachment, float Scale, float[] Offset, float[] Rotation);

// One SpellVisualEvent: the kit plays from event `Start` to `End` on `Target` (1 caster, 2 target; kept as
// data, since channel kits put the caster's hand glows on 2). `Anim`: the AnimationData ID it plays, if any.
public sealed record SpellKit(int Kit, int Start, int End, int Target, int? Anim, IReadOnlyList<SpellModel> Models);

// The projectile, for Step 3: model, from and to attachments, speed (yards per second), launch delay and
// minimum flight (seconds), motion and how long it lingers after impact (ms; 0 means the game's default).
public sealed record SpellMissile(int FileDataId, int From, int To, float Speed, float LaunchDelay, float MinDuration, int MotionId, int DecayMs);

// The spell a channel fires each tick (Arcane Missiles' Arcane Missile): from SpellEffect, a periodic
// trigger aura (23) every PeriodMs, with the triggered spell's own visual kits and missile.
public sealed record SpellTrigger(int SpellId, int PeriodMs, IReadOnlyList<SpellKit> Kits, SpellMissile? Missile);

// One ability, its player ranks that share its first rank's visual together. Tree: its skill line's name
// (Arcane, Feral Combat). CastMs from SpellCastTimes, DurationMs from SpellDuration (a channel's or an
// aura's length). Ranged: it fires the bow, gun or crossbow (SpellMisc attribute 0x2). Forms: the druid
// forms (FormCatalog keys) it can be cast in, from SpellShapeshift; NeedsForm when it can't be cast
// unshifted (no attribute 0x80000 in Attributes[2]). ShiftsTo: the form a shapeshift spell turns into.
// Triggered: for a channel, the spell it fires each tick, when that shows something away from the caster.
// OnSelf: it lands on the caster, since no SpellEffect of it reaches an enemy and it flies no missile.
public sealed record SpellInfo(int SpellId, string Name, int ClassId, string Tree, IReadOnlyList<int> Ranks, int CastMs, int DurationMs,
    bool Ranged, IReadOnlyList<string> Forms, bool NeedsForm, string? ShiftsTo, IReadOnlyList<SpellKit> Kits, SpellMissile? Missile,
    SpellTrigger? Triggered = null, bool OnSelf = false);

// The Spell picker's library: every active ability each class learns in its own trees (SkillLine category
// 7), resolved through the game's visual chain: Spell → SpellXSpellVisual → SpellVisualEvent →
// SpellVisualKit → SpellVisualKitEffect (2: a model through SpellVisualKitModelAttach and
// SpellVisualEffectName; 6: an animation through SpellVisualAnim, or its AnimKit's first segment). An
// ability stays when its visual shows something on the caster, or when it is a ranged shot. Sound, camera
// and procedural effects are skipped (Phase 3 — Spell Casts Spec).
public sealed class SpellCatalog
{
    // Kit events whose models the caster shows while casting: precast, cast and channel; and, for an
    // ability with none of those (Shield Wall, the druid's forms), the effect landing on the caster.
    static readonly int[] CasterEvents = [1, 3, 11];
    static readonly int[] LandingEvents = [6, 7];
    const int Caster = 1, ClassCategory = 7, Channel = 11, PeriodicTriggerAura = 23;
    const int PassiveFlag = 0x40, RangedFlag = 0x2, CastableUnshiftedFlag = 0x80000;

    // Class skill lines that are not the class's own casting: Season of Discovery's rune engraving (2851)
    // and its rune list (2853), the hunter's pet training (261), and the explorer imp (2898).
    static readonly HashSet<int> LeftOutLines = [261, 2851, 2853, 2898];

    // SpellEffect.ImplicitTarget values that reach an enemy, from TrinityCore's Targets enum (SharedDefines.h):
    // nearby, targeted, source and destination area, cone, dynamic object and destination enemies.
    static readonly HashSet<int> EnemyTargets = [2, 6, 15, 16, 24, 28, 53, 54];

    // SpellShapeshiftForm IDs to the form Altrobe draws: cat, bear and dire bear (both the bear), travel
    // and moonkin (FormCatalog.Forms).
    static readonly (int Form, string Key)[] FormKeys = [(1, "cat"), (5, "bear"), (8, "bear"), (3, "travel"), (31, "moonkin")];

    // The druid's shapeshift spells by first-rank ID. The form they turn into is in SpellEffect (aura 36),
    // which Altrobe doesn't read, so they are listed here. Aquatic Form has no form Altrobe draws.
    static readonly Dictionary<int, string> Shapeshifts = new() { [768] = "cat", [5487] = "bear", [9634] = "bear", [783] = "travel", [24858] = "moonkin" };

    readonly Dictionary<int, SpellInfo> _byId = [];
    readonly List<SpellInfo> _all = [];
    readonly List<string> _problems = [];

    public SpellCatalog(ITables tables)
    {
        var names = tables.Get(T.SpellName).ToDictionary(r => r.Int("ID"), r => r.Str("Name_lang"));
        var lines = tables.Get(T.SkillLine).Where(r => r.Int("CategoryID") == ClassCategory && !LeftOutLines.Contains(r.Int("ID")))
            .ToDictionary(r => r.Int("ID"), r => r.Str("DisplayName_lang"));
        var abilities = tables.Get(T.SkillLineAbility).Where(r => r.Int("AcquireMethod") != 3 && lines.ContainsKey(r.Int("SkillLine")) && names.ContainsKey(r.Int("Spell"))).ToList();
        // Many talents (Stormstrike, Presence of Mind) learn with ClassMask 0, meaning the skill line's class:
        // SkillRaceClassInfo's mask for it. Mounts and companions (-1, every class) and pet lines (no row) stay out.
        var lineClasses = tables.Get(T.SkillRaceClassInfo).Where(r => r.Int("ClassMask") > 0)
            .GroupBy(r => r.Int("SkillID")).ToDictionary(g => g.Key, g => g.Aggregate(0, (m, r) => m | r.Int("ClassMask")));
        int ClassMask(Row a) => a.Int("ClassMask") != 0 ? a.Int("ClassMask") : lineClasses.GetValueOrDefault(a.Int("SkillLine"));
        var visualOf = tables.Get(T.SpellXSpellVisual).Where(r => r.Int("DifficultyID") == 0)
            .GroupBy(r => r.Int("SpellID")).ToDictionary(g => g.Key, g => g.First().Int("SpellVisualID"));
        var misc = tables.Get(T.SpellMisc).Where(r => r.Int("DifficultyID") == 0).GroupBy(r => r.Int("SpellID")).ToDictionary(g => g.Key, g => g.First());
        var shapeshift = tables.Get(T.SpellShapeshift).GroupBy(r => r.Int("SpellID")).ToDictionary(g => g.Key, g => g.First().Int("ShapeshiftMask", 0));
        var castTimes = tables.Get(T.SpellCastTimes).ToDictionary(r => r.Int("ID"), r => r.Int("Base"));
        var durations = tables.Get(T.SpellDuration).ToDictionary(r => r.Int("ID"), r => r.Int("Duration"));
        var events = tables.Get(T.SpellVisualEvent).ToLookup(r => r.Int("SpellVisualID"));
        var effects = tables.Get(T.SpellVisualKitEffect).ToLookup(r => r.Int("ParentSpellVisualKitID"));
        var attaches = tables.Get(T.SpellVisualKitModelAttach).ToDictionary(r => r.Int("ID"));
        var effectNames = tables.Get(T.SpellVisualEffectName).ToDictionary(r => r.Int("ID"));
        var anims = tables.Get(T.SpellVisualAnim).ToDictionary(r => r.Int("ID"));
        var segments = tables.Get(T.AnimKitSegment).ToLookup(r => r.Int("ParentAnimKitID"));
        var visuals = tables.Get(T.SpellVisual).ToDictionary(r => r.Int("ID"));
        var missiles = tables.Get(T.SpellVisualMissile).ToLookup(r => r.Int("SpellVisualMissileSetID"));
        var periodic = tables.Get(T.SpellEffect).Where(r => r.Int("DifficultyID") == 0 && r.Int("EffectAura") == PeriodicTriggerAura
                && r.Int("EffectTriggerSpell") > 0 && r.Int("EffectAuraPeriod") > 0)
            .GroupBy(r => r.Int("SpellID")).ToDictionary(g => g.Key, g => g.OrderBy(r => r.Int("EffectIndex")).First());
        var reachesEnemy = tables.Get(T.SpellEffect).Where(r => r.Int("DifficultyID") == 0
                && (EnemyTargets.Contains(r.Int("ImplicitTarget", 0)) || EnemyTargets.Contains(r.Int("ImplicitTarget", 1))))
            .Select(r => r.Int("SpellID")).ToHashSet();

        int? AnimOf(int kit)
        {
            foreach (var e in effects[kit].Where(e => e.Int("EffectType") == 6))
            {
                if (!anims.TryGetValue(e.Int("Effect"), out var a)) continue;
                if (a.Int("LoopAnimID") > 0) return a.Int("LoopAnimID");
                if (a.Int("AnimKitID") > 0 && segments[a.Int("AnimKitID")].OrderBy(s => s.Int("OrderIndex")).FirstOrDefault() is { } s) return s.Int("AnimID");
                if (a.Int("InitialAnimID") > 0) return a.Int("InitialAnimID");
            }
            return null;
        }

        List<SpellModel> ModelsOf(int kit) => effects[kit].Where(e => e.Int("EffectType") == 2)
            .Select(e => attaches.GetValueOrDefault(e.Int("Effect")))
            .Where(a => a != null && effectNames.ContainsKey(a.Int("SpellVisualEffectNameID")))
            .Select(a =>
            {
                var name = effectNames[a!.Int("SpellVisualEffectNameID")];
                var scale = (a.Float("Scale") is var s and > 0 ? s : 1) * (name.Float("Scale") is var n and > 0 ? n : 1);
                return new SpellModel(name.Int("ModelFileDataID"), a.Int("AttachmentID"), scale, Pad(a.Floats("Offset")), [a.Float("Yaw"), a.Float("Pitch"), a.Float("Roll")]);
            })
            .Where(m => m.FileDataId > 0)
            .ToList();

        List<SpellKit> KitsOf(int visual) => events[visual].OrderBy(e => e.Int("StartEvent")).ThenBy(e => e.Int("TargetType")).ThenBy(e => e.Int("SpellVisualKitID"))
            .Select(e => new SpellKit(e.Int("SpellVisualKitID"), e.Int("StartEvent"), e.Int("EndEvent"), e.Int("TargetType"), AnimOf(e.Int("SpellVisualKitID")), ModelsOf(e.Int("SpellVisualKitID"))))
            .ToList();

        // The visual's missile, flying at the speed and delays of the spell's SpellMisc row.
        SpellMissile? MissileOf(int visual, Row m)
        {
            var row = visuals.TryGetValue(visual, out var vr) ? missiles[vr.Int("SpellVisualMissileSetID")].FirstOrDefault() : null;
            return row != null && effectNames.TryGetValue(row.Int("SpellVisualEffectNameID"), out var mn) && mn.Int("ModelFileDataID") > 0
                ? new(mn.Int("ModelFileDataID"), row.Int("Attachment"), row.Int("DestinationAttachment"), m.Float("Speed"),
                    m.Float("LaunchDelay"), m.Float("MinDuration"), row.Int("SpellMissileMotionID"), row.Int("DecayTimeAfterImpact"))
                : null;
        }

        // A channel's periodic trigger, kept when the triggered spell flies a missile or lands something on the target.
        SpellTrigger? TriggerOf(int spell, IReadOnlyList<SpellKit> kits)
        {
            if (!kits.Any(k => k.Start == Channel) || !periodic.TryGetValue(spell, out var effect)) return null;
            var id = effect.Int("EffectTriggerSpell");
            if (!visualOf.TryGetValue(id, out var visual) || visual == 0 || misc.GetValueOrDefault(id) is not { } m) return null;
            var trigger = new SpellTrigger(id, effect.Int("EffectAuraPeriod"), KitsOf(visual), MissileOf(visual, m));
            return trigger.Missile != null || trigger.Kits.Any(LandsOnEnemy) ? trigger : null;
        }

        foreach (var classId in abilities.Select(ClassMask).Distinct().SelectMany(ClassIds).Distinct().Order())
        {
            var bit = 1 << (classId - 1);
            var resolved = new List<SpellInfo>();
            // One ability per name: a rank can sit on more than one row, and on more than one tree.
            foreach (var rows in abilities.Where(a => (ClassMask(a) & bit) != 0).GroupBy(a => names[a.Int("Spell")]))
            {
                var ids = rows.Select(a => a.Int("Spell")).Distinct().Order().ToList();
                var id = ids[0];
                var m = misc.GetValueOrDefault(id);
                if (m == null || (m.Int("Attributes", 0) & PassiveFlag) != 0 || !visualOf.TryGetValue(id, out var visual) || visual == 0) continue;
                var ranged = (m.Int("Attributes", 0) & RangedFlag) != 0;
                var kits = KitsOf(visual);
                if (!ranged && !kits.Any(k => ShowsOnCaster(k))) continue;
                var missile = MissileOf(visual, m);
                var mask = shapeshift.GetValueOrDefault(id);
                var forms = FormKeys.Where(f => (mask & (1 << (f.Form - 1))) != 0).Select(f => f.Key).Distinct().ToList();
                var tree = lines[rows.First(r => r.Int("Spell") == id).Int("SkillLine")];
                // A negative cast time (Arcane Shot's -1000000) marks a ranged shot: instant here.
                var spell = new SpellInfo(id, names[id], classId, tree, ids.Where(r => visualOf.GetValueOrDefault(r) == visual).ToList(),
                    Math.Max(0, castTimes.GetValueOrDefault(m.Int("CastingTimeIndex"))), durations.GetValueOrDefault(m.Int("DurationIndex")),
                    ranged, forms, forms.Count > 0 && (m.Int("Attributes", 2) & CastableUnshiftedFlag) == 0, Shapeshifts.GetValueOrDefault(id), kits, missile, TriggerOf(id, kits),
                    !ranged && missile == null && !reachesEnemy.Contains(id));
                resolved.Add(spell);
                _byId[id] = spell;
            }
            if (resolved.Count == 0) _problems.Add($"class {classId} has no spells with a visual");
            _all.AddRange(resolved.OrderBy(s => s.Tree, StringComparer.Ordinal).ThenBy(s => s.Name, StringComparer.Ordinal));
        }
    }

    // What the caster shows of a kit: precast, cast and channel kits with an animation or a model, and
    // effects landing on the caster with a model.
    static bool ShowsOnCaster(SpellKit k) =>
        (CasterEvents.Contains(k.Start) && (k.Target == Caster || k.Start == 11) && (k.Anim != null || k.Models.Count > 0))
        || (LandingEvents.Contains(k.Start) && k.Target == Caster && k.Models.Count > 0);

    // What lands on the enemy: impact and aura kits on the target with a model.
    static bool LandsOnEnemy(SpellKit k) => LandingEvents.Contains(k.Start) && k.Target != Caster && k.Models.Count > 0;

    static IEnumerable<int> ClassIds(int mask) => Enumerable.Range(1, 31).Where(c => (mask & (1 << (c - 1))) != 0);

    static float[] Pad(float[] v) => [v.ElementAtOrDefault(0), v.ElementAtOrDefault(1), v.ElementAtOrDefault(2)];

    public SpellInfo? Get(int spellId) => _byId.GetValueOrDefault(spellId);

    // Every ability, by class, then tree, then name.
    public IReadOnlyList<SpellInfo> All => _all;

    public IReadOnlyList<SpellInfo> ForClass(int classId) => _all.Where(s => s.ClassId == classId).ToList();

    // Model files the caster shows while casting, ascending: precast, cast and channel kits, and effects
    // landing on the caster.
    public IReadOnlyList<int> CasterModels() => _all.SelectMany(s => s.Kits).Where(k => ShowsOnCaster(k))
        .SelectMany(k => k.Models.Select(m => m.FileDataId)).Distinct().Order().ToList();

    // Model files shown away from the caster, ascending (Step 3): the missile, and what lands on the
    // enemy (impact and aura kits on the target); a channel's triggered spell's too.
    public IReadOnlyList<int> EnemyModels() => _all.SelectMany(s => new[] { s.Missile, s.Triggered?.Missile }).Select(m => m?.FileDataId ?? 0).Where(id => id > 0)
        .Concat(_all.SelectMany(s => s.Kits.Concat(s.Triggered?.Kits ?? [])).Where(LandsOnEnemy).SelectMany(k => k.Models.Select(m => m.FileDataId)))
        .Distinct().Order().ToList();

    // What is wrong with the library in this build: a class that learns abilities but has none with a
    // visual. The bake fails on any (Phase 3 — Spell Casts Spec).
    public IReadOnlyList<string> Problems() => _problems;
}
