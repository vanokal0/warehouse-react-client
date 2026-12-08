import { useState } from "react";
import { FloorTile } from "../../typing";
import { MAX_GRID_DIMENSION, resizeDraft, TILE_LABELS } from "../../utils/floorplanDraft";
import TextButton from "../buttons/TextButton";
import { EditorApi, onDraft } from "./floorplanEditorTypes";
import styles from "./FloorplanEditor.module.css";

const LEGEND: { tile: FloorTile; color: string }[] = [
  { tile: "F", color: "#fbf8f2" },
  { tile: "C", color: "#e2e8f1" },
  { tile: "W", color: "#343c6a" },
  { tile: "I", color: "#7d879c" },
  { tile: "D", color: "#e9c27d" },
  { tile: ".", color: "#eef2f7" },
];

/** Grid size and tile legend ("Будівля" mode). Re-mount with a key when the grid size changes. */
export default function FloorplanStructurePanel({ api }: { api: EditorApi }) {
  const { draft } = api.snapshot;
  const [size, setSize] = useState({ width: String(draft.width), height: String(draft.height) });

  const apply = () => {
    const width = Number(size.width);
    const height = Number(size.height);
    const valid = (v: number) => Number.isInteger(v) && v >= 1 && v <= MAX_GRID_DIMENSION;
    if (!valid(width) || !valid(height)) {
      api.notify({ kind: "error", text: `Розмір плану: цілі числа від 1 до ${MAX_GRID_DIMENSION}.` });
      return;
    }
    if (
      (width < draft.width || height < draft.height) &&
      !window.confirm("Клітинки за новими межами плану буде видалено. Продовжити?")
    ) {
      return;
    }
    api.edit(onDraft((d) => resizeDraft(d, width, height)));
  };

  return (
    <section className={styles.card} aria-label="Будівля">
      <h3>Будівля</h3>
      <p className={styles.muted}>
        Малюйте план клітинками: зовнішні стіни мають межувати з простором поза будівлею, двері — стояти між
        стінами. Підлога кімнат потрібна для розмітки кімнат і стелажів.
      </p>
      <div className={styles.legend}>
        {LEGEND.map(({ tile, color }) => (
          <span key={tile}>
            <i className={styles.swatch} style={{ background: color }} />
            {TILE_LABELS[tile]}
          </span>
        ))}
        <span>
          <i className={styles.swatch} style={{ background: "#2e9e6b" }} />
          Вхід до складу
        </span>
      </div>
      <h4>Розмір сітки (клітинок)</h4>
      <div className={styles.row}>
        <label className={styles.field}>
          Ширина
          <input
            type="number"
            min={1}
            max={MAX_GRID_DIMENSION}
            value={size.width}
            onChange={(e) => setSize({ ...size, width: e.target.value })}
          />
        </label>
        <label className={styles.field}>
          Висота
          <input
            type="number"
            min={1}
            max={MAX_GRID_DIMENSION}
            value={size.height}
            onChange={(e) => setSize({ ...size, height: e.target.value })}
          />
        </label>
        <TextButton
          textValue="Змінити розмір"
          isSmall
          isSecondary
          disabled={size.width === String(draft.width) && size.height === String(draft.height)}
          onClick={apply}
        />
      </div>
    </section>
  );
}

