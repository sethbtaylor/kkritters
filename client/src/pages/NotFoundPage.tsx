import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="card empty empty--big">
      <div className="empty__egg" aria-hidden>?</div>
      <h2>Nothing lives here!</h2>
      <p>This page wandered off.</p>
      <Link to="/" className="btn btn--sun">
        Go home
      </Link>
    </div>
  );
}
