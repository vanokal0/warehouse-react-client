import { useState } from "react";
import { createStoragePlace } from "../../api/warehouseMap";
import { GridCellData } from "../../typing";
import {
  addSlot,
  addTargetBeacon,
  DraftShelf,
  MAX_SHELF_LEVEL,
  nextFreeLevel,
  normalizeCode,
  rectContains,
  removeSlot,
  renameShelf,
  roomNumberOfKey,
  shelfRoomKey,
  updateShelfGeometry,
  updateSlotLevel,
} from "../../utils/floorplanDraft";
import TextButton from "../buttons/TextButton";
import { EditorApi, errorText, onBeacons, onDraft } from "./floorplanEditorTypes";
import styles from "./FloorplanEditor.module.css";

type Props = { api: EditorApi; shelf: DraftShelf; cell?: GridCellData };

/** Shelf properties and storage place positions. Re-mount with `key={shelf.code}`. */
export default function ShelfInspector({ api, shelf, cell }: Props) {
  const { draft, beacons } = api.snapshot;
  const roomNumber = roomNumberOfKey(draft, shelfRoomKey(draft, shelf));
  const [code, setCode] = useState(shelf.code);
  const [placeCode, setPlaceCode] = useState("");
  const [level, setLevel] = useState("");
  const [newPlace, setNewPlace] = useState("");
  const [busy, setBusy] = useState(false);

  const activeCell = cell && rectContains(shelf, cell.x, cell.y) ? cell : undefined;
  const candidates = [...api.places.values()]
    .filter((p) => p.roomNumber === roomNumber && !api.slots.has(p.code))
    .sort((a, b) => a.code.localeCompare(b.code));
  const chosenPlace = candidates.some((p) => p.code === placeCode) ? placeCode : candidates[0]?.code ?? "";
  const defaultLevel = activeCell ? nextFreeLevel(shelf, activeCell.x, activeCell.y) : 0;
  const targetByPlace = new Map(
    beacons.filter((b) => b.type === "TARGET" && b.storagePlaceCode).map((b) => [b.storagePlaceCode!, b.code])
  );
  const slots = [...shelf.storagePlaces].sort((a, b) => a.y - b.y || a.x - b.x || a.level - b.level);

  const rename = () => {
    if (normalizeCode(code) === shelf.code) {
      setCode(shelf.code);
      return;
    }
    const result = renameShelf(draft, shelf.code, code);
    if (!result.ok) {
      api.notify({ kind: "error", text: result.error });
      setCode(shelf.code);
      return;
    }
    api.edit(onDraft(() => result.draft));
    api.select({ kind: "shelf", code: result.code, cell });
  };

  const setGeometry = (field: "x" | "y" | "width" | "height", raw: string) => {
    const value = Number(raw);
    if (raw === "" || !Number.isInteger(value)) return;
    if ((field === "width" || field === "height") && value < 1) return;
    api.edit(onDraft((d) => updateShelfGeometry(d, shelf.code, { ...pick(shelf), [field]: value })));
  };

  const handleAssign = () => {
    if (!activeCell || !chosenPlace) return;
    const lvl = level === "" ? defaultLevel : Number(level);
    const result = addSlot(draft, shelf.code, {
      storagePlaceCode: chosenPlace,
      x: activeCell.x,
      y: activeCell.y,
      level: lvl,
    });
    if (!result.ok) {
      api.notify({ kind: "error", text: result.error });
      return;
    }
    api.edit(onDraft(() => result.draft));
    setPlaceCode("");
    setLevel("");
    api.notify({
      kind: "success",
      text: `Місце ${chosenPlace} розміщено на стелажі ${shelf.code} (${activeCell.x}, ${activeCell.y}), рівень ${lvl}.`,
    });
  };

  const handleRemoveSlot = (place: string) => {
    api.edit(onDraft((d) => removeSlot(d, shelf.code, place)));
    const target = targetByPlace.get(place);
    if (target) {
      api.notify({
        kind: "warning",
        text: `Місце ${place} знято зі стелажа. TARGET-маяк ${target} тепер потребує рішення (нове місце або видалення).`,
      });
    }
  };

  const handleAddTarget = (place: string, x: number, y: number) => {
    const result = addTargetBeacon(beacons, place, { x: x + 0.5, y: y + 0.5 });
    api.edit(onBeacons(() => result.beacons));
    api.select({ kind: "beacon", code: result.code });
  };

  const handleCreatePlace = async () => {
    if (!roomNumber || !newPlace.trim()) return;
    setBusy(true);
    try {
      const created = await createStoragePlace(roomNumber, newPlace.trim());
      api.onPlaceCreated(created);
      setPlaceCode(created.code);
      setNewPlace("");
      api.notify({
        kind: "success",
        text: `Місце ${created.code} створено в кімнаті ${roomNumber}. Тепер розмістіть його на стелажі.`,
      });
    } catch (error) {
      api.notify({ kind: "error", text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.props}>
      <p>
        Стелаж <strong>{shelf.code}</strong> · кімната <strong>{roomNumber ?? "—"}</strong>
      </p>
      <label className={styles.field}>
        Код стелажа
        <input
          value={code}
          maxLength={32}
          onChange={(e) => setCode(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </label>
      <div className={styles.row}>
        {(
          [
            ["x", "X"],
            ["y", "Y"],
            ["width", "Ширина"],
            ["height", "Глибина"],
          ] as const
        ).map(([field, label]) => (
          <label key={field} className={styles.field}>
            {label}
            <input
              type="number"
              min={field === "width" || field === "height" ? 1 : 0}
              value={shelf[field]}
              onChange={(e) => setGeometry(field, e.target.value)}
            />
          </label>
        ))}
      </div>

      <h4>Місця зберігання на стелажі ({slots.length})</h4>
      {slots.length === 0 ? (
        <p className={styles.muted}>Місць ще немає.</p>
      ) : (
        <table className={styles["slot-table"]}>
          <thead>
            <tr>
              <th>Місце</th>
              <th>Комірка</th>
              <th>Рівень</th>
              <th>Маяк</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {slots.map((slot) => {
              const inCell = activeCell && slot.x === activeCell.x && slot.y === activeCell.y;
              const target = targetByPlace.get(slot.storagePlaceCode);
              return (
                <tr key={slot.storagePlaceCode} className={inCell ? styles["highlight-cell"] : undefined}>
                  <td>
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() => api.select({ kind: "shelf", code: shelf.code, cell: { x: slot.x, y: slot.y } })}
                    >
                      {slot.storagePlaceCode}
                    </button>
                  </td>
                  <td>
                    ({slot.x}, {slot.y})
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      max={MAX_SHELF_LEVEL}
                      aria-label={`Рівень місця ${slot.storagePlaceCode}`}
                      value={slot.level}
                      onChange={(e) =>
                        e.target.value !== "" &&
                        api.edit(onDraft((d) => updateSlotLevel(d, shelf.code, slot.storagePlaceCode, Number(e.target.value))))
                      }
                    />
                  </td>
                  <td>
                    {target ? (
                      <button type="button" className={styles.link} onClick={() => api.select({ kind: "beacon", code: target })}>
                        {target}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles["mini-button"]}
                        aria-label={`Додати TARGET для ${slot.storagePlaceCode}`}
                        onClick={() => handleAddTarget(slot.storagePlaceCode, slot.x, slot.y)}
                      >
                        + TARGET
                      </button>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className={`${styles["mini-button"]} ${styles.danger}`}
                      aria-label={`Зняти місце ${slot.storagePlaceCode}`}
                      onClick={() => handleRemoveSlot(slot.storagePlaceCode)}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h4>Розмістити місце</h4>
      {!activeCell ? (
        <p className={styles.muted}>Клацніть комірку стелажа на плані, щоб розмістити в ній місце.</p>
      ) : !roomNumber ? (
        <p className={styles.muted}>Стелаж не стоїть у розміченій кімнаті.</p>
      ) : (
        <>
          <p className={styles.muted}>
            Обрана комірка: ({activeCell.x}, {activeCell.y})
          </p>
          {candidates.length === 0 ? (
            <p className={styles.muted}>У кімнаті {roomNumber} немає нерозміщених місць — створіть нове нижче.</p>
          ) : (
            <div className={styles.row}>
              <label className={styles.field}>
                Місце зберігання
                <select value={chosenPlace} onChange={(e) => setPlaceCode(e.target.value)}>
                  {candidates.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.field} style={{ flex: "0 0 70px" }}>
                Рівень
                <input
                  type="number"
                  min={0}
                  max={MAX_SHELF_LEVEL}
                  value={level === "" ? defaultLevel : level}
                  onChange={(e) => setLevel(e.target.value)}
                />
              </label>
              <TextButton textValue="Розмістити" isSmall onClick={handleAssign} />
            </div>
          )}
          <div className={styles.row}>
            <label className={styles.field}>
              Нове місце (код)
              <input
                value={newPlace}
                maxLength={32}
                placeholder="напр. A-01"
                onChange={(e) => setNewPlace(e.target.value)}
              />
            </label>
            <TextButton
              textValue="Створити місце"
              isSmall
              isSecondary
              disabled={busy || !newPlace.trim()}
              onClick={handleCreatePlace}
            />
          </div>
          <p className={styles.muted}>Нове місце одразу створюється у WMS (кімната {roomNumber}).</p>
        </>
      )}

      <div className={styles.actions}>
        <TextButton textValue="Видалити стелаж" theme="red" isSmall onClick={() => api.removeShelf(shelf.code)} />
      </div>
    </div>
  );
}

const pick = (s: DraftShelf) => ({ x: s.x, y: s.y, width: s.width, height: s.height });

