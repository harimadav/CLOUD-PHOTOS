import { MediaGrid } from '../gallery/MediaGrid';

export function FavoritesGrid({ items = [], onSelect, onOpen }) {
  return <MediaGrid items={items} timeline="Day" onSelect={onSelect} onOpen={onOpen} />;
}
