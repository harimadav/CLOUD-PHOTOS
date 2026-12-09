import { EmptyState } from '../EmptyState';

export function SearchEmptyState({ query }) {
  return (
    <EmptyState
      title={query ? `No results for "${query}"` : 'Search your library'}
      description="Search by filename, month, or year. Backend search will be enabled in Phase 12."
    />
  );
}
