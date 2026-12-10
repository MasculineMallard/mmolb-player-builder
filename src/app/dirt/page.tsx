import type { Metadata } from "next";
import { Suspense } from "react";
import { DirtDiaryView } from "@/components/dirt/DirtDiaryView";

export const metadata: Metadata = {
  title: "Debonair DIRT Diary · POP",
  description: "Dimensions, Illumination, Relics & Terrain for every MMOLB ballpark.",
};

export default function DirtDiaryPage() {
  return (
    <Suspense>
      <DirtDiaryView />
    </Suspense>
  );
}
