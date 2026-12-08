import { Issue, IssueTarget } from "../../utils/floorplanDraft";
import styles from "./FloorplanEditor.module.css";

const VISIBLE_ISSUES = 30;

type Props = {
  issues: Issue[];
  beaconProblemCount: number;
  onShow: (target: IssueTarget) => void;
  onShowBeacons: () => void;
};

/** Validation summary; everything listed here blocks saving. */
export default function FloorplanIssuesPanel({ issues, beaconProblemCount, onShow, onShowBeacons }: Props) {
  const total = issues.length + beaconProblemCount;
  return (
    <section className={styles.card} aria-label="Перевірка плану" id="floorplan-issues">
      <h3>Перевірка плану</h3>
      {total === 0 ? (
        <p className={styles["ok-chip"]} style={{ alignSelf: "flex-start" }}>
          Проблем не знайдено
        </p>
      ) : (
        <>
          <p className={styles.muted}>Виправте ці проблеми перед збереженням.</p>
          {beaconProblemCount > 0 && (
            <div className={`${styles["list-item"]} ${styles.problem}`}>
              <span className={styles.grow}>Маяки, що потребують рішення: {beaconProblemCount}</span>
              <button type="button" className={styles["mini-button"]} onClick={onShowBeacons}>
                До маяків
              </button>
            </div>
          )}
          <ul className={styles.list}>
            {issues.slice(0, VISIBLE_ISSUES).map((issue, i) => (
              <li key={i} className={`${styles["list-item"]} ${styles.problem}`}>
                <span className={styles.grow} style={{ whiteSpace: "normal" }}>
                  {issue.message}
                </span>
                {issue.target && (
                  <button type="button" className={styles["mini-button"]} onClick={() => onShow(issue.target!)}>
                    Показати
                  </button>
                )}
              </li>
            ))}
          </ul>
          {issues.length > VISIBLE_ISSUES && (
            <p className={styles.muted}>…та ще {issues.length - VISIBLE_ISSUES}.</p>
          )}
        </>
      )}
    </section>
  );
}

