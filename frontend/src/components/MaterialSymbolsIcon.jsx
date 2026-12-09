export function MaterialSymbolsIcon({
  name,
  filled = false,
  size = 20,
  className = '',
  label,
}) {
  return (
    <span
      className={`material-symbols-outlined inline-flex items-center justify-center select-none leading-none ${className}`}
      style={{
        fontSize: `${size}px`,
        fontVariationSettings: `'FILL' ${filled ? 1 : 0}, 'wght' 400, 'GRAD' 0, 'opsz' 24`,
      }}
      aria-hidden={!label}
      aria-label={label}
    >
      {name}
    </span>
  );
}
