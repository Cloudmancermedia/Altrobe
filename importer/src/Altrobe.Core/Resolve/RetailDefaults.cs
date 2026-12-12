// What retail shows by default for the geoset groups Forever dropped the options for.
//
// Forever's HD bodies are retail's meshes, and they keep the pieces of every retail option: the
// female Tauren's headdress, necklace and flower (issue #64), the Orc's earrings, the Night Elf's
// eyesight. Forever deleted many of those options, and with them any word on what the group shows.
// Retail's own default choice for the option says it: "None" for jewelry, the normal part for a body
// part. For each ChrModel, a group that some retail option names and no Forever option for the same
// model names takes the geoset of retail's default choice (variant 0 hides the group).
//
// Computed once from local installs of both games (`Altrobe.Server retail-defaults`) and shipped as
// retail-defaults.json, so neither the local app nor the hosted bake needs retail. Models retail
// lacks (the SD bodies, the Skyborne) get nothing here and keep LookResolver's reset rule.

using System.Text.Json;
using Altrobe.Core.Tables;

namespace Altrobe.Core.Resolve;

public sealed class RetailDefaults
{
    const string ResourceName = "Resolve/retail-defaults.json";
    static readonly IReadOnlyDictionary<int, int> None = new Dictionary<int, int>();

    public static readonly RetailDefaults Empty = new(new Dictionary<int, IReadOnlyDictionary<int, int>>());

    readonly IReadOnlyDictionary<int, IReadOnlyDictionary<int, int>> _byModel;

    public RetailDefaults(IReadOnlyDictionary<int, IReadOnlyDictionary<int, int>> byModel) => _byModel = byModel;

    // Geoset group -> geoset to show, for one ChrModel.
    public IReadOnlyDictionary<int, int> For(int chrModelId) => _byModel.GetValueOrDefault(chrModelId) ?? None;

    public static RetailDefaults Compute(ITables forever, ITables retail)
    {
        var f = new LookResolver(forever);
        var r = new LookResolver(retail);
        var byModel = new SortedDictionary<int, IReadOnlyDictionary<int, int>>();
        foreach (var model in f.ModelsWithOptions.Intersect(r.ModelsWithOptions))
        {
            var controlled = f.ControlledGroups(model);
            var retailOnly = r.ControlledGroups(model).Except(controlled).ToHashSet();
            var defaults = r.DefaultGroupGeosets(model);
            var picked = new SortedDictionary<int, int>();
            // A group no default choice names keeps the reset rule, in retail as here.
            foreach (var group in retailOnly)
                if (defaults.TryGetValue(group, out var g)) picked[group] = g;
            if (picked.Count > 0) byModel[model] = picked;
        }
        return new RetailDefaults(byModel);
    }

    public static RetailDefaults Load()
    {
        using var s = typeof(RetailDefaults).Assembly.GetManifestResourceStream(ResourceName)!;
        return FromJson(new StreamReader(s).ReadToEnd());
    }

    // {"models": {"12": {"16": 1600, ...}}}, keys sorted so a regenerated file diffs cleanly.
    public string ToJson() => JsonSerializer.Serialize(
        new { models = _byModel.OrderBy(m => m.Key).ToDictionary(m => m.Key.ToString(), m => m.Value.OrderBy(g => g.Key).ToDictionary(g => g.Key.ToString(), g => g.Value)) },
        new JsonSerializerOptions { WriteIndented = true }) + "\n";

    public static RetailDefaults FromJson(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var byModel = new Dictionary<int, IReadOnlyDictionary<int, int>>();
        foreach (var m in doc.RootElement.GetProperty("models").EnumerateObject())
            byModel[int.Parse(m.Name)] = m.Value.EnumerateObject().ToDictionary(g => int.Parse(g.Name), g => g.Value.GetInt32());
        return new RetailDefaults(byModel);
    }
}
