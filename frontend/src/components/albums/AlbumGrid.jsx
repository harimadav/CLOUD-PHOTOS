import { AlbumCard } from './AlbumCard';

export function AlbumGrid({ albums = [], onOpen }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
      {albums.map((album) => (
        <AlbumCard key={album.id} album={album} onOpen={onOpen} />
      ))}
    </div>
  );
}
