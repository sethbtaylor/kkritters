// Friends in the park: the friend board (your friends and friend requests), the card you see
// when you walk up to another player, and the buttons that ask, say yes, say no or unfriend.
// The server decides what each tap does; these only show what it says back.
import { Link } from 'react-router';
import type { FriendStatus, ParkPlayerDTO } from '@kk/shared';
import { useFriendAction, useFriends } from '../api/hooks.ts';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { useLobbyChat } from '../lib/chat.ts';
import { ChallengeButton } from './SoccerInvites.tsx';
import { GiftIcon, HeartIcon, TradeIcon } from './Icons.tsx';
import { useToast } from './Toast.tsx';
import { ErrorBox, Loading } from './ui.tsx';

type Action = 'add' | 'accept' | 'remove';

const DONE: Record<FriendStatus, (name: string) => string> = {
  sent: (name) => `Friend request sent to ${name}!`,
  friends: (name) => `You and ${name} are friends now!`,
  received: (name) => `${name} wants to be friends.`,
  none: () => '',
};

/** The buttons for one player, depending on how you stand with them. */
export function FriendButtons({ player, small = false }: { player: ParkPlayerDTO; small?: boolean }) {
  const action = useFriendAction();
  const toast = useToast();
  const size = small ? 'btn--small' : '';

  const run = async (kind: Action, confirm?: string) => {
    if (confirm && !window.confirm(confirm)) return;
    try {
      const { friend } = await action.mutateAsync({ action: kind, userId: player.id });
      const line = DONE[friend](player.displayName);
      if (line) toast(line);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };
  const busy = action.isPending;

  switch (player.friend) {
    case 'none':
      return (
        <button className={`btn btn--berry ${size}`} disabled={busy} onClick={() => run('add')}>
          <HeartIcon size={18} /> Add friend
        </button>
      );
    case 'received':
      return (
        <span className="friend-buttons">
          <button className={`btn btn--mint ${size}`} disabled={busy} onClick={() => run('accept')}>
            Yes, be friends
          </button>
          <button className={`btn btn--plain ${size}`} disabled={busy} onClick={() => run('remove')}>
            No thanks
          </button>
        </span>
      );
    case 'sent':
      return (
        <span className="friend-buttons">
          <span className="muted">Waiting for {player.displayName} to say yes</span>
          <button className={`btn btn--plain ${size}`} disabled={busy} onClick={() => run('remove')}>
            Take it back
          </button>
        </span>
      );
    case 'friends':
      return (
        <button
          className={`btn btn--plain ${size}`}
          disabled={busy}
          onClick={() => run('remove', `Stop being friends with ${player.displayName}?`)}
        >
          Unfriend
        </button>
      );
  }
}

/** Walking up to someone in the park. */
export function PlayerCard({ player }: { player: ParkPlayerDTO }) {
  const online = useLobbyChat(false).online.some((p) => p.id === player.id);
  return (
    <div className="player-card">
      {player.pet && <PetAvatar speciesId={player.pet.speciesId} colorId={player.pet.colorId} outfit={player.pet.outfit} pose="idle" size={110} />}
      <p className="player-card__status">
        {player.friend === 'friends' ? (
          <>
            <HeartIcon size={18} /> You and {player.displayName} are friends.
          </>
        ) : player.friend === 'received' ? (
          `${player.displayName} wants to be friends!`
        ) : (
          `${player.displayName} has ${player.petCount} ${player.petCount === 1 ? 'pet' : 'pets'}.`
        )}
      </p>
      <div className="player-card__actions">
        <Link className="btn btn--sun" to={`/park/${player.id}`}>
          Visit their home
        </Link>
        <FriendButtons player={player} />
        <ChallengeButton userId={player.id} name={player.displayName} online={online} />
      </div>
    </div>
  );
}

/** The park's friend board. */
export function FriendsPanel() {
  const friends = useFriends();
  if (friends.isLoading) return <Loading />;
  if (friends.error || !friends.data) return <ErrorBox error={friends.error} />;
  const { incoming, outgoing, friends: list } = friends.data;

  return (
    <div className="friends">
      {incoming.length > 0 && (
        <section>
          <h3>Friend requests</h3>
          <FriendRows players={incoming} />
        </section>
      )}
      <section>
        <h3>Your friends</h3>
        {list.length ? (
          <FriendRows players={list} visit />
        ) : (
          <p className="muted">No friends yet. Walk up to someone in the park and tap Add friend!</p>
        )}
      </section>
      {outgoing.length > 0 && (
        <section>
          <h3>Waiting for an answer</h3>
          <FriendRows players={outgoing} />
        </section>
      )}
    </div>
  );
}

function FriendRows({ players, visit = false }: { players: ParkPlayerDTO[]; visit?: boolean }) {
  return (
    <ul className="friend-rows">
      {players.map((p) => (
        <li key={p.id} className="friend-row">
          <span className="friend-row__pet">
            {p.pet && <PetAvatar speciesId={p.pet.speciesId} colorId={p.pet.colorId} outfit={p.pet.outfit} pose="idle" size={48} />}
          </span>
          <strong className="friend-row__name">{p.displayName}</strong>
          <span className="friend-row__actions">
            {visit && (
              <>
                <Link className="btn btn--sun btn--small" to={`/park/${p.id}`}>
                  Visit
                </Link>
                <Link className="btn btn--berry btn--small" to={`/town/post_office?giftTo=${encodeURIComponent(p.id)}`} aria-label={`Send ${p.displayName} a gift`}>
                  <GiftIcon size={16} /> Gift
                </Link>
                <Link className="btn btn--mint btn--small" to={`/town/post_office?tradeWith=${encodeURIComponent(p.id)}`} aria-label={`Trade with ${p.displayName}`}>
                  <TradeIcon size={16} /> Trade
                </Link>
              </>
            )}
            <FriendButtons player={p} small />
          </span>
        </li>
      ))}
    </ul>
  );
}
