// Park diagram gallery: renders ParkDiagram for a matrix of park settings so every line
// can be checked at each extreme without a dev server. Built and shot by scripts/park-gallery.mjs.
import { createRoot } from "react-dom/client";
import { PROBABLE_DEFAULT, type ParkConfig } from "@/lib/ballpark";
import { ParkDiagram } from "@/components/dirt/ParkDiagram";

const PUEBLO: ParkConfig = {
  surface: "Mud",
  leftField: 340,
  centerField: 400,
  rightField: 200,
  wallHeight: 10,
  basepathLength: 100,
  foulTerritoryLine: 60,
  lighting: 50000,
};
const D = PROBABLE_DEFAULT;

export const CASES: Array<{ id: string; label: string; config: ParkConfig; isDefault?: boolean }> = [
  { id: "pueblo", label: "Pueblo 340/400/200, wall 10, bases 100, foul 60", config: PUEBLO },
  { id: "default", label: "Probable default (isDefault)", config: D, isDefault: true },
  { id: "rollersville", label: "Rollersville 402/523/331", config: { ...D, leftField: 402, centerField: 523, rightField: 331 } },
  { id: "arlington", label: "Arlington 270/330/300", config: { ...D, leftField: 270, centerField: 330, rightField: 300 } },
  { id: "short-cf", label: "CF shorter than lines 300/250/300", config: { ...D, leftField: 300, centerField: 250, rightField: 300 } },
  { id: "bases-60", label: "Basepaths 60", config: { ...D, basepathLength: 60 } },
  { id: "bases-90", label: "Basepaths 90", config: { ...D, basepathLength: 90 } },
  { id: "bases-120", label: "Basepaths 120", config: { ...D, basepathLength: 120 } },
  { id: "foul-20", label: "Foul territory 20", config: { ...D, foulTerritoryLine: 20 } },
  { id: "foul-60", label: "Foul territory 60", config: { ...D, foulTerritoryLine: 60 } },
  { id: "foul-120", label: "Foul territory 120", config: { ...D, foulTerritoryLine: 120 } },
  { id: "wall-1", label: "Wall 1", config: { ...D, wallHeight: 1 } },
  { id: "wall-25", label: "Wall 25", config: { ...D, wallHeight: 25 } },
  { id: "wall-50", label: "Wall 50", config: { ...D, wallHeight: 50 } },
  { id: "lux-500", label: "Lighting 500", config: { ...D, lighting: 500 } },
  { id: "lux-100k", label: "Lighting 100K", config: { ...D, lighting: 100000 } },
  {
    id: "all-max",
    label: "All max: 402/523/410, wall 50, bases 120, foul 120",
    config: { ...D, leftField: 402, centerField: 523, rightField: 410, wallHeight: 50, basepathLength: 120, foulTerritoryLine: 120 },
  },
  {
    id: "cramped",
    label: "Cramped: 270/250/270, bases 120, foul 120",
    config: { ...D, leftField: 270, centerField: 250, rightField: 270, basepathLength: 120, foulTerritoryLine: 120 },
  },
  {
    id: "all-min",
    label: "All min: 270/250/200, wall 1, bases 60, foul 20",
    config: { ...D, leftField: 270, centerField: 250, rightField: 200, wallHeight: 1, basepathLength: 60, foulTerritoryLine: 20 },
  },
];

function Gallery() {
  const params = new URLSearchParams(window.location.search);
  const only = params.get("case");
  const fenceStyle = params.get("wall") === "straight" ? "straight" : "curved";
  return (
    <main style={{ display: "flex", flexDirection: "column", gap: 24, padding: 16 }}>
      {CASES.filter((c) => !only || c.id === only).map((c) => (
        <section key={c.id} data-case={c.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 style={{ margin: 0, font: "600 14px system-ui", color: "#e6edf3" }}>{c.label}</h2>
          <ParkDiagram config={c.config} isDefault={Boolean(c.isDefault)} fenceStyle={fenceStyle} />
        </section>
      ))}
    </main>
  );
}

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("park-gallery: #root element missing");
createRoot(rootEl).render(<Gallery />);
