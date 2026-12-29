---
title: Plugin
sidebar_position: 8
---

# Plugin

A plugin adds a new type of [widget](widget.md), such as a chart. It is a package that a developer builds outside the FINOS Workspace repository.

- The person who deploys FINOS Workspace places the package on the server.
- A superuser reviews and approves it.
- An organization's [admin](admin.md) enables it, and roles grant it to users.
- Each widget of a plugin runs in a sandboxed frame and never receives the user's credentials.

## Community plugins

:::warning[Community plugins are not verified]

Developers in the community build these plugins. This page only collects and documents them. The FINOS Workspace maintainers have not reviewed them for security or licensing.

FINOS Workspace is under the Apache License 2.0, but a plugin can have a different license. Some licenses are restrictive, including commercial and business licenses. Always check the license of a plugin, and of the libraries in it, before you install it.

:::

| Plugin | What it adds and where to find it |
|---|---|
| **3D surface** | A grid of values in 3D, such as implied volatility by strike and expiry. Uses ExchangesChart.<br />[exchangesdotcom/exchanges-chart](https://github.com/exchangesdotcom/exchanges-chart/tree/main/finos-workspace) |
| **AG Grid** | Tables with sorting, filters, pivots and charts, and a SQL editor. Uses AG Grid Enterprise.<br />[openbq-org/finos-workspace-plugins](https://github.com/openbq-org/finos-workspace-plugins/tree/main/ag-grid) |
| **Maps** | Points, regions, shapes and flows on a map, drawn with MapLibre.<br />[openbq-org/finos-workspace-plugins](https://github.com/openbq-org/finos-workspace-plugins/tree/main/map-widget)<br />[Adventures-OpenBQ/charting-plugins](https://github.com/Adventures-OpenBQ/charting-plugins/tree/main/maps)<br />[Adventures-OpenBQ/finos-workspace-maplibre](https://github.com/Adventures-OpenBQ/finos-workspace-maplibre) |
| **Marquee** | Scrolling text, headlines and prices.<br />[openbq-org/finos-workspace-plugins](https://github.com/openbq-org/finos-workspace-plugins/tree/main/marquee) |
| **Mermaid** | Flowcharts, sequence diagrams, Gantt charts and other Mermaid diagrams.<br />[openbq-org/finos-workspace-plugins](https://github.com/openbq-org/finos-workspace-plugins/tree/main/mermaid) |
| **Perspective** | Pivot tables and charts for large or live data.<br />[openbq-org/finos-workspace-plugins](https://github.com/openbq-org/finos-workspace-plugins/tree/main/perspective) |
| **Plotly** | Any Plotly figure that a backend returns.<br />[openbq-org/finos-workspace-plugins](https://github.com/openbq-org/finos-workspace-plugins/tree/main/plotly-charts) |
| **Price chart** | Candlestick charts. KLineChart has live candles with volume, and intraday lines. ExchangesChart has indicators and drawing tools.<br />[Adventures-OpenBQ/charting-plugins](https://github.com/Adventures-OpenBQ/charting-plugins/tree/main/kline-charts)<br />[exchangesdotcom/exchanges-chart](https://github.com/exchangesdotcom/exchanges-chart/tree/main/finos-workspace) |
| **React Flow** | Flow diagrams that people can edit.<br />[openbq-org/finos-workspace-plugins](https://github.com/openbq-org/finos-workspace-plugins/tree/main/react-flow) |
| **Vega** | Vega and Vega-Lite charts.<br />[Adventures-OpenBQ/charting-plugins](https://github.com/Adventures-OpenBQ/charting-plugins/tree/main/vega) |

- **Install one:** [Deploy a widget plugin](../tutorials/plugins/deploy-a-plugin.md), then [Review and enable a widget plugin](../tutorials/plugins/review-and-enable-a-plugin.md)
- **Add yours:** open a pull request that adds a row to this table, as [Contribute](../tutorials/contribute/index.md) describes

## Where to go

- **Use it:** [Plugins](../features/plugins/index.md)
- **Build it:** [Build your first widget plugin](../tutorials/plugins/build-your-first-widget-plugin.md)
- **Look it up:** [Plugin package and manifest](../reference/plugins/package-and-manifest.mdx), [Plugin frame policy](../reference/plugins/frame-policy.mdx)
