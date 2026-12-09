export function MediaInformationPanel({ item }) {
  return (
    <aside className="w-full md:w-80 max-h-[40vh] md:max-h-none border-t md:border-t-0 md:border-l border-[#2F313A] bg-[#1A1B21] text-[#E2E2EA] p-5 space-y-4 overflow-y-auto shrink-0">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-[#9AA0A6]">Details</h2>

      <dl className="space-y-3 text-sm">
        <div>
          <dt className="text-xs text-[#9AA0A6]">Filename</dt>
          <dd className="font-mono text-xs mt-0.5 break-all">{item?.file_name || 'Unavailable'}</dd>
        </div>
        <div>
          <dt className="text-xs text-[#9AA0A6]">MIME Type</dt>
          <dd className="font-mono text-xs mt-0.5">{item?.mime_type || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-[#9AA0A6]">File Size</dt>
          <dd className="font-mono text-xs mt-0.5 cp-tabular">
            {item?.file_size ? `${item.file_size} bytes` : '—'}
          </dd>
        </div>
      </dl>
    </aside>
  );
}
