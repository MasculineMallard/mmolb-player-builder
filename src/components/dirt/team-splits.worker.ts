import { testSplits, type TeamSample } from "@/lib/team-splits";

self.onmessage = ({ data }: MessageEvent<{ team: TeamSample; years: number[]; expanded: boolean }>) => {
  self.postMessage(testSplits(data.team, data.years, data.expanded));
};
