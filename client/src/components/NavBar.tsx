import { NavLink, useNavigate } from "react-router";
import {
  useFriends,
  useGifts,
  useLogout,
  useMail,
  useMe,
  useTrades,
} from "../api/hooks.ts";
import { DoorIcon, GuideIcon } from "./Icons.tsx";
import { Coins, Logo } from "./ui.tsx";

export function NavBar({ onOpenGuide }: { onOpenGuide: () => void }) {
  const { data: me } = useMe();
  const { data: mail } = useMail();
  const logout = useLogout();
  const navigate = useNavigate();
  const { data: friends } = useFriends();
  const requests = friends?.incoming.length ?? 0;
  const gifts = useGifts().data?.unopened ?? 0;
  const trades = useTrades().data?.waitingOnYou ?? 0;
  const unread = (mail?.unread ?? 0) + requests + gifts + trades;

  return (
    <header className="navbar">
      <div className="navbar__left">
        <button
          type="button"
          className="btn btn--small btn--plain navbar__guide"
          aria-label="Game guide"
          data-tip="Game guide"
          data-tip-pos="bottom"
          onClick={onOpenGuide}
        >
          <GuideIcon size={24} />
        </button>
        <NavLink to="/world" className="navbar__brand" aria-label="The World">
          <Logo />
          {unread > 0 && (
            <span
              className="nav-badge"
              aria-label={`${unread} new: notes, gifts, trades and friend requests`}
            >
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </NavLink>
      </div>
      {me && (
        <div className="navbar__me">
          <Coins amount={me.coins} className="coins--badge" />
          <span className="navbar__name">{me.displayName}</span>
          <button
            className="btn btn--small btn--plain navbar__logout"
            onClick={() =>
              logout.mutate(undefined, { onSettled: () => navigate("/login") })
            }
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
