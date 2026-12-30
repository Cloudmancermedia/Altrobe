using System.Buffers.Binary;
using System.Text.Json.Nodes;
using Altrobe.Core.Convert;

namespace Altrobe.Core.Tests;

// M2 particle and ribbon emitters over a hand-built MD21 file: one Stand sequence, two bones, one
// texture, one material, one particle emitter and one ribbon whose tracks are set to known values.
public class ParticleTests
{
    const int Header = 0x130, Version = 274, Record = 492, RibbonRecord = 176;

    sealed class Md20(int size)
    {
        public readonly byte[] B = new byte[size];
        int _end = Header;

        public int Alloc(int n) { var at = _end; _end += (n + 3) & ~3; return at; }
        public void U32(int at, uint v) => BinaryPrimitives.WriteUInt32LittleEndian(B.AsSpan(at), v);
        public void I32(int at, int v) => BinaryPrimitives.WriteInt32LittleEndian(B.AsSpan(at), v);
        public void U16(int at, int v) => BinaryPrimitives.WriteUInt16LittleEndian(B.AsSpan(at), (ushort)v);
        public void I16(int at, int v) => BinaryPrimitives.WriteInt16LittleEndian(B.AsSpan(at), (short)v);
        public void F32(int at, float v) => BinaryPrimitives.WriteSingleLittleEndian(B.AsSpan(at), v);
        public void Arr(int at, int count, int ofs) { U32(at, (uint)count); U32(at + 4, (uint)ofs); }

        // An M2Track with one key list for sequence 0 (or none), values written by `write`.
        public void Track(int at, (uint t, Action<int> write)[] keys, int valueSize, short globalSeq = -1)
        {
            U16(at, 1);
            I16(at + 2, globalSeq);
            if (keys.Length == 0) return;
            var times = Alloc(keys.Length * 4);
            var values = Alloc(keys.Length * valueSize);
            for (var i = 0; i < keys.Length; i++) { U32(times + i * 4, keys[i].t); keys[i].write(values + i * valueSize); }
            var tPair = Alloc(8); Arr(tPair, keys.Length, times);
            var vPair = Alloc(8); Arr(vPair, keys.Length, values);
            Arr(at + 4, 1, tPair);
            Arr(at + 12, 1, vPair);
        }

        public void FBlock(int at, short[] times, Action<int, int> write, int valueSize)
        {
            var t = Alloc(times.Length * 2);
            var v = Alloc(times.Length * valueSize);
            for (var i = 0; i < times.Length; i++) { I16(t + i * 2, times[i]); write(i, v + i * valueSize); }
            Arr(at, times.Length, t);
            Arr(at + 8, times.Length, v);
        }
    }

    static byte[] Model(Action<Md20, int>? editRecord = null, byte[]? extraChunk = null)
    {
        var m = new Md20(8192);
        m.U32(0, 0x3032444D);
        m.U32(4, Version);

        var seq = m.Alloc(64);
        m.U32(seq + 4, 1000);
        m.U32(seq + 12, 0x20);
        m.Arr(0x1C, 1, seq);

        // Bone 1's pivot is (0, 0, 1) in WoW axes, (0, 1, 0) in glTF.
        var bones = m.Alloc(2 * 88);
        for (var i = 0; i < 2; i++) { m.I32(bones + i * 88, -1); m.I16(bones + i * 88 + 8, (short)(i - 1)); }
        m.F32(bones + 88 + 76 + 8, 1);
        m.Arr(0x2C, 2, bones);

        var tex = m.Alloc(3 * 16);
        m.Arr(0x50, 3, tex);

        var p = m.Alloc(Record);
        m.Arr(0x128, 1, p);
        m.I32(p, -1);
        m.F32(p + 0x08, 0.1f); m.F32(p + 0x0C, 0.2f); m.F32(p + 0x10, 1.3f);
        m.U16(p + 0x14, 1);
        m.U16(p + 0x16, 0);
        m.B[p + 0x28] = 4;
        m.B[p + 0x29] = 1;
        m.U16(p + 0x30, 2);
        m.U16(p + 0x32, 2);
        m.Track(p + 0x34, [(0, a => m.F32(a, 0.5f))], 4);
        m.Track(p + 0x84, [(0, a => m.F32(a, 2f))], 4);
        m.Track(p + 0x98, [(0, a => m.F32(a, 1.5f))], 4);
        m.F32(p + 0xAC, 0.25f);
        m.Track(p + 0xB0, [(0, a => m.F32(a, 10f)), (500, a => m.F32(a, 20f))], 4);
        float[][] rgb = [[255, 0, 0], [0, 255, 0], [0, 0, 255]];
        m.FBlock(p + 0x104, [0, 16383, 32767], (i, a) => { m.F32(a, rgb[i][0]); m.F32(a + 4, rgb[i][1]); m.F32(a + 8, rgb[i][2]); }, 12);
        m.FBlock(p + 0x114, [0, 32767], (i, a) => m.I16(a, i == 0 ? 32767 : 0), 2);
        m.FBlock(p + 0x124, [0], (_, a) => { m.F32(a, 0.3f); m.F32(a + 4, 0.3f); }, 8);
        m.F32(p + 0x134, 0.1f); m.F32(p + 0x138, 0.2f);
        m.F32(p + 0x160, 4f); m.F32(p + 0x164, 0.75f);
        m.F32(p + 0x168, 0.5f); m.F32(p + 0x16C, 1.5f);
        m.F32(p + 0x174, 0.5f);
        editRecord?.Invoke(m, p);

        // One material: two-sided (0x4), additive (4).
        var mat = m.Alloc(4);
        m.U16(mat, 0x4); m.U16(mat + 2, 4);
        m.Arr(0x70, 1, mat);

        // One ribbon (M2Ribbon, 176 bytes) on bone 1.
        var r = m.Alloc(RibbonRecord);
        m.Arr(0x120, 1, r);
        m.I32(r, -1);
        m.U32(r + 0x04, 1);
        m.F32(r + 0x08, 0.1f); m.F32(r + 0x0C, 0.2f); m.F32(r + 0x10, 1.3f);
        var idx = m.Alloc(2);
        m.Arr(r + 0x14, 1, idx);
        m.Arr(r + 0x1C, 1, idx);
        m.Track(r + 0x24, [(0, a => { m.F32(a, 1f); m.F32(a + 4, 0.5f); m.F32(a + 8, 0.25f); })], 12);
        m.Track(r + 0x38, [(0, a => m.I16(a, 16384))], 2);
        m.Track(r + 0x4C, [(0, a => m.F32(a, 0.3f))], 4);
        m.Track(r + 0x60, [(0, a => m.F32(a, 0.2f))], 4);
        m.F32(r + 0x74, 50f);
        m.F32(r + 0x78, 0.5f);
        m.F32(r + 0x7C, 0.25f);
        m.U16(r + 0x80, 1); m.U16(r + 0x82, 2);
        m.Track(r + 0x84, [(0, a => m.U16(a, 1))], 2);
        m.Track(r + 0x98, [(0, a => m.B[a] = 1), (500, a => m.B[a] = 0)], 1);

        // MD21 chunk around the MD20 body, then TXID with the texture's FileDataID.
        var md21 = new byte[8 + m.B.Length];
        BinaryPrimitives.WriteUInt32LittleEndian(md21, 0x3132444D);
        BinaryPrimitives.WriteUInt32LittleEndian(md21.AsSpan(4), (uint)m.B.Length);
        m.B.CopyTo(md21, 8);
        var txid = new byte[20];
        BinaryPrimitives.WriteUInt32LittleEndian(txid, 0x44495854);
        BinaryPrimitives.WriteUInt32LittleEndian(txid.AsSpan(4), 12);
        for (var i = 0; i < 3; i++) BinaryPrimitives.WriteUInt32LittleEndian(txid.AsSpan(8 + i * 4), 203839 + (uint)i);
        return [.. md21, .. txid, .. extraChunk ?? []];
    }

    // Through JSON text, as the viewer reads it.
    static JsonObject Emitter(byte[] model) =>
        JsonNode.Parse(M2Particles.Export(M2Model.Parse(model), _ => throw new FileNotFoundException()).ToJsonString())![0]!.AsObject();

    static float[] Floats(JsonNode? n) => n!.AsArray().Select(x => x!.GetValue<float>()).ToArray();

    [Fact]
    public void ReadsTheEmitterRecord()
    {
        var e = Emitter(Model());
        Assert.Equal(1, e["bone"]!.GetValue<int>());
        Assert.Equal("bone_1", e["boneNode"]!.GetValue<string>());
        Assert.Equal(203839u, e["textureFileDataId"]!.GetValue<uint>());
        Assert.Equal(4, e["blendMode"]!.GetValue<int>());
        Assert.Equal(1, e["emitterType"]!.GetValue<int>());
        Assert.Equal([2, 2], new[] { e["rows"]!.GetValue<int>(), e["columns"]!.GetValue<int>() });
        // Bone-relative, in glTF axes: (0.1, 0.2, 1.3) -> (0.1, 1.3, -0.2), minus the pivot (0, 1, 0).
        var off = Floats(e["offsetGltf"]);
        Assert.Equal(0.1f, off[0], 4); Assert.Equal(0.3f, off[1], 4); Assert.Equal(-0.2f, off[2], 4);
        Assert.Equal(0.25f, e["lifespanVariation"]!.GetValue<float>());
        Assert.Equal(0.5f, e["drag"]!.GetValue<float>());
        Assert.Equal([0.1f, 0.2f], Floats(e["scaleVariation"]));
        Assert.Equal(4f, e["twinkleSpeed"]!.GetValue<float>());
        Assert.Equal(0.75f, e["twinklePercent"]!.GetValue<float>());
        Assert.Equal([0.5f, 1.5f], Floats(e["twinkleScale"]));
    }

    [Fact]
    public void SamplesStandTracksAsKeysInMilliseconds()
    {
        var tracks = Emitter(Model())["tracks"]!;
        Assert.Equal(1000, tracks["emissionRate"]!["durationMs"]!.GetValue<int>());
        var keys = tracks["emissionRate"]!["keys"]!.AsArray().Select(Floats).ToArray();
        Assert.Equal([0f, 10f], keys[0]);
        Assert.Equal([500f, 20f], keys[1]);
        Assert.Equal([0f, 0.5f], Floats(tracks["emissionSpeed"]!["keys"]![0]));
        Assert.Equal([0f, 1.5f], Floats(tracks["lifespan"]!["keys"]![0]));
        // A track with no keys is left out, so the viewer uses its default.
        Assert.Null(tracks["zSource"]);
    }

    [Fact]
    public void GravityPointsDownInGltfAxes()
    {
        // A plain float pulls along WoW -Z, which is glTF -Y.
        var g = Floats(Emitter(Model())["tracks"]!["gravity"]!["keys"]![0]);
        Assert.Equal([0f, 0f, -2f, 0f], g.Select(x => x == 0 ? 0f : x).ToArray());
    }

    [Fact]
    public void CompressedGravityDecodesToAVector()
    {
        // Flag 0x800000: int8 x, int8 y, int16 z. x = 0, y = 0, z = 100 -> straight up, length 100 * 0.04238648.
        var e = Emitter(Model((m, p) =>
        {
            m.U32(p + 0x04, 0x800000);
            m.Track(p + 0x84, [(0, a => { m.B[a] = 0; m.B[a + 1] = 0; m.I16(a + 2, 100); })], 4);
        }));
        var g = Floats(e["tracks"]!["gravity"]!["keys"]![0]);
        Assert.Equal(0, g[1], 4);
        Assert.Equal(100 * 0.04238648f, g[2], 4);
        Assert.Equal(0, g[3], 4);
    }

    [Fact]
    public void LifetimeCurvesUseFractionsOfTheParticlesLife()
    {
        var e = Emitter(Model());
        Assert.Equal([0f, 0.5f, 1f], Floats(e["color"]!["times"]).Select(t => MathF.Round(t, 3)).ToArray());
        Assert.Equal([1f, 0f, 0f], Floats(e["color"]!["values"]![0]));
        Assert.Equal([0f, 0f, 1f], Floats(e["color"]!["values"]![2]));
        Assert.Equal([1f, 0f], e["alpha"]!["values"]!.AsArray().Select(v => MathF.Round(v!.GetValue<float>(), 3)).ToArray());
        Assert.Equal([0.3f, 0.3f], Floats(e["scale"]!["values"]![0]));
    }

    [Fact]
    public void ReadsTheMultiTextureFields()
    {
        var e = Emitter(Model((m, p) =>
        {
            m.U32(p + 0x04, 0x10000000 | 0x40000000);
            m.U16(p + 0x16, 0 | 1 << 5 | 2 << 10);
            m.B[p + 0x2C] = 0x20;  // 1 + 0/32
            m.B[p + 0x2D] = 0x48;  // 2 + 8/32
            // multiTextureParam0 (scroll mid) and multiTextureParam1 (scroll range), fixed point 6.9.
            m.U16(p + 0x1DC, 0x0200); m.U16(p + 0x1DE, 0x0100);
            m.U16(p + 0x1E0, 0x8100); m.U16(p + 0x1E2, 0);
            m.U16(p + 0x1E4, 0x0080); m.U16(p + 0x1E6, 0);
            m.U16(p + 0x1E8, 0); m.U16(p + 0x1EA, 0x0400);
        }));
        var mt = e["multiTexture"]!;
        Assert.Equal([203839u, 203840u, 203841u], mt["textureFileDataIds"]!.AsArray().Select(x => x!.GetValue<uint>()).ToArray());
        Assert.Equal([1f, 2.25f], Floats(mt["scale"]));
        Assert.Equal([1f, 0.5f], Floats(mt["scrollMid"]![0]));
        Assert.Equal([-0.5f, 0f], Floats(mt["scrollMid"]![1]));
        Assert.Equal([0.25f, 0f], Floats(mt["scrollRange"]![0]));
        Assert.Equal([0f, 2f], Floats(mt["scrollRange"]![1]));
        Assert.Equal(203839u, e["textureFileDataId"]!.GetValue<uint>());
    }

    [Fact]
    public void SingleTextureEmittersHaveNoMultiTextureOrExp2()
    {
        var e = Emitter(Model());
        Assert.Null(e["multiTexture"]);
        Assert.Null(e["exp2"]);
    }

    [Fact]
    public void ReadsTheExp2Record()
    {
        // EXP2: M2Array<Exp2Record> whose offsets, and the cutoff curve's, count from the chunk body.
        var body = new byte[44];
        void W32(int at, uint v) => BinaryPrimitives.WriteUInt32LittleEndian(body.AsSpan(at), v);
        void WF(int at, float v) => BinaryPrimitives.WriteSingleLittleEndian(body.AsSpan(at), v);
        void W16(int at, short v) => BinaryPrimitives.WriteInt16LittleEndian(body.AsSpan(at), v);
        W32(0, 1); W32(4, 8);
        WF(8, 0.7f); WF(12, 1.5f); WF(16, 0.8f);
        W32(20, 2); W32(24, 36); W32(28, 2); W32(32, 40);
        W16(36, 0); W16(38, 32767); W16(40, 0); W16(42, 16384);
        byte[] chunk = [.. BitConverter.GetBytes(0x32505845u), .. BitConverter.GetBytes((uint)body.Length), .. body];

        var x = Emitter(Model(extraChunk: chunk))["exp2"]!;
        Assert.Equal(0.7f, x["zSource"]!.GetValue<float>());
        Assert.Equal(1.5f, x["colorMult"]!.GetValue<float>());
        Assert.Equal(0.8f, x["alphaMult"]!.GetValue<float>());
        Assert.Equal([0f, 1f], Floats(x["alphaCutoff"]!["times"]));
        Assert.Equal([0f, 0.5f], Floats(x["alphaCutoff"]!["values"]).Select(v => MathF.Round(v, 3)).ToArray());
    }

    static JsonObject Ribbon(byte[] model) =>
        JsonNode.Parse(M2Ribbons.Export(M2Model.Parse(model), _ => throw new FileNotFoundException()).ToJsonString())![0]!.AsObject();

    [Fact]
    public void ReadsTheRibbonRecord()
    {
        var r = Ribbon(Model());
        Assert.Equal(0, r["index"]!.GetValue<int>());
        Assert.Equal("bone_1", r["boneNode"]!.GetValue<string>());
        var off = Floats(r["offsetGltf"]);
        Assert.Equal(0.1f, off[0], 4); Assert.Equal(0.3f, off[1], 4); Assert.Equal(-0.2f, off[2], 4);
        Assert.Equal(203839u, r["textureFileDataId"]!.GetValue<uint>());
        // Blend and render flags come from the ribbon's first material.
        Assert.Equal(4, r["blendMode"]!.GetValue<int>());
        Assert.Equal(0x4, r["materialFlags"]!.GetValue<int>());
        Assert.Equal(50f, r["edgesPerSecond"]!.GetValue<float>());
        Assert.Equal(0.5f, r["edgeLifetime"]!.GetValue<float>());
        Assert.Equal(0.25f, r["gravity"]!.GetValue<float>());
        Assert.Equal([1, 2], new[] { r["rows"]!.GetValue<int>(), r["columns"]!.GetValue<int>() });
    }

    [Fact]
    public void RibbonTracksAreStandKeys()
    {
        var t = Ribbon(Model())["tracks"]!;
        Assert.Equal([0f, 1f, 0.5f, 0.25f], Floats(t["color"]!["keys"]![0]));
        // Alpha is fixed point: 16384 / 32767.
        Assert.Equal(0.5f, Floats(t["alpha"]!["keys"]![0])[1], 3);
        Assert.Equal([0f, 0.3f], Floats(t["heightAbove"]!["keys"]![0]));
        Assert.Equal([0f, 0.2f], Floats(t["heightBelow"]!["keys"]![0]));
        Assert.Equal([0f, 1f], Floats(t["texSlot"]!["keys"]![0]));
        Assert.Equal([500f, 0f], Floats(t["visibility"]!["keys"]![1]));
    }

    [Fact]
    public void ExportsMeshColorAndTransparencyTracks()
    {
        // One M2Color (rgb track, fixed16 alpha track) and two texture weights, with the weight combo
        // table pointing combo 0 at weight 1. Holy Light's glow planes are tinted and faded this way.
        var m2 = M2Model.Parse(Model((m, _) =>
        {
            var c = m.Alloc(40);
            m.Track(c, [(0, a => { m.F32(a, 1f); m.F32(a + 4, 0.9f); m.F32(a + 8, 0.3f); })], 12);
            m.Track(c + 20, [(0, a => m.I16(a, 16384))], 2);
            m.Arr(0x48, 1, c);
            var w = m.Alloc(40);
            m.Track(w, [(0, a => m.I16(a, 32767))], 2);
            m.Track(w + 20, [(0, a => m.I16(a, 0)), (300, a => m.I16(a, 32767)), (900, a => m.I16(a, 0))], 2);
            m.Arr(0x58, 2, w);
            var combos = m.Alloc(2);
            m.U16(combos, 1);
            m.Arr(0x90, 1, combos);
        }));
        var fades = JsonNode.Parse(M2Colors.Export(m2, _ => throw new FileNotFoundException()).ToJsonString())!;

        var color = fades["colors"]![0]!;
        Assert.Equal([0f, 1f, 0.9f, 0.3f], Floats(color["rgb"]!["keys"]![0]));
        Assert.Equal([0f, 16384 / 32767f], Floats(color["alpha"]!["keys"]![0]));
        var weight = fades["textureWeights"]![1]!;
        Assert.Equal(1000, weight["durationMs"]!.GetValue<int>());
        Assert.Equal([300f, 1f], Floats(weight["keys"]![1]));
        Assert.Equal([1], fades["textureWeightCombos"]!.AsArray().Select(x => x!.GetValue<int>()));
    }

    [Fact]
    public void AModelWithoutEmittersExportsNone()
    {
        var bytes = Model();
        BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(8 + 0x128), 0);
        Assert.Empty(M2Particles.Export(M2Model.Parse(bytes), _ => throw new FileNotFoundException()));
    }
}

// Opt-in (ALTROBE_INTEGRATION=1): the Horde PvP shoulders' glows come through the real converter.
public sealed class ParticleIntegrationTests : IDisposable
{
    readonly string _cacheRoot = Path.Combine(Path.GetTempPath(), "altrobe-integration", Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        if (Directory.Exists(_cacheRoot)) Directory.Delete(_cacheRoot, true);
    }

    async Task<JsonArray> Particles(uint fdid)
    {
        var (install, product) = RealInstall.Find()!.Value;
        var session = Altrobe.Core.Builds.BuildSession.Open(install, product, _cacheRoot);
        var meta = JsonNode.Parse(await File.ReadAllBytesAsync((await session.ModelAsync(fdid))[0]))!;
        return meta["particles"]!.AsArray();
    }

    [IntegrationFact]
    public async Task WarlordsShoulderGlowsAreExported()
    {
        // Warlord's Chain Shoulders / Mail Spaulders: one additive emitter on bone 1, texture 203839.
        var one = Assert.Single(await Particles(143212));
        Assert.Equal(203839u, one!["textureFileDataId"]!.GetValue<uint>());
        Assert.Equal(1, one["bone"]!.GetValue<int>());
        Assert.Equal(4, one["blendMode"]!.GetValue<int>());
        Assert.True(one["tracks"]!["lifespan"]!["keys"]![0]![1]!.GetValue<float>() > 0);
        Assert.True(one["tracks"]!["emissionRate"]!["keys"]![0]![1]!.GetValue<float>() > 0);

        // Dreadweave Mantle / Silk Amice: three emitters.
        var three = await Particles(143324);
        Assert.Equal(3, three.Count);
        Assert.Subset(new HashSet<uint> { 125011, 123938, 125010 }, three.Select(e => e!["textureFileDataId"]!.GetValue<uint>()).ToHashSet());
    }
}
