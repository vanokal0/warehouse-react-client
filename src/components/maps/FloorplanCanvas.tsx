import { memo, MouseEvent, Ref, useMemo, useRef } from "react";
import { GridCellData, NavNodeData } from "../../typing";
import {
  beaconPosition,
  cellKey,
  FloorplanDraft,
  NO_ROOM,
  Rect,
  SlotRef,
} from "../../utils/floorplanDraft";
import { FloorplanSelection, ROOM_COLORS } from "./floorplanEditorTypes";
import styles from "./FloorplanCanvas.module.css";

export type CanvasPoint = { x: number; y: number };
export type PointerPhase = "down" | "move" | "up" | "leave";

export type CanvasPreview =
  | { kind: "cells"; cells: GridCellData[]; valid: boolean }
  | { kind: "rect"; rect: Rect; valid: boolean }
  | { kind: "beacon"; x: number; y: number; valid: boolean }
  | null;

type Props = {
  draft: FloorplanDraft;
  beacons: NavNodeData[];
  slots: Map<string, SlotRef>;
  problemBeacons: Set<string>;
  issueCells: GridCellData[];
  selection: FloorplanSelection;
  preview: CanvasPreview;
  activeRoomKey: string | null;
  cellSize: number;
  showGrid: boolean;
  cursor: string;
  scrollRef?: Ref<HTMLDivElement>;
  onPointer: (phase: PointerPhase, point: CanvasPoint, event: MouseEvent<SVGSVGElement>) => void;
};

const TILE_FILL: Record<string, string> = {
  F: "#fbf8f2",
  C: "#e2e8f1",
  W: "#343c6a",
  I: "#7d879c",
  D: "#e9c27d",
};

type Run = { ch: string; x: number; y: number; len: number };

/** Merges horizontal runs of equal symbols so large grids stay light to render. */
function rowRuns(rows: string[], skip: string): Run[] {
  const runs: Run[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      let len = 1;
      while (x + len < row.length && row[x + len] === ch) len++;
      if (ch !== skip) runs.push({ ch, x, y, len });
      x += len;
    }
  });
  return runs;
}

const TileLayer = memo(function TileLayer({ tiles }: { tiles: string[] }) {
  return (
    <g>
      {rowRuns(tiles, ".").map((r) => (
        <rect
          key={`${r.x}:${r.y}`}
          x={r.x}
          y={r.y}
          width={r.len}
          height={1}
          fill={TILE_FILL[r.ch] ?? "#f00"}
          shapeRendering="crispEdges"
        />
      ))}
    </g>
  );
});

const RoomLayer = memo(function RoomLayer({
  roomCells,
  colorOf,
}: {
  roomCells: string[];
  colorOf: (key: string) => string;
}) {
  return (
    <g opacity={0.22}>
      {rowRuns(roomCells, NO_ROOM).map((r) => (
        <rect
          key={`${r.x}:${r.y}`}
          x={r.x}
          y={r.y}
          width={r.len}
          height={1}
          fill={colorOf(r.ch)}
          shapeRendering="crispEdges"
        />
      ))}
    </g>
  );
});

function roomLabels(draft: FloorplanDraft) {
  const sums = new Map<string, { x: number; y: number; n: number }>();
  draft.roomCells.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const key = row[x];
      if (key === NO_ROOM) continue;
      const s = sums.get(key) ?? { x: 0, y: 0, n: 0 };
      s.x += x + 0.5;
      s.y += y + 0.5;
      s.n++;
      sums.set(key, s);
    }
  });
  return draft.rooms
    .filter((room) => sums.has(room.key))
    .map((room) => {
      const s = sums.get(room.key)!;
      return { key: room.key, roomNumber: room.roomNumber, x: s.x / s.n, y: s.y / s.n };
    });
}

export default function FloorplanCanvas({
  draft,
  beacons,
  slots,
  problemBeacons,
  issueCells,
  selection,
  preview,
  activeRoomKey,
  cellSize,
  showGrid,
  cursor,
  scrollRef,
  onPointer,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const { width, height } = draft;
  const px = 1 / cellSize; // one screen pixel in grid units

  const colorOf = useMemo(() => {
    const index = new Map(draft.rooms.map((r, i) => [r.key, ROOM_COLORS[i % ROOM_COLORS.length]]));
    return (key: string) => index.get(key) ?? "#999";
  }, [draft.rooms]);

  const labels = useMemo(() => roomLabels(draft), [draft]);

  const toPoint = (e: MouseEvent<SVGSVGElement>): CanvasPoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * width,
      y: ((e.clientY - rect.top) / rect.height) * height,
    };
  };

  const handle = (phase: PointerPhase) => (e: MouseEvent<SVGSVGElement>) => onPointer(phase, toPoint(e), e);

  const selectedShelf = selection?.kind === "shelf" ? selection.code : null;
  const selectedBeacon = selection?.kind === "beacon" ? selection.code : null;

  // Several TARGETs on one cell (different levels) are fanned out slightly.
  const beaconMarks = useMemo(() => {
    const perCell = new Map<string, number>();
    return beacons.map((b) => {
      const pos = beaconPosition(b, slots);
      const key = cellKey(Math.floor(pos.x), Math.floor(pos.y));
      const i = perCell.get(key) ?? 0;
      perCell.set(key, i + 1);
      const offset = b.type === "TARGET" ? i * 0.22 : 0;
      return { beacon: b, x: pos.x + offset, y: pos.y - offset };
    });
  }, [beacons, slots]);

  return (
    <div className={styles.scroll} ref={scrollRef}>
      <svg
        ref={svgRef}
        className={styles.svg}
        role="img"
        aria-label="План складу"
        width={width * cellSize}
        height={height * cellSize}
        viewBox={`0 0 ${width} ${height}`}
        style={{ cursor }}
        onMouseDown={handle("down")}
        onMouseMove={handle("move")}
        onMouseUp={handle("up")}
        onMouseLeave={handle("leave")}
        onContextMenu={(e) => e.preventDefault()}
      >
        <defs>
          <pattern id="fp-void" width={0.5} height={0.5} patternUnits="userSpaceOnUse">
            <rect width={0.5} height={0.5} fill="#eef2f7" />
            <path d="M0,0.5 L0.5,0" stroke="#dbe2ec" strokeWidth={px} />
          </pattern>
          <pattern id="fp-grid" width={1} height={1} patternUnits="userSpaceOnUse">
            <path d="M1,0 L0,0 L0,1" fill="none" stroke="rgba(52,60,106,0.12)" strokeWidth={px} />
          </pattern>
        </defs>

        <rect width={width} height={height} fill="url(#fp-void)" />
        <TileLayer tiles={draft.tiles} />
        <RoomLayer roomCells={draft.roomCells} colorOf={colorOf} />
        {showGrid && cellSize >= 8 && <rect width={width} height={height} fill="url(#fp-grid)" pointerEvents="none" />}

        {labels.map((l) => (
          <text
            key={l.key}
            x={l.x}
            y={l.y}
            className={styles["room-label"]}
            fontSize={Math.max(0.55, 12 * px)}
            fill={colorOf(l.key)}
            fontWeight={l.key === activeRoomKey ? 800 : 600}
          >
            {l.roomNumber}
          </text>
        ))}

        {draft.shelves.map((s) => {
          const selected = s.code === selectedShelf;
          const counts = new Map<string, number>();
          s.storagePlaces.forEach((p) => counts.set(cellKey(p.x, p.y), (counts.get(cellKey(p.x, p.y)) ?? 0) + 1));
          return (
            <g key={s.code}>
              <rect
                x={s.x + 0.08}
                y={s.y + 0.08}
                width={s.width - 0.16}
                height={s.height - 0.16}
                rx={0.12}
                fill={selected ? "#b8c9e6" : "#c9d3e3"}
                stroke={selected ? "#1f3f7a" : "#5276ad"}
                strokeWidth={(selected ? 3 : 1.5) * px}
              />
              {Array.from({ length: s.width - 1 }, (_, i) => (
                <line key={`v${i}`} x1={s.x + i + 1} x2={s.x + i + 1} y1={s.y + 0.15} y2={s.y + s.height - 0.15} stroke="#8fa3c4" strokeWidth={px} />
              ))}
              {Array.from({ length: s.height - 1 }, (_, i) => (
                <line key={`h${i}`} y1={s.y + i + 1} y2={s.y + i + 1} x1={s.x + 0.15} x2={s.x + s.width - 0.15} stroke="#8fa3c4" strokeWidth={px} />
              ))}
              {[...counts].map(([key, n]) => {
                const [x, y] = key.split(",").map(Number);
                return (
                  <g key={key}>
                    <rect x={x + 0.2} y={y + 0.2} width={0.6} height={0.6} rx={0.1} fill="#5276ad" />
                    <text x={x + 0.5} y={y + 0.5} className={styles["slot-label"]} fontSize={0.42}>
                      {n}
                    </text>
                  </g>
                );
              })}
              <text x={s.x + 0.15} y={s.y - 0.12} className={styles["shelf-label"]} fontSize={Math.max(0.45, 10 * px)}>
                {s.code}
              </text>
            </g>
          );
        })}

        {selection?.kind === "shelf" && selection.cell && (
          <rect
            x={selection.cell.x}
            y={selection.cell.y}
            width={1}
            height={1}
            fill="rgba(245,180,0,0.25)"
            stroke="#f5b400"
            strokeWidth={2.5 * px}
          />
        )}

        {selection?.kind === "cell" && (
          <rect x={selection.x} y={selection.y} width={1} height={1} fill="none" stroke="#f5b400" strokeWidth={2.5 * px} />
        )}

        {issueCells.map((c) => (
          <rect
            key={cellKey(c.x, c.y)}
            x={c.x + 0.05}
            y={c.y + 0.05}
            width={0.9}
            height={0.9}
            fill="rgba(209,67,91,0.18)"
            stroke="#d1435b"
            strokeWidth={1.5 * px}
            pointerEvents="none"
          />
        ))}

        {draft.entrance && (
          <g pointerEvents="none">
            <rect
              x={draft.entrance.x + 0.06}
              y={draft.entrance.y + 0.06}
              width={0.88}
              height={0.88}
              rx={0.2}
              fill="#2e9e6b"
              stroke={selection?.kind === "entrance" ? "#f5b400" : "white"}
              strokeWidth={(selection?.kind === "entrance" ? 3 : 1.5) * px}
            />
            <text x={draft.entrance.x + 0.5} y={draft.entrance.y + 0.5} className={styles["entrance-label"]} fontSize={0.34}>
              ВХІД
            </text>
          </g>
        )}

        {beaconMarks.map(({ beacon, x, y }) => {
          if (!(x >= 0 && y >= 0 && x <= width && y <= height)) return null;
          const problem = problemBeacons.has(beacon.code);
          const selected = beacon.code === selectedBeacon;
          const fill = beacon.type === "TARGET" ? "#e07b39" : "#3f6fb5";
          return (
            <g key={beacon.code} pointerEvents="none">
              {(problem || selected) && (
                <circle
                  cx={x}
                  cy={y}
                  r={0.5}
                  fill={problem ? "rgba(209,67,91,0.15)" : "none"}
                  stroke={selected ? "#f5b400" : "#d1435b"}
                  strokeWidth={2.5 * px}
                  strokeDasharray={problem && !selected ? `${4 * px} ${3 * px}` : undefined}
                />
              )}
              {beacon.type === "TARGET" ? (
                <rect
                  x={x - 0.22}
                  y={y - 0.22}
                  width={0.44}
                  height={0.44}
                  transform={`rotate(45 ${x} ${y})`}
                  fill={fill}
                  stroke="white"
                  strokeWidth={1.5 * px}
                />
              ) : (
                <circle cx={x} cy={y} r={0.26} fill={fill} stroke="white" strokeWidth={1.5 * px} />
              )}
              <text x={x} y={y - 0.42} className={styles["beacon-label"]} fontSize={Math.max(0.4, 10 * px)}>
                {beacon.code}
              </text>
            </g>
          );
        })}

        {preview?.kind === "cells" &&
          preview.cells.map((c) => (
            <rect
              key={cellKey(c.x, c.y)}
              x={c.x}
              y={c.y}
              width={1}
              height={1}
              fill={preview.valid ? "rgba(82,118,173,0.35)" : "rgba(209,67,91,0.3)"}
              pointerEvents="none"
            />
          ))}
        {preview?.kind === "rect" && (
          <rect
            x={preview.rect.x}
            y={preview.rect.y}
            width={preview.rect.width}
            height={preview.rect.height}
            fill={preview.valid ? "rgba(63,174,140,0.25)" : "rgba(209,67,91,0.22)"}
            stroke={preview.valid ? "#2e9e6b" : "#d1435b"}
            strokeWidth={2 * px}
            strokeDasharray={`${5 * px} ${3 * px}`}
            pointerEvents="none"
          />
        )}
        {preview?.kind === "beacon" && (
          <circle
            cx={preview.x}
            cy={preview.y}
            r={0.3}
            fill={preview.valid ? "rgba(63,111,181,0.5)" : "rgba(209,67,91,0.5)"}
            pointerEvents="none"
          />
        )}
      </svg>
    </div>
  );
}

