import cleaner from "../assets/machines/paddy-cleaner.webp";
import sheller from "../assets/machines/sheller.webp";
import separator from "../assets/machines/paddy-separator.webp";
import whitener from "../assets/machines/whitener.webp";
import sortex from "../assets/machines/color-sortex.webp";

// The redesign shows a photo per machine. The name decides first (a "Paddy Cleaner" is a
// sheller-type machine in the data), then the machine type.
export function machinePhoto(m) {
  const n = (m.name || "").toLowerCase();
  if (/clean/.test(n)) return cleaner;
  if (/separ|seper/.test(n)) return separator;
  if (/whit|whitn/.test(n)) return whitener;
  if (/sortex|sorter|colou?r/.test(n)) return sortex;
  if (/shell/.test(n)) return sheller;
  if (m.type === "whitener") return whitener;
  if (m.type === "sortex") return sortex;
  return sheller;
}

// "3 HP", "0.6 HP": no trailing .0
export const hpText = (v) => `${Number(v.toFixed(1))} HP`;
