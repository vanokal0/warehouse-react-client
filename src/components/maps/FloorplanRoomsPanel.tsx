import { useState } from "react";
import { addRoom, roomCellCounts, shelvesInRoom } from "../../utils/floorplanDraft";
import TextButton from "../buttons/TextButton";
import { EditorApi } from "./floorplanEditorTypes";
import styles from "./FloorplanEditor.module.css";

/** Rooms drawn on the plan, each bound to an existing WMS room ("Кімнати" mode). */
export default function FloorplanRoomsPanel({ api }: { api: EditorApi }) {
  const { draft } = api.snapshot;
  const used = new Set(draft.rooms.map((r) => r.roomNumber));
  const free = api.wmsRooms.filter((r) => !used.has(r.number));
  const [roomNumber, setRoomNumber] = useState("");
  const counts = roomCellCounts(draft);
  const chosen = free.some((r) => r.number === roomNumber) ? roomNumber : free[0]?.number ?? "";

  const handleAdd = () => {
    if (!chosen) return;
    const result = addRoom(draft, chosen);
    if (!result.ok) {
      api.notify({ kind: "error", text: result.error });
      return;
    }
    api.edit((s) => ({ ...s, draft: result.draft }));
    api.activateRoom(result.key);
    api.notify({ kind: "info", text: `Кімнату ${chosen} додано. Розмітьте її клітинки на плані.` });
  };

  return (
    <section className={styles.card} aria-label="Кімнати плану">
      <h3>Кімнати</h3>
      <p className={styles.muted}>
        Оберіть кімнату WMS і розмітьте її підлогу. Стелажі можна ставити лише в межах однієї кімнати.
      </p>
      <ul className={styles.list}>
        {draft.rooms.length === 0 && <li className={styles.muted}>Кімнат на плані ще немає.</li>}
        {draft.rooms.map((room) => {
          const active = api.activeRoomKey === room.key;
          const selected = api.selection?.kind === "room" && api.selection.key === room.key;
          return (
            <li key={room.key} className={`${styles["list-item"]} ${selected ? styles.selected : ""}`}>
              <i className={styles.swatch} style={{ background: api.roomColor(room.key) }} />
              <button
                type="button"
                className={`${styles.link} ${styles.grow}`}
                aria-label={`Кімната ${room.roomNumber}`}
                onClick={() => api.select({ kind: "room", key: room.key })}
              >
                {room.roomNumber}
              </button>
              <span className={styles.muted}>
                {counts.get(room.key) ?? 0} кл. · {shelvesInRoom(draft, room.key).length} ст.
              </span>
              <button
                type="button"
                className={styles["mini-button"]}
                aria-pressed={active}
                onClick={() => api.activateRoom(room.key)}
                title="Малювати цю кімнату"
              >
                {active ? "✓ Малюю" : "Малювати"}
              </button>
            </li>
          );
        })}
      </ul>
      {free.length > 0 ? (
        <div className={styles.row}>
          <label className={styles.field}>
            Кімната WMS
            <select value={chosen} onChange={(e) => setRoomNumber(e.target.value)}>
              {free.map((r) => (
                <option key={r.number} value={r.number}>
                  {r.number} ({r.type})
                </option>
              ))}
            </select>
          </label>
          <TextButton textValue="Додати кімнату" isSmall onClick={handleAdd} />
        </div>
      ) : (
        <p className={styles.muted}>Усі кімнати складу вже додано на план.</p>
      )}
    </section>
  );
}

