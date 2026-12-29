import Link from "@docusaurus/Link";
import { channels, newsletter } from "../../data/community";
import styles from "./styles.module.css";

export default function Community() {
  return (
    <section className={styles.band} aria-label="Community">
      <div>
        <h2 className={styles.heading}>Follow the project</h2>
        <p className={styles.text}>{newsletter.text}</p>
        {newsletter.url === null ? (
          <span className={styles.soonButton}>Newsletter coming soon</span>
        ) : (
          <Link className="button button--primary button--lg" href={newsletter.url}>
            {newsletter.action}
          </Link>
        )}
      </div>
      <ul className={styles.channels}>
        {channels.map((channel) => (
          <li key={channel.name}>
            {channel.url === null ? (
              <span className={styles.name}>
                {channel.name}
                <small>Coming soon</small>
              </span>
            ) : (
              <Link className={styles.name} href={channel.url}>
                {channel.action}
              </Link>
            )}
            <span>{channel.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
