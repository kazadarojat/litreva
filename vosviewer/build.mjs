import { build } from "esbuild";
import { copyFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = fileURLToPath(new URL(".", import.meta.url));
const shorten = "Iu().shorten(L(B))";
await build({
  absWorkingDir: base,
  entryPoints: ["entry.js"], bundle: true, minify: true, legalComments: "eof",
  outfile: "../static/vosviewer.bundle.js",
  plugins: [{
    name: "local-links",
    setup(build) {
      build.onLoad({ filter: /[\\/]vosviewer-online[\\/]index\.js$/ }, async ({ path }) => {
        const source = await readFile(path, "utf8");
        // Keep the local visualization URL inside the application.
        if (source.split(shorten).length !== 2) throw Error("Review the VOSviewer URL shortener before updating.");
        return { contents: source.replace(shorten, "Promise.resolve(L(B))"), loader: "js" };
      });
    }
  }]
});
await copyFile(new URL("node_modules/vosviewer-online/LICENSE", import.meta.url),
               new URL("../static/vosviewer-LICENSE.txt", import.meta.url));
