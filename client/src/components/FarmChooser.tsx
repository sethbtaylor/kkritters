// At the Farm Fields gate on the world map: go to your own farm, or visit someone else's.
import { Link } from 'react-router';
import { useFarmList } from '../api/hooks.ts';
import { Loading } from './ui.tsx';

export function FarmChooser() {
  const farms = useFarmList();
  return (
    <div className="farm-chooser">
      <Link to="/farm" className="btn btn--sun btn--big farm-chooser__mine">
        Go to my farm
      </Link>
      <h3>Visit a farm</h3>
      {!farms.data ? (
        <Loading label="Looking over the fences..." />
      ) : farms.data.length === 0 ? (
        <p className="muted">Nobody else has a farm yet. You could be the first!</p>
      ) : (
        <ul className="farm-chooser__list">
          {farms.data.map((f) => (
            <li key={f.userId}>
              <Link to={`/farm/${f.userId}`} className="farm-chooser__farm">
                <b>{f.displayName}'s farm</b>
                {f.friend && <span className="farm-chooser__friend">Friend</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
