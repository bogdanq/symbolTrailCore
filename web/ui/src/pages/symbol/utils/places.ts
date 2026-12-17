import {
  SYMBOL_PLACE_ROLES,
  type SymbolPlace,
  type SymbolPlacesPage,
} from "@/api/symbols/types";

const PLACE_ROLE_LABELS = {
  decl: { name: "объявление", count: "объявлений" },
  type: { name: "ссылка на тип", count: "ссылок на тип" },
  ref: { name: "ссылка на значение", count: "ссылок на значение" },
  call: { name: "вызов", count: "вызовов" },
} satisfies Record<SymbolPlace["role"], { name: string; count: string }>;

type PlaceGroup = {
  key: string;
  resultUsage: boolean;
  role: SymbolPlace["role"];
  form: string;
  places: SymbolPlace[];
};

type PlaceCount = {
  key: SymbolPlace["role"] | "result";
  label: string;
  count: number;
};

export function placeCounts({
  roleCounts,
  resultCounts,
}: SymbolPlacesPage): PlaceCount[] {
  const counts: PlaceCount[] = [];
  let results = 0;

  for (const role of SYMBOL_PLACE_ROLES) {
    const indirect = resultCounts?.[role] ?? 0;
    const count = roleCounts[role] - indirect;
    results += indirect;

    if (count > 0)
      counts.push({ key: role, label: PLACE_ROLE_LABELS[role].count, count });
  }

  if (results > 0)
    counts.push({
      key: "result",
      label: "использований результата",
      count: results,
    });

  return counts;
}

export function placeGroupLabel({ role, resultUsage }: PlaceGroup): string {
  if (!resultUsage) return PLACE_ROLE_LABELS[role].name;

  return role === "call" ? "вызов результата" : "чтение результата";
}

export function placeDetails({ via, jsxAttr }: SymbolPlace): string {
  return [via && `via ${via}`, jsxAttr && `JSX ${jsxAttr}`]
    .filter(Boolean)
    .join(" · ");
}

export function groupPlaces(places: readonly SymbolPlace[]): PlaceGroup[] {
  const grouped = new Map<string, PlaceGroup>();

  for (const place of places) {
    const form =
      place.role === "call"
        ? `${place.name}(${place.args.join(", ")})`
        : place.name;

    const resultUsage = place.resultUsage === true;
    const key = `${resultUsage}:${place.role}:${form}`;
    const group = grouped.get(key);

    if (group) {
      group.places.push(place);
    }

    else {
      grouped.set(key, {
        key,
        resultUsage,
        role: place.role,
        form,
        places: [place],
      });
    }
  }

  return [...grouped.values()];
}
