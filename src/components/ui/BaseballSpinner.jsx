import { resolveAssetUrl } from "../../utils/baseUrl";

const SIZE_CLASS = {
  xs: 'w-4 h-4',
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
  lg: 'w-8 h-8',
  xl: 'w-10 h-10',
};

/** Spinning baseball loading indicator. */
export function BaseballSpinner({
  size = 'lg',
  className = '',
  label,
  inline = false,
}) {
  const sizeClass = SIZE_CLASS[size] ?? SIZE_CLASS.lg;
  const ball = (
    // use favico.ico instead
    <img src={resolveAssetUrl('favicon.ico')} alt="Loading" className={`${sizeClass} shrink-0 animate-spin ${className}`} />
  );

  if (label) {
    return (
      <div className="flex flex-col items-center gap-3 text-slate-400" role="status" aria-live="polite">
        {ball}
        <span>{label}</span>
      </div>
    );
  }

  if (inline) {
    return (
      <span role="status" aria-label="Loading" className="inline-flex">
        {ball}
      </span>
    );
  }

  return (
    <div role="status" aria-label="Loading" className="inline-flex">
      {ball}
    </div>
  );
}

/** Centered page/section loading state with spinning baseball. */
export function LoadingSpinner({
  size = 'lg',
  className = '',
  py = 'py-16',
  label,
}) {
  return (
    <div className={`flex justify-center items-center ${py} ${className}`}>
      {label ? (
        <BaseballSpinner size={size} label={label} />
      ) : (
        <BaseballSpinner size={size} />
      )}
    </div>
  );
}