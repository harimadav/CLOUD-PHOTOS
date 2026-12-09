import { MaterialSymbolsIcon } from './MaterialSymbolsIcon';

export function BrandLogo({ size = 'md' }) {
  const boxSize = size === 'lg' ? 'h-9 w-9' : 'h-7 w-7';
  const iconSize = size === 'lg' ? 22 : 18;
  const textSize = size === 'lg' ? 'text-xl' : 'text-lg';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div
        className={`${boxSize} rounded-xl bg-[#5277D8] text-white flex items-center justify-center shadow-sm`}
        aria-hidden="true"
      >
        <MaterialSymbolsIcon name="cloud" filled size={iconSize} />
      </div>
      <span className={`${textSize} font-bold tracking-tight text-[#202124] dark:text-[#E2E2EA]`}>
        CLOUD PHOTOS
      </span>
    </div>
  );
}
