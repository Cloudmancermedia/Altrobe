using Altrobe.Core.Install;
using Altrobe.Core.Resolve;
using Altrobe.Core.Storage;
using Altrobe.Core.Tables;

namespace Altrobe.Server;

// `retail-defaults [--install <dir>] [--out <file>]`: compares the customization options of a local
// install's Forever and retail (product "wow") builds and writes RetailDefaults' file. Maintainers run
// it when Forever or retail changes the options, to refresh
// importer/src/Altrobe.Core/Resolve/retail-defaults.json. Reads local files only; never part of a bake.
public static class RetailDefaultsCommand
{
    public const string Usage = "Usage:\n  retail-defaults [--install <dir>] [--out <file>]";
    public const string RetailProduct = "wow";

    public static int Run(string[] args, TextWriter output)
    {
        string? installPath = null, outFile = null;
        for (var i = 0; i < args.Length; i++)
        {
            var value = i + 1 < args.Length ? args[i + 1] : null;
            switch (args[i])
            {
                case "--install" when value != null: installPath = value; i++; break;
                case "--out" when value != null: outFile = value; i++; break;
                default: output.WriteLine($"Unknown or incomplete argument: {args[i]}\n\n{Usage}"); return 2;
            }
        }
        var install = installPath != null ? InstallDiscovery.TryRead(installPath) : InstallDiscovery.Discover().FirstOrDefault();
        var forever = install?.Products.FirstOrDefault(p => p.IsForever);
        var retail = install?.Products.FirstOrDefault(p => p.Product == RetailProduct);
        if (install == null || forever == null || retail == null)
        {
            output.WriteLine($"Needs an install with both Forever and retail ({RetailProduct}).\n\n{Usage}");
            return 1;
        }

        var cacheRoot = Path.Combine(Path.GetTempPath(), "altrobe-retail-defaults");
        var defaults = RetailDefaults.Compute(Open(install, forever, cacheRoot), Open(install, retail, cacheRoot));
        var json = defaults.ToJson();
        if (outFile != null) File.WriteAllText(outFile, json);
        else output.Write(json);
        output.WriteLine($"Forever {forever.Version} against retail {retail.Version}: retail defaults written{(outFile != null ? $" to {outFile}" : "")}.");
        return 0;
    }

    // As BuildSession.Open, without the client hotfix cache: the shipped file should not depend on
    // what one player's client happened to download.
    public static ITables Open(WowInstall install, WowProduct product, string cacheRoot)
    {
        var storage = GameStorage.Open(install, product, Path.Combine(cacheRoot, product.Product, product.Version, "tact"));
        return new Db2Tables(storage, new DefinitionProvider(Path.Combine(cacheRoot, "definitions")), product.Version, null);
    }
}
