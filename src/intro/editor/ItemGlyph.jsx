import React from "react";

export default function ItemGlyph({ id, imported }) {
  let drawing;
  if (imported) drawing = <><path d="m16 5 11 6v13l-11 7L5 24V11Z M5 11l11 7 11-7 M16 18v13" /></>;
  else if (id === "easel") drawing = <><path d="M9 30 13 7h7l5 23 M16 4v3 M17 23v7" /><rect x="7" y="10" width="20" height="14" rx="1" /><path d="M5 25h24" /></>;
  else if (id.startsWith("shelf")) drawing = <><path d="M7 30V5h21v25 M7 14h21 M7 23h21 M11 7v6 M15 7v6 M19 8l2 5 M11 17v5 M16 17v5 M22 17v5" /></>;
  else if (id.startsWith("plant")) drawing = <><path d="M12 23h13l-2 8h-9Z M18 23V10 M18 19C8 20 5 10 8 8c8 0 10 4 10 11Z M18 16c0-8 6-12 12-10 1 7-3 11-12 10Z" /></>;
  else if (id === "desk") drawing = <><path d="M5 13h25v5H5Z M8 18v13 M27 18v13 M19 18v9h8 M21 22h3" /></>;
  else if (id.includes("lamp") || id === "lantern" || id === "string-lights") drawing = <><path d="M12 6h10l5 12H7Z M17 18v11 M10 30h14 M12 21l-2 3 M22 21l2 3" /></>;
  else if (id === "witch") drawing = <><path d="m8 17 8-13 6 13 M5 18q12 5 24 0 M12 22q5 8 10 0 M12 27l-3 5h17l-4-5" /></>;
  else if (id === "dog") drawing = <><path d="m9 13-3-7 9 4 M23 13l5-7-1 13 M9 13q-5 13 9 15 13-1 9-15-9-6-18 0Z" /><path d="M13 18h1 M22 18h1 m-8 5 3 2 3-2" /></>;
  else if (id === "book") drawing = <><path d="M17 11Q10 6 4 9v20q8-3 13 1 5-4 13-1V9q-6-3-13 2v19 M7 14l6 1 M21 15l6-1" /></>;
  else if (id === "terrarium") drawing = <><rect x="4" y="8" width="28" height="22" rx="2" /><path d="M5 13q5-3 11 0t15 0 M8 29V18 M8 24l4-3 m5 0q4-5 8 0-4 5-8 0l-3 3v-6Z" /></>;
  else if (id.startsWith("frame")) drawing = <><rect x="7" y="5" width="22" height="27" rx="1" /><path d="M10 26l7-9 5 5 4-4 M11 29h14" /><circle cx="22" cy="12" r="2" /></>;
  else if (id === "curtains") drawing = <><path d="M4 6h28 M6 7v24q8-3 7-24 M30 7v24q-8-3-7-24 M8 9v16 M28 9v16" /></>;
  else if (id === "chest") drawing = <><rect x="5" y="12" width="27" height="18" rx="2" /><path d="M5 18h27 M16 16v5h5v-5 M9 12V8h19v4" /></>;
  else drawing = <><ellipse cx="18" cy="21" rx="14" ry="9" /><ellipse cx="18" cy="21" rx="10" ry="6" /></>;
  return <svg viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{drawing}</svg>;
}
