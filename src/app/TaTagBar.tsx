"use client";

export function TaTagBar({
  people,
  selectedId,
  onSelect,
  includeAll = false,
  allLabel = "All TAs",
}: {
  people: { id: string; name: string; active?: boolean }[];
  selectedId: string;
  onSelect: (id: string) => void;
  includeAll?: boolean;
  allLabel?: string;
}) {
  if (!people.length) return null;
  return (
    <div className="ta-tag-bar" role="group" aria-label="Select TA">
      {includeAll && (
        <button
          type="button"
          className="ta-tag"
          aria-pressed={selectedId === ""}
          onClick={() => onSelect("")}
        >
          {allLabel}
        </button>
      )}
      {people.map(p => (
        <button
          key={p.id}
          type="button"
          className="ta-tag"
          aria-pressed={selectedId === p.id}
          onClick={() => onSelect(p.id)}
        >
          {p.name}
        </button>
      ))}
    </div>
  );
}
