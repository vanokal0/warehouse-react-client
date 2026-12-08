import { useState } from "react";
import { NavNodeData } from "../../typing";
import {
  beaconPosition,
  MAX_BEACON_CODE_LENGTH,
  MAX_BEACON_ID_LENGTH,
  updateBeacon,
} from "../../utils/floorplanDraft";
import TextButton from "../buttons/TextButton";
import { EditorApi, onBeacons } from "./floorplanEditorTypes";
import styles from "./FloorplanEditor.module.css";

type Props = { api: EditorApi; beacon: NavNodeData };

/** Beacon properties and resolution actions. Re-mount with `key={beacon.code}`. */
export default function BeaconInspector({ api, beacon }: Props) {
  const { beacons } = api.snapshot;
  const saved = api.savedBeaconCodes.has(beacon.code);
  const problems = api.beaconProblems.get(beacon.code) ?? [];
  const position = beaconPosition(beacon, api.slots);
  const [code, setCode] = useState(beacon.code);
  const [beaconId, setBeaconId] = useState(beacon.beaconId ?? "");
  const [coords, setCoords] = useState({ x: String(beacon.x), y: String(beacon.y) });

  const patch = (change: Partial<NavNodeData>) => api.edit(onBeacons((list) => updateBeacon(list, beacon.code, change)));

  const rename = () => {
    const next = code.trim();
    if (next === beacon.code) return;
    if (!next || next.length > MAX_BEACON_CODE_LENGTH) {
      api.notify({ kind: "error", text: `Код маяка: 1–${MAX_BEACON_CODE_LENGTH} символи.` });
      setCode(beacon.code);
      return;
    }
    if (beacons.some((b) => b.code === next)) {
      api.notify({ kind: "error", text: `Маяк з кодом ${next} вже існує.` });
      setCode(beacon.code);
      return;
    }
    patch({ code: next });
    api.select({ kind: "beacon", code: next });
  };

  const commitBeaconId = () => {
    const next = beaconId.trim() || null;
    if (next !== (beacon.beaconId ?? null)) patch({ beaconId: next });
  };

  const commitCoords = () => {
    const x = Number(coords.x);
    const y = Number(coords.y);
    if (coords.x === "" || coords.y === "" || !Number.isFinite(x) || !Number.isFinite(y)) {
      setCoords({ x: String(beacon.x), y: String(beacon.y) });
      return;
    }
    if (x !== beacon.x || y !== beacon.y) patch({ x, y });
  };

  const linkedBy = new Map(
    beacons
      .filter((b) => b.type === "TARGET" && b.storagePlaceCode && b.code !== beacon.code)
      .map((b) => [b.storagePlaceCode!, b.code])
  );
  const positioned = [...api.slots.keys()].sort();
  const current = beacon.storagePlaceCode;

  const assignPlace = (place: string) => {
    const ref = place ? api.slots.get(place) : undefined;
    patch({
      storagePlaceCode: place || null,
      ...(ref ? { x: ref.slot.x + 0.5, y: ref.slot.y + 0.5 } : {}),
    });
  };

  return (
    <div className={styles.props}>
      <p>
        <span className={`${styles.badge} ${beacon.type === "TARGET" ? styles.target : styles.routing}`}>
          {beacon.type}
        </span>{" "}
        Маяк <strong>{beacon.code}</strong>
      </p>

      {problems.length > 0 && (
        <div className={`${styles.message} ${styles.error}`} role="group" aria-label="Проблеми маяка">
          <ul className={styles.problems}>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <label className={styles.field}>
        Код маяка
        <input
          value={code}
          maxLength={MAX_BEACON_CODE_LENGTH}
          disabled={saved}
          onChange={(e) => setCode(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </label>
      {saved && (
        <p className={styles.muted}>
          Код збереженого маяка не змінюється — так зберігаються його звʼязки із завданнями.
        </p>
      )}

      <div className={styles.row}>
        <label className={styles.field}>
          Beacon ID (mock)
          <input
            value={beaconId}
            maxLength={MAX_BEACON_ID_LENGTH}
            placeholder="необовʼязково"
            onChange={(e) => setBeaconId(e.target.value)}
            onBlur={commitBeaconId}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </label>
        <TextButton
          textValue="Згенерувати"
          isSmall
          isSecondary
          onClick={() => {
            const id = `MOCK-${api.warehouseNumber}-${beacon.code}`.slice(0, MAX_BEACON_ID_LENGTH);
            setBeaconId(id);
            patch({ beaconId: id });
          }}
        />
      </div>

      {beacon.type === "ROUTING" ? (
        <>
          <div className={styles.row}>
            {(["x", "y"] as const).map((axis) => (
              <label key={axis} className={styles.field}>
                {axis.toUpperCase()}
                <input
                  type="number"
                  step={0.5}
                  value={coords[axis]}
                  onChange={(e) => setCoords({ ...coords, [axis]: e.target.value })}
                  onBlur={commitCoords}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
              </label>
            ))}
          </div>
          <p className={styles.muted}>Перетягніть маяк на плані інструментом «Вибір / переміщення».</p>
        </>
      ) : (
        <>
          <label className={styles.field}>
            Місце зберігання (TARGET)
            <select value={current ?? ""} onChange={(e) => assignPlace(e.target.value)}>
              <option value="">— не привʼязано —</option>
              {current && !api.slots.has(current) && (
                <option value={current}>{current} (не на стелажі)</option>
              )}
              {positioned.map((place) => {
                const ref = api.slots.get(place)!;
                const other = linkedBy.get(place);
                return (
                  <option key={place} value={place}>
                    {place} — {ref.shelf.code} ({ref.slot.x}, {ref.slot.y}) р.{ref.slot.level}
                    {other ? ` · зайнято ${other}` : ""}
                  </option>
                );
              })}
            </select>
          </label>
          {positioned.length === 0 && (
            <p className={styles.muted}>Спочатку розмістіть місця зберігання на стелажах.</p>
          )}
          <p className={styles.muted}>
            {position.derived
              ? `Розташування береться з комірки місця: (${position.x}, ${position.y}).`
              : "Поки місце не розміщене на стелажі, маяк не має розташування на плані."}
          </p>
        </>
      )}

      <div className={styles.actions}>
        {beacon.type === "TARGET" ? (
          <TextButton
            textValue="Перетворити на ROUTING"
            isSmall
            isSecondary
            onClick={() => patch({ type: "ROUTING", storagePlaceCode: null, x: position.x, y: position.y })}
          />
        ) : (
          <TextButton
            textValue="Перетворити на TARGET"
            isSmall
            isSecondary
            onClick={() => patch({ type: "TARGET", storagePlaceCode: null })}
          />
        )}
        <TextButton textValue="Видалити маяк" theme="red" isSmall onClick={() => api.removeBeacon(beacon.code)} />
      </div>
    </div>
  );
}

