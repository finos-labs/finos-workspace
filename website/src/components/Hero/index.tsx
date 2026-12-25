import Link from "@docusaurus/Link";
import useBaseUrl from "@docusaurus/useBaseUrl";
import ThemedImage from "@theme/ThemedImage";
import Community from "../Community";
import styles from "./styles.module.css";

const highlights = [
  { to: "/concepts/connector", title: "Connect your data", text: "Connect any web server that lists its widgets in a widgets.json file. The examples are in Python and TypeScript." },
  { to: "/concepts/dashboard", title: "Build dashboards", text: "Put reports, news feeds, PDFs and web pages side by side. Link widgets, and one change updates them all." },
  { to: "/concepts/app", title: "Save apps", text: "Turn a dashboard into a template. Each person who opens it gets a dashboard of their own." },
  { to: "/concepts/agent", title: "Ask the Agent", text: "Ask a question about a dashboard. The Agent reads the data behind the widgets and the files you attach." },
  { to: "/concepts/mcp-companion", title: "Use your AI tools", text: "Let an AI tool such as Claude Code build and change dashboards in your open tab, with your permissions." },
  { to: "/concepts/plugin", title: "Add widget types", text: "Plugins add new kinds of widgets, such as charts." },
];

const sections = [
  { to: "/features", title: "Features", text: "Use dashboards, widgets, apps, the Agent and sharing." },
  { to: "/concepts", title: "Concepts", text: "See how widgets, connectors, apps and plugins fit together." },
  { to: "/tutorials", title: "Tutorials", text: "Build a backend, an agent or a plugin, and deploy with Docker Compose or Kubernetes." },
  { to: "/reference", title: "Reference", text: "Look up every setting, API, schema and protocol, generated from the code." },
];

export default function Hero() {
  const dark = useBaseUrl("/img/home-dashboard-dark.png");
  const light = useBaseUrl("/img/home-dashboard-light.png");
  return (
    <>
      <section className={styles.hero}>
        <div>
          <h1 className={styles.title}>FINOS Workspace</h1>
          <p className={styles.tagline}>
            An open, self-hosted analytics workspace for financial institutions. Connect your data, arrange it in dashboards, and work with it through an AI Agent and your own AI tools.
          </p>
          <div className={styles.actions}>
            <Link className="button button--primary button--lg" to="/quick-start">
              Quick Start
            </Link>
            <Link className={styles.textLink} href="https://github.com/finos-labs/finos-workspace">
              View on GitHub
            </Link>
          </div>
        </div>
        <ThemedImage
          className={styles.screenshot}
          alt="A FINOS Workspace dashboard with sample portfolio, company and news widgets"
          sources={{ dark, light }}
          width={2560}
          height={1280}
        />
      </section>
      <section className={styles.grid}>
        {highlights.map((item) => (
          <Link key={item.to} to={item.to} className={styles.card}>
            <span className={styles.cardTitle}>{item.title}</span>
            <span>{item.text}</span>
          </Link>
        ))}
      </section>
      <Community />
      <h2 className={styles.heading}>Documentation</h2>
      <ul className={styles.list}>
        {sections.map((item) => (
          <li key={item.to}>
            <Link to={item.to}>{item.title}</Link>
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
