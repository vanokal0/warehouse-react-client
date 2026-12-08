import { roomNumberOfKey, shelfRoomKey } from "../../utils/floorplanDraft";
import { EditorApi } from "./floorplanEditorTypes";
import styles from "./FloorplanEditor.module.css";

/** Shelves list and storage places not yet positioned ("Стелажі та місця" mode). */
export default function FloorplanShelvesPanel({ api }: { api: EditorApi }) {
  const { draft } = api.snapshot;
  const unplaced = [...api.places.values()]
    .filter((p) => !api.slots.has(p.code))
    .sort((a, b) => a.code.localeCompare(b.code));
  const drawnRooms = new Set(draft.rooms.map((r) => r.roomNumber));

  return (
    <section className={styles.card} aria-label="Стелажі плану">
      <h3>Стелажі</h3>
      <p className={styles.muted}>
        Інструментом «Намалювати стелаж» протягніть прямокутник у межах кімнати. Потім клацніть комірку
        стелажа та призначте їй місце зберігання (кілька місць — різні комірки або рівні).
      </p>
      <ul className={styles.list}>
        {draft.shelves.length === 0 && <li className={styles.muted}>Стелажів ще немає.</li>}
        {draft.shelves.map((shelf) => {
          const selected = api.selection?.kind === "shelf" && api.selection.code === shelf.code;
          const room = roomNumberOfKey(draft, shelfRoomKey(draft, shelf));
          return (
            <li key={shelf.code} className={`${styles["list-item"]} ${selected ? styles.selected : ""}`}>
              <button
                type="button"
                className={`${styles.link} ${styles.grow}`}
                aria-label={`Стелаж ${shelf.code}`}
                onClick={() => api.select({ kind: "shelf", code: shelf.code, cell: { x: shelf.x, y: shelf.y } })}
              >
                {shelf.code}
              </button>
              <span className={styles.muted}>
                {room ?? "без кімнати"} · {shelf.width}×{shelf.height} · місць: {shelf.storagePlaces.length}
              </span>
            </li>
          );
        })}
      </ul>
      <h4>Нерозміщені місця зберігання ({unplaced.length})</h4>
      {unplaced.length === 0 ? (
        <p className={styles.muted}>Усі місця складу розміщені на стелажах.</p>
      ) : (
        <ul className={styles.list}>
          {unplaced.map((p) => (
            <li key={p.code} className={styles["list-item"]}>
              <span className={styles.grow}>{p.code}</span>
              <span className={styles.muted}>
                {p.roomNumber}
                {drawnRooms.has(p.roomNumber) ? "" : " (кімнати немає на плані)"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

