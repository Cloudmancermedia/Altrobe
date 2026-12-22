using System.Text.Json.Serialization;
using Altrobe.Core.Convert;
using Altrobe.Core.Resolve;
using Altrobe.Core.Tables;
using T = Altrobe.Core.Tables.GameTableNames;

namespace Altrobe.Core.Catalog;

// A mount any character can ride: its creature model, the textures for its skin slots (M2 texture types
// 11 to 13, in order; 0 where the display leaves a slot empty), and the scale the game draws it at.
// NewInForever: Classic Era doesn't have the spell it comes from. Locked: its model file can't be read
// from this build: Blizzard ships unreleased models encrypted until a patch adds the key (the Devilsaur,
// Druid Moose and Warden Saber models on 1.60.1.71139). Both written only when true.
public sealed record MountChoice(int MountId, string Name, int ModelFileDataId, IReadOnlyList<int> Textures, double Scale)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] public bool NewInForever { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] public bool Locked { get; init; }
    // Which of its rider's CharacterLook.MountScaleOther values scales it (CreatureModelData.MountScaleOtherIndex).
    public int MountScaleOtherIndex { get; init; }
}

// Every mount, and the animations of each mount model, by FileDataID.
public sealed record MountSet(IReadOnlyList<MountChoice> Mounts, IReadOnlyDictionary<int, IReadOnlyList<AnimationInfo>> Animations);

// Mounts from the game's Mount table, each drawn by its first MountXDisplay. Race, faction and class
// don't limit them: any character can ride any mount. classicSpells: the mount spells Classic Era has,
// by default the shipped list: Forever's Mount.SourceSpellIDs that Classic Era 1.15.9.70576's SpellName
// has (read from the local install on 2026-12-13). Recheck it when Classic Era patches. Classic Era's
// own Mount table is empty, and its spell IDs run past Forever's new ones, so no highest ID splits them.
public sealed class MountCatalog(ITables t, IReadOnlySet<int>? classicSpells = null)
{
    readonly IReadOnlySet<int> _classicSpells = classicSpells ?? SetCatalog.Resource<HashSet<int>>("Catalog/classic-era-mount-spells.json");
    const string SummonPrefix = "Summon ", Placeholder = "[PH]";

    // What a mount does under its rider: moving, the jump in its parts (the viewer plays them as one) and
    // the rear-up. Mounts never fight, take hits or die with a rider on, so the rest are left out.
    public static readonly IReadOnlyList<int> Animations = [.. new[] {
        "Stand", "Walk", "Run", "Walkbackwards", "ShuffleLeft", "ShuffleRight", "Sprint", "JumpStart", "Jump", "JumpEnd", "JumpLandRun",
        "MountSpecial",
    }.Select(n => Enumerable.Range(0, AnimationNames.Count).First(i => AnimationNames.Name(i) == n))];

    // Each model's animations cut to Animations. A model keeps its entry even with none left, so it isn't marked locked.
    public static IReadOnlyDictionary<int, IReadOnlyList<AnimationInfo>> Offered(IReadOnlyDictionary<int, IReadOnlyList<AnimationInfo>> animations) =>
        animations.ToDictionary(m => m.Key, m => (IReadOnlyList<AnimationInfo>)[.. m.Value.Where(a => Animations.Contains(a.Id))]);

    // Marks the mounts whose model has no entry in `animations`, the models that couldn't be read
    // (BuildSession.ClassicAnimationsAsync lists every model it reads, with no animations or many).
    public static IReadOnlyList<MountChoice> MarkLocked(IReadOnlyList<MountChoice> mounts, IReadOnlyDictionary<int, IReadOnlyList<AnimationInfo>> animations) =>
        [.. mounts.Select(m => animations.ContainsKey(m.ModelFileDataId) ? m : m with { Locked = true })];

    public IReadOnlyList<MountChoice> All()
    {
        if (!t.Has(T.Mount) || !t.Has(T.MountXDisplay)) return [];
        var mounts = t.Get(T.Mount).ById();
        var displays = t.Get(T.CreatureDisplayInfo).ById();
        var models = t.Get(T.CreatureModelData).ById();

        var drawn = new List<(int displayId, MountChoice mount)>();
        foreach (var x in t.Get(T.MountXDisplay).OrderBy(x => x.Int("ID")))
        {
            // Retail rows for mounts Forever's Mount table doesn't have, and a mount's later displays.
            if (!mounts.TryGetValue(x.Int("MountID"), out var mount) || drawn.Any(d => d.mount.MountId == mount.Int("ID"))) continue;
            var name = mount.Str("Name_lang");
            if (name.StartsWith(Placeholder, StringComparison.Ordinal)) continue;
            if (!displays.TryGetValue(x.Int("CreatureDisplayInfoID"), out var display) || !models.TryGetValue(display.Int("ModelID"), out var model)) continue;
            // A model with no mount height has no seat to put a rider on (Translocation is a portal).
            if (model.Float("MountHeight") <= 0) continue;
            if (name.StartsWith(SummonPrefix, StringComparison.Ordinal)) name = name[SummonPrefix.Length..];
            var textures = display.Ints("TextureVariationFileDataID").Concat(new int[3]).Take(3).ToList();
            var scale = (double)display.Float("CreatureModelScale") * model.Float("ModelScale");
            drawn.Add((display.Int("ID"), new MountChoice(mount.Int("ID"), name, model.Int("FileDataID"), textures, scale)
            {
                NewInForever = !_classicSpells.Contains(mount.Int("SourceSpellID")),
                MountScaleOtherIndex = model.Int("MountScaleOtherIndex"),
            }));
        }

        // Some mounts are one display under two IDs (Forever's two White Stallions): offer it once.
        return drawn.GroupBy(d => d.displayId).Select(g => g.MinBy(d => d.mount.MountId).mount)
            .OrderBy(m => m.Name, StringComparer.Ordinal).ThenBy(m => m.MountId).ToList();
    }
}
