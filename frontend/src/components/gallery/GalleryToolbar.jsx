import { TimelineSelector } from './TimelineSelector';
import { MaterialSymbolsIcon } from '../MaterialSymbolsIcon';

export function GalleryToolbar({ timeline, onTimelineChange, onUploadClick }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#202124] dark:text-[#E2E2EA]">
          Photos
        </h1>
        <p className="text-sm text-[#5F6368] dark:text-[#9AA0A6] mt-0.5">
          Your private date-grouped photo and video library.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <TimelineSelector value={timeline} onChange={onTimelineChange} />
        <button
          type="button"
          onClick={onUploadClick}
          className="inline-flex items-center gap-2 rounded-xl bg-[#4268C5] hover:bg-[#3557AB] dark:bg-[#5277D8] text-white text-sm font-semibold px-4 py-2.5 cursor-pointer whitespace-nowrap transition duration-120"
        >
          <MaterialSymbolsIcon name="cloud_upload" size={18} />
          <span>Upload Photos &amp; Videos</span>
        </button>
      </div>
    </div>
  );
}
