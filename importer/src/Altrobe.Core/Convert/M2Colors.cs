// M2 colour and transparency tracks, exported into the model metadata so the viewer can tint and
// fade a texture unit. Layout from https://wowdev.wiki/M2: colors (header 0x48) are M2Color, an rgb
// M2Track<C3Vector> then an alpha M2Track<fixed16>; texture weights (0x58) are M2Track<fixed16>;
// texture weight combos (0x90) map a skin batch's textureWeightComboIndex to a weight.
// Tracks are sampled like particle tracks (M2Particles.StandTrack); fixed16 becomes 0..1.

using System.Text.Json.Nodes;

namespace Altrobe.Core.Convert;

static class M2Colors
{
    public static JsonObject Export(M2Model m2, Func<uint, byte[]> open)
    {
        var (data, md20) = m2.InFileData;
        ReadOnlySpan<byte> d = data.AsSpan(md20);
        var (colorCount, colorOfs) = ((int)M2Bin.U32(d, 0x48), (int)M2Bin.U32(d, 0x4C));
        var (weightCount, weightOfs) = ((int)M2Bin.U32(d, 0x58), (int)M2Bin.U32(d, 0x5C));
        var (comboCount, comboOfs) = ((int)M2Bin.U32(d, 0x90), (int)M2Bin.U32(d, 0x94));
        if (colorCount == 0 && weightCount == 0) return new JsonObject();
        var stand = Array.FindIndex(m2.Sequences, q => q.Id == 0 && q.Variation == 0);
        var standSource = stand >= 0 ? M2AnimSource.Resolve(m2, stand, open) : null;
        JsonObject? Track(int at, Func<ReadOnlySpan<byte>, int, float[]> read, int size) =>
            M2Particles.StandTrack(m2, data, md20, at, stand, standSource, read, size);
        static float[] Fixed16(ReadOnlySpan<byte> s, int o) => [M2Bin.I16(s, o) / 32767f];

        var colors = new JsonArray();
        for (var i = 0; i < colorCount; i++)
        {
            var at = colorOfs + i * 40;
            colors.Add(new JsonObject
            {
                ["rgb"] = Track(at, (s, o) => [M2Bin.F32(s, o), M2Bin.F32(s, o + 4), M2Bin.F32(s, o + 8)], 12),
                ["alpha"] = Track(at + 20, Fixed16, 2),
            });
        }

        var weights = new JsonArray();
        for (var i = 0; i < weightCount; i++) weights.Add(Track(weightOfs + i * 20, Fixed16, 2));

        var combos = new JsonArray();
        for (var i = 0; i < comboCount; i++) combos.Add(M2Bin.U16(d, comboOfs + i * 2));

        return new JsonObject { ["colors"] = colors, ["textureWeights"] = weights, ["textureWeightCombos"] = combos };
    }
}
