import type { ComponentType } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useFriends, useGifts, useLogout, useMail, useMe, useTrades } from '../api/hooks.ts';
import { BagIcon, DoorIcon, TownIcon } from './Icons.tsx';
import { Coins, Logo } from './ui.tsx';

interface NavItem {
  to: string;
  label: string;
  Icon: ComponentType<{ size?: number }>;
  /** Other pages that count as being here (places you reach from this one). */
  also?: string[];
  /** Show unread notes, wrapped gifts, trades waiting on you and friend requests on this button. */
  mailBadge?: boolean;
}

/** Your home, the post office, the arcade, the shops and the park are all places in Town. */
const ITEMS: NavItem[] = [
  { to: '/town', label: 'Town', Icon: TownIcon, also: ['/house', '/park', '/pets', '/adopt', '/games'], mailBadge: true },
  { to: '/inventory', label: 'Bag', Icon: BagIcon },
];

export function NavBar() {
  const { data: me } = useMe();
  const { data: mail } = useMail();
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: friends } = useFriends();
  const requests = friends?.incoming.length ?? 0;
  const gifts = useGifts().data?.unopened ?? 0;
  const trades = useTrades().data?.waitingOnYou ?? 0;
  const unread = (mail?.unread ?? 0) + requests + gifts + trades;

  return (
    <header className="navbar">
      <NavLink to="/town" className="navbar__brand" aria-label="Town">
        <Logo />
      </NavLink>
      <nav className="navbar__links">
        {ITEMS.map(({ to, label, Icon, also, mailBadge }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `nav-pill ${isActive || also?.some((p) => location.pathname.startsWith(p)) ? 'active' : ''}`
            }
          >
            <span className="nav-pill__icon">
              <Icon size={22} />
              {mailBadge && unread > 0 && (
                <span className="nav-badge" aria-label={`${unread} new: notes, gifts, trades and friend requests`}>
                  {unread > 9 ? '9+' : unread}
                </span>
              )}
            </span>
            <span className="nav-pill__label">{label}</span>
          </NavLink>
        ))}
      </nav>
      {me && (
        <div className="navbar__me">
          <Coins amount={me.coins} className="coins--badge" />
          <span className="navbar__name">{me.displayName}</span>
          <button
            className="btn btn--small btn--plain navbar__logout"
            onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login') })}
            aria-label="Log out"
          >
            <DoorIcon size={18} />
            <span className="navbar__logout-label">Log out</span>
          </button>
        </div>
      )}
    </header>
  );
}
