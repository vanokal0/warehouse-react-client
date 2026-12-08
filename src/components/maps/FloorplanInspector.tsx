import {
  isFreeCell,
  reassignRoom,
  removeRoom,
  roomCellCounts,
  roomKeyAt,
  roomNumberOfKey,
  setEntrance,
  shelfAt,
  shelfOccupancy,
  shelvesInRoom,
  tileAt,
  TILE_LABELS,
} from "../../utils/floorplanDraft";
import TextButton from "../buttons/TextButton";
import BeaconInspector from "./BeaconInspector";
import { EditorApi, onDraft } from "./floorplanEditorTypes";
import ShelfInspector from "./ShelfInspector";
import styles from "./FloorplanEditor.module.css";

/** Properties of the selected element. */
export default function FloorplanInspector({ api }: { api: EditorApi }) {
  const { draft, beacons } = api.snapshot;
  const selection = api.selection;

  const body = (() => {
    if (!selection) {
      return <p className={styles.muted}>Оберіть елемент на плані або у списку.</p>;
    }
    switch (selection.kind) {
      case "shelf": {
        const shelf = draft.shelves.find((s) => s.code === selection.code);
        return shelf ? <ShelfInspector key={shelf.code} api={api} shelf={shelf} cell={selection.cell} /> : null;
      }
      case "beacon": {
        const beacon = beacons.find((b) => b.code === selection.code);
        return beacon ? (
          <BeaconInspector key={`${beacon.code}|${beacon.x}|${beacon.y}|${beacon.beaconId}`} api={api} beacon={beacon} />
        ) : null;
      }
      case "room": {
        const room = draft.rooms.find((r) => r.key === selection.key);
        if (!room) return null;
        const used = new Set(draft.rooms.map((r) => r.roomNumber));
        const shelves = shelvesInRoom(draft, room.key);
        const known = api.wmsRooms.some((r) => r.number === room.roomNumber);
        return (
          <div className={styles.props}>
            <p>
              <i className={styles.swatch} style={{ background: api.roomColor(room.key), display: "inline-block" }} />{" "}
              Кімната <strong>{room.roomNumber}</strong> · {roomCellCounts(draft).get(room.key) ?? 0} клітинок ·{" "}
              {shelves.length} стелажів
            </p>
            <label className={styles.field}>
              Кімната WMS
              <select
                value={room.roomNumber}
                onChange={(e) => {
                  const result = reassignRoom(draft, room.key, e.target.value);
                  if (result.ok) api.edit(onDraft(() => result.draft));
                  else api.notify({ kind: "error", text: result.error });
                }}
              >
                {!known && <option value={room.roomNumber}>{room.roomNumber} (недоступна)</option>}
                {api.wmsRooms.map((r) => (
                  <option key={r.number} value={r.number} disabled={used.has(r.number) && r.number !== room.roomNumber}>
                    {r.number} ({r.type})
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.actions}>
              <TextButton textValue="Малювати цю кімнату" isSmall isSecondary onClick={() => api.activateRoom(room.key)} />
              <TextButton
                textValue="Видалити кімнату"
                theme="red"
                isSmall
                onClick={() => {
                  if (
                    shelves.length > 0 &&
                    !window.confirm(`Разом із кімнатою буде видалено стелажі: ${shelves.map((s) => s.code).join(", ")}. Продовжити?`)
                  ) {
                    return;
                  }
                  api.edit(onDraft((d) => removeRoom(d, room.key)));
                  api.select(null);
                }}
              />
            </div>
          </div>
        );
      }
      case "cell": {
        const { x, y } = selection;
        const tile = tileAt(draft, x, y);
        const roomNumber = roomNumberOfKey(draft, roomKeyAt(draft, x, y));
        const shelf = shelfAt(draft, x, y);
        const isEntrance = draft.entrance?.x === x && draft.entrance?.y === y;
        const canBeEntrance = !isEntrance && isFreeCell(draft, shelfOccupancy(draft), x, y);
        return (
          <div className={styles.props}>
            <p>
              Клітинка <strong>({x}, {y})</strong>: {TILE_LABELS[tile]}
              {roomNumber && ` · кімната ${roomNumber}`}
              {shelf && ` · стелаж ${shelf.code}`}
              {isEntrance && " · вхід"}
            </p>
            {canBeEntrance && (
              <div className={styles.actions}>
                <TextButton
                  textValue="Зробити входом"
                  isSmall
                  isSecondary
                  onClick={() => {
                    api.edit(onDraft((d) => setEntrance(d, { x, y })));
                    api.select({ kind: "entrance" });
                  }}
                />
              </div>
            )}
          </div>
        );
      }
      case "entrance":
        return (
          <div className={styles.props}>
            <p>
              Вхід до складу{draft.entrance ? ` (${draft.entrance.x}, ${draft.entrance.y})` : ""} — початкова точка
              навігації.
            </p>
            <p className={styles.muted}>Щоб перемістити вхід, оберіть інструмент «Вхід» (режим «Будівля») і клацніть прохідну клітинку.</p>
          </div>
        );
    }
  })();

  return (
    <section className={styles.card} aria-label="Властивості">
      <h3>Властивості</h3>
      {body ?? <p className={styles.muted}>Елемент більше не існує.</p>}
    </section>
  );
}

