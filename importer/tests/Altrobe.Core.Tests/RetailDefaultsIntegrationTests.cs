using Altrobe.Core.Install;
using Altrobe.Core.Resolve;
using Altrobe.Core.Storage;
using Altrobe.Core.Tables;

namespace Altrobe.Core.Tests;

// Recomputes retail-defaults.json from the local install and fails when the shipped copy is stale.
// Opt-in like the other integration tests, and skipped without a retail ("wow") product beside Forever.
public class RetailDefaultsIntegrationTests : IDisposable
{
    readonly string _cacheRoot = Path.Combine(Path.GetTempPath(), "altrobe-integration", Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        if (Directory.Exists(_cacheRoot)) Directory.Delete(_cacheRoot, true);
    }

    [IntegrationFact]
    public void ShippedRetailDefaultsMatchTheLocalInstall()
    {
        var (install, forever) = RealInstall.Find()!.Value;
        var retail = install.Products.FirstOrDefault(p => p.Product == "wow");
        if (retail == null) return; // Nothing to compare against.

        var computed = RetailDefaults.Compute(Open(install, forever), Open(install, retail));
        Assert.Equal(RetailDefaults.Load().ToJson(), computed.ToJson());
    }

    // As Altrobe.Server's RetailDefaultsCommand.Open: no client hotfixes.
    ITables Open(WowInstall install, WowProduct product)
    {
        var storage = GameStorage.Open(install, product, Path.Combine(_cacheRoot, product.Product, product.Version, "tact"));
        return new Db2Tables(storage, new DefinitionProvider(Path.Combine(_cacheRoot, "definitions")), product.Version, null);
    }
}
