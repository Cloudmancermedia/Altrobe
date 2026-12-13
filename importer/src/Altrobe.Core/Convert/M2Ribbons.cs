// M2 ribbon emitters, exported into the model metadata for the viewer to draw as trails. Record
// layout from https://wowdev.wiki/M2 (Ribbon emitters): M2Ribbon, 176 bytes. Tracks are sampled like
// particle tracks (M2Particles.StandTrack): the Stand sequence's keys, or a global sequence's.

using System.Text.Json.Nodes;

namespace Altrobe.Core.Convert;

static class M2Ribbons
{
    const int Stride = 176;

    public static JsonArray Export(M2Model m2, Func<uint, byte[]> open)
    {
        var list = new JsonArray();
        if (m2.RibbonCount == 0) return list;
        var (data, md20) = m2.InFileData;
        ReadOnlySpan<byte> d = data.AsSpan(md20);

        var stand = Array.FindIndex(m2.Sequences, q => q.Id == 0 && q.Variation == 0);
        (byte[] data, int baseOfs, string source)? standSource = stand >= 0 ? M2AnimSource.Resolve(m2, stand, open) : null;

        for (var i = 0; i < m2.RibbonCount; i++)
        {
            var r = m2.RibbonOfs + i * Stride;
            if (r + Stride > d.Length) break;
            var bone = (int)M2Bin.U32(d, r + 0x04);
            var hasBone = bone < m2.Bones.Length;
            var g = ModelConverter.ToGltf(M2Bin.V3(d, r + 0x08));
            var offset = hasBone ? g - ModelConverter.ToGltf(m2.Bones[bone].Pivot) : g;
            // Only the first texture and material are used.
            var texIndex = First(d, r + 0x14);
            var tex = texIndex < m2.Textures.Length ? m2.Textures[texIndex.Value] : null;
            var matIndex = First(d, r + 0x1C);
            var mat = matIndex < m2.Materials.Length ? m2.Materials[matIndex.Value] : null;

            var tracks = new JsonObject();
            void Add(string name, int at, Func<ReadOnlySpan<byte>, int, float[]> read, int size)
            {
                var t = M2Particles.StandTrack(m2, data, md20, r + at, stand, standSource, read, size);
                if (t != null) tracks[name] = t;
            }
            Add("color", 0x24, (s, o) => [M2Bin.F32(s, o), M2Bin.F32(s, o + 4), M2Bin.F32(s, o + 8)], 12);
            Add("alpha", 0x38, (s, o) => [M2Bin.I16(s, o) / 32767f], 2);
            Add("heightAbove", 0x4C, (s, o) => [M2Bin.F32(s, o)], 4);
            Add("heightBelow", 0x60, (s, o) => [M2Bin.F32(s, o)], 4);
            Add("texSlot", 0x84, (s, o) => [M2Bin.U16(s, o)], 2);
            Add("visibility", 0x98, (s, o) => [s[o]], 1);

            list.Add(new JsonObject
            {
                ["index"] = i,
                ["bone"] = bone,
                ["boneNode"] = hasBone ? ModelConverter.BoneName(bone) : null,
                ["offsetGltf"] = new JsonArray(offset.X, offset.Y, offset.Z),
                ["textureIndex"] = texIndex,
                ["textureFileDataId"] = tex is { Type: 0, FileDataId: > 0 } ? tex.FileDataId : null,
                ["blendMode"] = mat?.BlendMode ?? 0,
                ["materialFlags"] = mat?.Flags ?? 0,
                ["edgesPerSecond"] = M2Bin.F32(d, r + 0x74),
                ["edgeLifetime"] = M2Bin.F32(d, r + 0x78),
                ["gravity"] = M2Bin.F32(d, r + 0x7C),
                ["rows"] = Math.Max((int)M2Bin.U16(d, r + 0x80), 1),
                ["columns"] = Math.Max((int)M2Bin.U16(d, r + 0x82), 1),
                ["tracks"] = tracks,
            });
        }
        return list;
    }

    // The first u16 of an M2Array, or null when it is empty.
    static int? First(ReadOnlySpan<byte> d, int at)
    {
        var (n, ofs) = (M2Bin.U32(d, at), (int)M2Bin.U32(d, at + 4));
        return n > 0 && ofs + 2 <= d.Length ? M2Bin.U16(d, ofs) : null;
    }
}
