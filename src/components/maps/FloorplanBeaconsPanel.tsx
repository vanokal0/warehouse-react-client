import { beaconPosition } from "../../utils/floorplanDraft";
import { EditorApi } from "./floorplanEditorTypes";
import styles from "./FloorplanEditor.module.css";

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, ""));

/** Beacon list with beacons that must be resolved before saving ("Маяки" mode). */
export default function FloorplanBeaconsPanel({ api }: { api: EditorApi }) {
  const { beacons } = api.snapshot;
  const problematic = beacons.filter((b) => api.beaconProblems.has(b.code));

  return (
    <section className={styles.card} aria-label="Маяки плану">
      <h3>Маяки</h3>
      <p className={styles.muted}>
        ROUTING — маяк на прохідній клітинці (коридор, підлога, двері). TARGET — маяк місця зберігання: ставиться на
        комірку стелажа і рухається разом із нею.
      </p>

      {problematic.length > 0 && (
        <div className={`${styles.message} ${styles.error}`} role="group" aria-label="Маяки, що потребують рішення">
          <strong>Потребують рішення перед збереженням: {problematic.length}</strong>
          <ul className={styles.list} style={{ width: "100%" }}>
            {problematic.map((b) => (
              <li key={b.code} className={`${styles["list-item"]} ${styles.problem}`} style={{ flexWrap: "wrap" }}>
                <span className={`${styles.badge} ${b.type === "TARGET" ? styles.target : styles.routing}`}>
                  {b.type}
                </span>
                <strong className={styles.grow}>{b.code}</strong>
                <button
                  type="button"
                  className={styles["mini-button"]}
                  onClick={() => api.select({ kind: "beacon", code: b.code })}
                >
                  Вирішити
                </button>
                <button
                  type="button"
                  className={`${styles["mini-button"]} ${styles.danger}`}
                  aria-label={`Видалити маяк ${b.code}`}
                  onClick={() => api.removeBeacon(b.code)}
                >
                  Видалити
                </button>
                <ul className={styles.problems} style={{ width: "100%" }}>
                  {api.beaconProblems.get(b.code)!.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className={styles.list}>
        {beacons.length === 0 && <li className={styles.muted}>Маяків ще немає.</li>}
        {beacons.map((b) => {
          const selected = api.selection?.kind === "beacon" && api.selection.code === b.code;
          const pos = beaconPosition(b, api.slots);
          return (
            <li
              key={b.code}
              className={`${styles["list-item"]} ${selected ? styles.selected : ""} ${
                api.beaconProblems.has(b.code) ? styles.problem : ""
              }`}
            >
              <span className={`${styles.badge} ${b.type === "TARGET" ? styles.target : styles.routing}`}>
                {b.type === "TARGET" ? "T" : "R"}
              </span>
              <button
                type="button"
                className={`${styles.link} ${styles.grow}`}
                aria-label={`Маяк ${b.code}`}
                onClick={() => api.select({ kind: "beacon", code: b.code })}
              >
                {b.code}
              </button>
              <span className={styles.muted}>
                {b.type === "TARGET"
                  ? b.storagePlaceCode ?? "без місця"
                  : `(${fmt(pos.x)}; ${fmt(pos.y)})`}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

