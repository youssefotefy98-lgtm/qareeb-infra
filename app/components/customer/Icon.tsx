/** Line icons for the public pages (24px grid, drawn with the text colour) */
const PATHS = {
  syringe: "m18 2 4 4M17 7l3-3M19 9 8.7 19.3a2.4 2.4 0 0 1-3.4 0l-.6-.6a2.4 2.4 0 0 1 0-3.4L15 5M9 11l4 4M5 19l-3 3M14 4l6 6",
  drop: "M12 3s6.5 6.6 6.5 11a6.5 6.5 0 0 1-13 0C5.5 9.6 12 3 12 3ZM9 14.5a3 3 0 0 0 3 3",
  bandage: "M10 10h.01M14 10h.01M10 14h.01M14 14h.01M8.2 3.8 20.2 15.8a3.1 3.1 0 0 1-4.4 4.4L3.8 8.2a3.1 3.1 0 0 1 4.4-4.4Z",
  tube: "M7 3v9a5 5 0 0 0 10 0V8M14 8h6M4 3h6M12 17v4M9 21h6",
  hands: "M12 9.5C10 7 6.5 8.2 6.5 11c0 2.6 3 4.6 5.5 6.5 2.5-1.9 5.5-3.9 5.5-6.5 0-2.8-3.5-4-5.5-1.5ZM3 6a11 11 0 0 1 18 0M3 18a11 11 0 0 0 18 0",
  elder: "M10 7a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 22l1-6-2.5-2.500L9 9h2.500l2 3.500H16M13 22l-1.500-5M18 12.500V22",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.500 2",
  monitor: "M3 4h18v12H3ZM8 20h8M12 16v4M6 10h3l1.500-3 3 6 1.500-3h3",
  vial: "M9 3h6M10 3v14.500a2 2 0 0 0 4 0V3M10 11h4",
  lungs: "M12 3v9M12 9c-1 2-3 2-3 4M12 9c1 2 3 2 3 4M8 7c-3 2-5 6-5 11 0 3 5 2.500 6 0V9.500C9 8 8.700 7 8 7ZM16 7c3 2 5 6 5 11 0 3-5 2.500-6 0V9.500C15 8 15.300 7 16 7Z",
  pulse: "M3 12h4l2.500-7 5 14 2.500-7h4",
  baby: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM9 11h.01M15 11h.01M9.500 15c1.500 1.300 3.500 1.300 5 0M12 4c0 2 2 2 2 .5",
  home: "M3 11 12 3l9 8M5.500 9.500V21h13V9.500M12 17v-5M9.500 14.500h5",
  pin: "M12 21s-7-6.300-7-11.500a7 7 0 0 1 14 0C19 14.700 12 21 12 21ZM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z",
  report: "M6 3h9l4 4v14H6ZM14 3v5h5M9 12h7M9 16h5",
  tag: "M3 12V4h8l10 10-7.500 7.500ZM7.500 8.500h.01",
  swap: "M4 8h14l-3.500-3.500M20 16H6l3.500 3.500",
  shield: "M12 3 4.500 6v5.500c0 4.500 3 8 7.500 9.500 4.500-1.500 7.500-5 7.500-9.500V6ZM8.500 12l2.500 2.500 4.500-5",
  chat: "M4 5h16v11H10l-5 4v-4H4ZM8 9.500h8M8 12.500h5",
  check: "m5 12.500 4.500 4.500L19 7.500",
  box: "M4 8 12 3.500 20 8v8.500L12 21l-8-4.500ZM4 8l8 4.500L20 8M12 12.500V21",
  star: "m12 3.500 2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.8Z",
  menu: "M4 7h16M4 12h16M4 17h16",
} as const;
export type IconName = keyof typeof PATHS;

export default function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

export const SERVICE_ICON: Record<string, IconName> = {
  "injections-iv": "syringe", cannula: "drop", "wound-care": "bandage", "urinary-catheter": "tube", "patient-care-aide": "hands",
  "elderly-care": "elder", "nursing-shifts": "clock", "icu-at-home": "monitor", "blood-test-at-home": "vial", "ryle-tube": "tube",
  nebulizer: "lungs", "vital-signs": "pulse", "mother-newborn": "baby",
};
