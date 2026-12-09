---
title: Create a plugin in the plugins repository
sidebar_position: 8
---

# Create a plugin in the plugins repository

The plugins that FINOS Workspace ships live in [`finos-labs/finos-workspace-plugins`](https://github.com/finos-labs/finos-workspace-plugins). Each top-level folder there builds one package, and the repository's scripts scaffold, build, check and install it. This page takes a new plugin from the template to a pull request.

## Before you start

- Clone `finos-workspace-plugins` next to `finos-workspace`. The commands below assume the two checkouts sit side by side.
- Use the Node version in the repository's `.nvmrc`, the one CI uses: `nvm use`.
- Read [Build and try a widget plugin](build-a-plugin.md) for the local stack and the development versions that this page relies on.

## 1. Scaffold the plugin

From the root of `finos-workspace-plugins`, on a branch off `main`:

```bash
node scripts/new-plugin.mjs heatmap --name "Heatmap" --type heatmap \
  --description "A heatmap of any backend's rows, coloured by value"
```

The id may use `a-z`, `0-9` and `-`, from 2 to 48 characters. It becomes the folder name and the prefix of the plugin's release tags. The name and the description cannot contain quotes, backslashes or line breaks.

The script writes `heatmap/` from `template/`, the CI workflow `.github/workflows/heatmap.yml` and the plugin's row in the root README, then runs `npm install`. Add `--no-install` to skip the install.

The manifest's `publisher.name` is set to your GitHub login: the user signed in to the `gh` CLI, or else `git config github.user`. Add `--publisher <login>` to use another one. The script stops when it finds neither.

## 2. Know the files

| Path | What it is |
|---|---|
| `src/plugin.json` | The manifest, without `version` and `checksum`; the build writes both |
| `src/entry.js` | The module that FINOS Workspace loads into the widget's frame |
| `src/entry.css`, `src/assets/icon.svg` | The styles and the icon that the manifest names |
| `build.mjs` | Bundles with esbuild and writes `dist/<id>/<version>/` |
| `test/manifest.test.mjs` | The tests that `npm test` runs with `node --test` |
| `package.json` | `workspace-plugin-<id>` at version `1.0.0`, with the scripts `build`, `test`, `verify`, `install:workspace` and `dev:workspace` |
| `README.md` | The reference for the plugin's widgets: what they accept, their options and the package |

## 3. Declare the widget

Declare each widget in `src/plugin.json`:

```json
"contributes": {
  "widgets": [{
    "id": "heatmap",
    "name": "Heatmap",
    "category": "Other",
    "handles": [{
      "type": "heatmap",
      "response": { "accepts": "json", "description": "Rows of { x, y, value }" }
    }],
    "permissions": ["core:data:read"],
    "grid": { "w": 20, "h": 10, "minW": 6, "minH": 4 }
  }]
}
```

- `handles[].type` is the widget type that a data backend names in its [`widgets.json`](../../reference/schemas/widgets-json.mdx). A widget without data uses `"standalone": true` instead.
- Ask only for the [permissions](../../reference/plugins/commands-and-permissions.mdx) that a widget uses. `core:proxy:call` goes with `server.proxies`, the plugin's [proxies](../../reference/plugins/proxies.mdx), and `core:backend:call` with `server.routes`.
- Put organization-wide settings, such as a licence key, in `adminSettings.schema`.

[Plugin package and manifest](../../reference/plugins/package-and-manifest.mdx) lists every rule, including the built-in types that a plugin cannot take and the keys that block a version.

## 4. Draw it

The default export's `render` in `src/entry.js` receives the widget's `model`, its element `el` and an abort `signal`. Read `data` and `theme` from the model, draw again when they change, and stop everything when the signal aborts:

```js
export default {
  async render({ model, el, signal }) {
    const draw = () => { el.textContent = JSON.stringify(model.get("data")); };
    const theme = () => { el.dataset.mode = model.get("theme")?.mode === "light" ? "light" : "dark"; };
    theme(); draw();
    model.on("change:data", draw);
    model.on("change:theme", theme);
    signal.addEventListener("abort", () => {
      model.off("change:data", draw);
      model.off("change:theme", theme);
      el.replaceChildren();
    });
  },
};
```

The template maps the theme's tokens to `--ws-*` CSS variables, as [Style a plugin widget for both themes](style-a-plugin-widget.md) describes. The frame has no network unless the manifest declares it, so bundle every library into the package and pin each dependency to an exact version. [Plugin module contract](../../reference/plugins/module-contract.mdx) describes the module in full.

## 5. Build, test and verify

From the plugin's folder:

```bash
npm ci && npm test && npm run build && npm run verify
```

The build prints the package's folder, its `checksum` and its version digest. `npm run verify` checks the package the way the API's discovery does.

From the repository root, check that every plugin follows the rules in `PLUGINS.md`:

```bash
node scripts/check-plugins.mjs
```

## 6. Try it on a local stack

1. Start the local stack with `make up` in `finos-workspace/local`. The app runs at `http://localhost:1420`.
2. From the plugin's folder, install the build into the stack's plugins directory:

   ```bash
   WORKSPACE_PLUGINS_DIR=../../finos-workspace/widget-plugins npm run install:workspace
   ```

3. Rescan, approve, enable and grant the plugin, as [Review and enable a widget plugin](review-and-enable-a-plugin.md) describes.
4. Give a data backend a widget with `"type": "heatmap"` in its `widgets.json`, connect the backend, and add the widget to a dashboard.
5. Change the plugin through a development version, never by editing the approved files. [Build and try a widget plugin](build-a-plugin.md#6-start-a-development-version) describes how, and how `npm run dev:workspace` syncs each build.

## 7. Open a pull request

Open the pull request into `main` of `finos-workspace-plugins`. CI runs the plugin's own workflow (`npm ci`, `npm test`, `npm run build`, `npm run verify`) and `plugin-rules.yml`. Once it is merged, [release the plugin](release-a-plugin.md).
