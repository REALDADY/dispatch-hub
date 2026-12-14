import { ApiError } from '../api/client';

export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : 'Something went wrong';
  const details = error instanceof ApiError ? error.details : undefined;
  return (
    <div className="alert" role="alert">
      <p>{message}</p>
      {details?.length ? (
        <ul>
          {details.map((d) => (
            <li key={`${d.path}-${d.message}`}>
              <code>{d.path.replace(/^body\//, '')}</code>: {d.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
