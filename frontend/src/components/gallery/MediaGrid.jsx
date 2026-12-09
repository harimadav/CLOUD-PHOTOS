import { MediaThumbnail } from './MediaThumbnail';

const GRID_CLASSES = {
  Day: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2',
  Week: 'grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-1.5',
  Month: 'grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7 gap-1',
  Year: 'grid-cols-3 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 gap-1',
};

export function MediaGrid({ items = [], timeline = 'Day', selectedSet, onSelect, onOpen }) {
  const gridClass = GRID_CLASSES[timeline] || GRID_CLASSES.Day;

  return (
    <div className={`grid ${gridClass}`}>
      {items.map((item) => (
        <MediaThumbnail
          key={item.id}
          item={item}
          selected={Boolean(selectedSet?.has(item.id))}
          onSelect={onSelect}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}
