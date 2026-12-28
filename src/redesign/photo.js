import cleaner from "../assets/machines/paddy-cleaner.webp";
import sheller from "../assets/machines/sheller.webp";
import separator from "../assets/machines/paddy-separator.webp";
import whitener from "../assets/machines/whitener.webp";
import sortex from "../assets/machines/color-sortex.webp";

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

export const hpText = (v) => `${Number(v.toFixed(1))} HP`;
