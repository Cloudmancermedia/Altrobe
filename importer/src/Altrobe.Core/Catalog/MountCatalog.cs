using Altrobe.Core.Resolve;
using Altrobe.Core.Tables;
using T = Altrobe.Core.Tables.GameTableNames;

namespace Altrobe.Core.Catalog;

// A mount any character can ride: its creature model, the textures for its skin slots (M2 texture types
// 11 to 13, in order; 0 where the display leaves a slot empty), and the scale the game draws it at.
public sealed record MountChoice(int MountId, string Name, int ModelFileDataId, IReadOnlyList<int> Textures, double Scale);

// Every mount, and the animations of each mount model, by FileDataID.
public sealed record MountSet(IReadOnlyList<MountChoice> Mounts, IReadOnlyDictionary<int, IReadOnlyList<AnimationInfo>> Animations);

// Mounts from the game's Mount table, each drawn by its first MountXDisplay. Race, faction and class
// don't limit them: any character can ride any mount.
public sealed class MountCatalog(ITables t)
{
    const string SummonPrefix = "Summon ", Placeholder = "[PH]";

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
            drawn.Add((display.Int("ID"), new MountChoice(mount.Int("ID"), name, model.Int("FileDataID"), textures, scale)));
        }

        // Some mounts are one display under two IDs (Forever's two White Stallions): offer it once.
        return drawn.GroupBy(d => d.displayId).Select(g => g.MinBy(d => d.mount.MountId).mount)
            .OrderBy(m => m.Name, StringComparer.Ordinal).ThenBy(m => m.MountId).ToList();
    }
}
