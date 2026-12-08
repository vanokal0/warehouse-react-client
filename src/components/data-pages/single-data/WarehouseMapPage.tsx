import { useEffect, useState } from "react";
import { useBlocker, useLoaderData } from "react-router";
import { WarehouseData } from "../../../typing";
import FloorplanEditor from "../../maps/FloorplanEditor";

export default function WarehouseMapPage() {
  const warehouse: WarehouseData = useLoaderData();
  const [dirty, setDirty] = useState(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname
  );

  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("План складу має незбережені зміни. Залишити сторінку без збереження?")) {
      blocker.proceed();
    } else {
      blocker.reset();
    }
  }, [blocker]);

  return (
    <div style={{ padding: "28px 32px 36px", minWidth: 0 }}>
      <FloorplanEditor
        key={warehouse.number}
        warehouseNumber={warehouse.number}
        rooms={warehouse.rooms}
        onDirtyChange={setDirty}
      />
    </div>
  );
}
