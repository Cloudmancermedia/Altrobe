using Altrobe.Core.Catalog;
using Altrobe.Core.Resolve;
using Altrobe.Core.Tables;
using static Altrobe.Core.Tests.Fake;

namespace Altrobe.Core.Tests;

// Made-up IDs in the shapes of Forever's Mount, MountXDisplay and creature tables.
public class MountCatalogTests
{
    sealed class Fixture
    {
        readonly InMemoryTables _t = new();
        public ITables Tables => _t;
        int _row = 100;

        // A mount drawn by one creature display. mountHeight 0 is a model with no seat.
        public Fixture Mount(int mountId, string name, int displayId, int model = 500, int[]? textures = null,
            float displayScale = 1, float modelScale = 1, float mountHeight = 1.9f, int spell = 0, int riderScaleIndex = 0)
        {
            var row = ++_row;
            _t.Add(GameTableNames.Mount, R(("ID", mountId), ("Name_lang", name), ("SourceSpellID", spell)))
                .Add(GameTableNames.MountXDisplay, R(("ID", row), ("MountID", mountId), ("CreatureDisplayInfoID", displayId)))
                .Add(GameTableNames.CreatureDisplayInfo, R(("ID", displayId), ("ModelID", row), ("CreatureModelScale", displayScale),
                    ("TextureVariationFileDataID", textures ?? [600, 0, 0, 0])))
                .Add(GameTableNames.CreatureModelData, R(("ID", row), ("FileDataID", model), ("ModelScale", modelScale), ("MountHeight", mountHeight), ("MountScaleOtherIndex", riderScaleIndex)));
            return this;
        }

        // A MountXDisplay row for a mount the Mount table doesn't have (retail leftovers).
        public Fixture Orphan(int mountId, int displayId)
        {
            _t.Add(GameTableNames.MountXDisplay, R(("ID", ++_row), ("MountID", mountId), ("CreatureDisplayInfoID", displayId)));
            return this;
        }

        // classicSpells: the mount spells Classic Era has; none by default.
        public MountCatalog Catalog(params int[] classicSpells) => new(_t, classicSpells.ToHashSet());
    }

    [Fact]
    public void EachMountHasItsModelTexturesAndScaleSortedByName()
    {
        var mounts = new Fixture()
            .Mount(70, "Riding Kodo", 2000, model: 510, textures: [610, 611, 0, 0], displayScale: 0.6f)
            .Mount(6, "Brown Horse", 2001, model: 500)
            .Catalog().All();
        Assert.Equal(["Brown Horse", "Riding Kodo"], mounts.Select(m => m.Name));
        var kodo = mounts[1];
        Assert.Equal((70, 510), (kodo.MountId, kodo.ModelFileDataId));
        Assert.Equal([610, 611, 0], kodo.Textures);
        Assert.Equal(0.6, kodo.Scale, 3);
    }

    [Fact]
    public void EachMountSaysWhichOfItsRidersScalesToUse()
    {
        var mounts = new Fixture().Mount(6, "Brown Horse", 2000).Mount(70, "Riding Kodo", 2001, riderScaleIndex: 1).Catalog().All();
        Assert.Equal([0, 1], mounts.Select(m => m.MountScaleOtherIndex));
    }

    [Fact]
    public void AMountWhoseSpellClassicEraLacksIsNewInForever()
    {
        var mounts = new Fixture()
            .Mount(6, "Brown Horse", 2000, spell: 458)
            .Mount(3120, "Black Devilsaur Mount", 2001, spell: 1309346)
            .Catalog(458).All();
        Assert.Equal([("Black Devilsaur Mount", true), ("Brown Horse", false)], mounts.Select(m => (m.Name, m.NewInForever)));
    }

    [Fact]
    public void TheShippedClassicEraListMarksOnlyNewMounts()
    {
        var mounts = new MountCatalog(new Fixture().Mount(6, "Brown Horse", 2000, spell: 458).Mount(2952, "Swift Empyrean Galestrider", 2001, spell: 1286011).Tables).All();
        Assert.Equal([("Brown Horse", false), ("Swift Empyrean Galestrider", true)], mounts.Select(m => (m.Name, m.NewInForever)));
    }

    [Fact]
    public void AMountWhoseModelCouldNotBeReadIsLockedNotDropped()
    {
        var mounts = new Fixture().Mount(6, "Brown Horse", 2000, model: 500).Mount(3120, "Black Devilsaur Mount", 2001, model: 7865686).Catalog().All();
        var marked = MountCatalog.MarkLocked(mounts, new Dictionary<int, IReadOnlyList<Altrobe.Core.Resolve.AnimationInfo>> { [500] = [] });
        Assert.Equal([("Black Devilsaur Mount", true), ("Brown Horse", false)], marked.Select(m => (m.Name, m.Locked)));
    }

    [Fact]
    public void ScaleIsTheDisplayScaleTimesTheModelScale()
    {
        var mount = Assert.Single(new Fixture().Mount(26, "Striped Frostsaber", 2000, displayScale: 1.5f, modelScale: 0.8f).Catalog().All());
        Assert.Equal(1.2, mount.Scale, 3);
    }

    [Fact]
    public void DropsTheSummonPrefixFromClassMountNames()
    {
        var mount = Assert.Single(new Fixture().Mount(17, "Summon Felsteed", 2000).Catalog().All());
        Assert.Equal("Felsteed", mount.Name);
    }

    [Fact]
    public void TwoMountsOnOneDisplayAreOfferedOnceUnderTheLowerId()
    {
        // Forever's two White Stallions (8 and 53) share display 2410.
        var mount = Assert.Single(new Fixture()
            .Mount(53, "White Stallion", 2410)
            .Mount(8, "White Stallion", 2410)
            .Catalog().All());
        Assert.Equal(8, mount.MountId);
    }

    [Fact]
    public void LeavesOutPlaceholdersModelsWithNoSeatAndDisplaysOfMissingMounts()
    {
        var mounts = new Fixture()
            .Mount(6, "Brown Horse", 2000)
            .Mount(3112, "[PH] Purple Prideclaw", 2001)
            .Mount(2971, "Translocation", 2002, mountHeight: 0)
            .Orphan(37, 2003)
            .Catalog().All();
        Assert.Equal([6], mounts.Select(m => m.MountId));
    }

    [Fact]
    public void ABuildWithoutMountTablesHasNoMounts()
    {
        var tables = new StrictTables(new InMemoryTables(), GameTableNames.CreatureDisplayInfo, GameTableNames.CreatureModelData);
        Assert.Empty(new MountCatalog(tables).All());
    }
    [Fact]
    public void OffersOnlyWhatAMountDoesUnderItsRiderAndKeepsModelsWithNone()
    {
        var all = new Dictionary<int, IReadOnlyList<AnimationInfo>>
        {
            [500] = [new(0, "Stand"), new(1, "Death"), new(5, "Run"), new(16, "AttackUnarmed"), new(38, "Jump"), new(94, "MountSpecial")],
            [501] = [new(1, "Death")],
        };
        var offered = MountCatalog.Offered(all);
        Assert.Equal(["Stand", "Run", "Jump", "MountSpecial"], offered[500].Select(a => a.Name));
        Assert.Empty(offered[501]);
    }
}
