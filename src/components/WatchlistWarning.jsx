export default function WatchlistWarning({ error, onReset }) {
  if (!error) return null;
  return (
    <div role="status" className="mx-3 my-2 text-sm">
      {error === 'invalid'
        ? 'Your saved watchlist could not be read. Changes are temporary until you replace the damaged list.'
        : 'Your watchlist is only available in this tab. Browser storage is unavailable.'}{' '}
      <button type="button" className="underline" onClick={onReset}>
        {error === 'invalid' ? 'Replace saved list' : 'Try saving again'}
      </button>
    </div>
  );
}
