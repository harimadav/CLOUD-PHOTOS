import { MediaGrid } from './MediaGrid';

export function DateGroup({ label, items, timeline, selectedSet, onSelect, onOpen }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-[#202124] dark:text-[#E2E2EA] cp-tabular">
        {label}
      </h2>
      <MediaGrid
        items={items}
        timeline={timeline}
        selectedSet={selectedSet}
        onSelect={onSelect}
        onOpen={onOpen}
      />
    </section>
  );
}
