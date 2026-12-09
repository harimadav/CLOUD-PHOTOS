import { MediaGrid } from '../gallery/MediaGrid';

export function TrashedMediaGrid({ items = [], onSelect, onOpen }) {
  return <MediaGrid items={items} timeline="Day" onSelect={onSelect} onOpen={onOpen} />;
}
