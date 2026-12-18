// PaperPhodo posting queue: one entry per day, posted at 7:30 PM IST.
// date = IST calendar date (YYYY-MM-DD). videoUrl = public direct-download MP4 (9:16).
export type QueueItem = {
  date: string;
  videoUrl: string;
  ytTitle: string;
  caption: string;
  tags: string[];
};

export const QUEUE: QueueItem[] = [
  // { date: "2026-12-19", videoUrl: "https://raw.githubusercontent.com/Creativedev009/paperphodo-videos/main/shorts/xxx.mp4",
  //   ytTitle: "...", caption: "...", tags: ["PSEB", "Class 10"] },
];
