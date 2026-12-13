using Altrobe.Core.Catalog;
using Altrobe.Core.Tables;
using static Altrobe.Core.Tests.Fake;

namespace Altrobe.Core.Tests;

// Made-up IDs in the shapes of Forever's Mount, MountXDisplay and creature tables.
public class MountCatalogTests
{
    sealed class Fixture
    {
        readonly InMemoryTables _t = new();
        int _row = 100;

        // A mount drawn by one creature display. mountHeight 0 is a model with no seat.
        public Fixture Mount(int mountId, string name, int displayId, int model = 500, int[]? textures = null,
            float displayScale = 1, float modelScale = 1, float mountHeight = 1.9f)
        {
            var row = ++_row;
            _t.Add(GameTableNames.Mount, R(("ID", mountId), ("Name_lang", name)))
                .Add(GameTableNames.MountXDisplay, R(("ID", row), ("MountID", mountId), ("CreatureDisplayInfoID", displayId)))
                .Add(GameTableNames.CreatureDisplayInfo, R(("ID", displayId), ("ModelID", row), ("CreatureModelScale", displayScale),
                    ("TextureVariationFileDataID", textures ?? [600, 0, 0, 0])))
                .Add(GameTableNames.CreatureModelData, R(("ID", row), ("FileDataID", model), ("ModelScale", modelScale), ("MountHeight", mountHeight)));
            return this;
        }

        // A MountXDisplay row for a mount the Mount table doesn't have (retail leftovers).
        public Fixture Orphan(int mountId, int displayId)
        {
            _t.Add(GameTableNames.MountXDisplay, R(("ID", ++_row), ("MountID", mountId), ("CreatureDisplayInfoID", displayId)));
            return this;
        }

        public MountCatalog Catalog() => new(_t);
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
}
