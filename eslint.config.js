// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // `website/` is the standalone static landing page (plain browser JS, no
    // bundler) — it is not part of the Expo app's source graph. The rest are
    // agent skill packs and generated capture output, also not app source.
    ignores: [
      "dist/*",
      "website/*",
      ".agents/*",
      ".claude/*",
      ".taste-skill/*",
      "brag-output/*",
      "supabase/*",
    ],
  }
]);
