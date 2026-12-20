// The game guide: pops up when the game loads (unless turned off) and from the Guide button
// in town. One page per thing to do, picked from the list on the left.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { PetAvatar } from '../art/PetAvatar.tsx';
import {
  BallIcon,
  CoinIcon,
  GuideIcon,
  HomeIcon,
  LeafIcon,
  MailIcon,
  PawIcon,
  ShopIcon,
  TownIcon,
  TreeIcon,
  TrophyIcon,
} from './Icons.tsx';
import { Modal } from './Modal.tsx';

const HIDE_KEY = 'kk:guide:hide';

/** Should the guide open by itself when the game starts? */
export function guideOnStart() {
  try {
    return localStorage.getItem(HIDE_KEY) !== '1';
  } catch {
    return true;
  }
}

function setGuideOnStart(show: boolean) {
  try {
    if (show) localStorage.removeItem(HIDE_KEY);
    else localStorage.setItem(HIDE_KEY, '1');
  } catch {
    // storage unavailable (private mode): nothing to remember
  }
}

interface Section {
  id: string;
  title: string;
  Icon: (p: { size?: number }) => ReactNode;
  color: string;
  intro: string;
  tips: ReactNode[];
}

const SECTIONS: Section[] = [
  {
    id: 'start',
    title: 'Getting around',
    Icon: TownIcon,
    color: 'var(--sky)',
    intro: 'Welcome to KKritters! You and your pet explore a little town full of shops, games and friends.',
    tips: [
      <>Walk with the <b>arrow keys</b> or <b>W A S D</b>. On a tablet, use the arrow buttons.</>,
      <>Walk into a building's <b>door</b> to go inside.</>,
      <>The buttons at the top of the map zip you <b>to town</b> or <b>home</b>, and open your <b>Bag</b> and <b>Daily challenges</b>.</>,
      <>The <b>book</b> button at the top left opens this guide any time.</>,
      <>The little map in the corner shows where you are.</>,
      <>Not sure what an icon means? Point at it with your mouse and it tells you.</>,
    ],
  },
  {
    id: 'pets',
    title: 'Your pets',
    Icon: PawIcon,
    color: 'var(--berry)',
    intro: 'Your pets have three bars that slowly go down. Keep them full and your pet stays happy!',
    tips: [
      <><b>Hunger:</b> feed them food. Open your Bag and press <b>Feed</b>, or click a bowl at home.</>,
      <><b>Happiness:</b> play with toys. Press <b>Play</b> in your Bag.</>,
      <><b>Health:</b> let them nap in a bed at home. If a pet gets sick, take them to <b>Dr. Pebble's Clinic</b>.</>,
      <>Want another friend? The <b>Adoption Center</b> has pets waiting for a home.</>,
      <>Dress up in the <b>Closet</b> at home. <b>Thread &amp; Thimble</b> sells hats, sweaters and shoes.</>,
    ],
  },
  {
    id: 'coins',
    title: 'Coins & shops',
    Icon: CoinIcon,
    color: 'var(--sun)',
    intro: 'Coins buy everything in town. Your coins are at the top of the screen.',
    tips: [
      <><b>Treat Trail:</b> snacks, toys and seeds.</>,
      <><b>Nook &amp; Nettle:</b> furniture, wallpaper, floors, garden patches and Puffhens.</>,
      <><b>Thread &amp; Thimble:</b> clothes. <b>The Ride Shop:</b> things to ride around town.</>,
      <>Earn coins from jobs, games, Daily challenges and the <b>Daily Spin</b> in the Arcade.</>,
    ],
  },
  {
    id: 'jobs',
    title: 'Jobs',
    Icon: ShopIcon,
    color: 'var(--tangerine)',
    intro: 'There are two ways to work: send your pet on a job, or work a shift yourself.',
    tips: [
      <>At the <b>Job Office</b>, send a pet to work. Short jobs pay a little (<b>Garden Helper</b>, 10 minutes, 15 coins). Long ones pay more (<b>Lighthouse Lookout</b>, 2 hours, 100 coins).</>,
      <>Your pet is away while working and comes back a bit hungry. Pick them up and get paid at the Job Office.</>,
      <>At <b>Toasty Paws Pizza</b>, bake pizzas in the ovens (don't burn them!) or ride around town delivering them.</>,
      <>At <b>Fizz Burrow</b>, mix the sodas customers ask for.</>,
    ],
  },
  {
    id: 'home',
    title: 'Your home',
    Icon: HomeIcon,
    color: 'var(--mint)',
    intro: 'Your home is yours to decorate. Walk your pet from room to room!',
    tips: [
      <>Press <b>Decorate</b> and drag furniture into the room. Drag it out to put it back in your Bag.</>,
      <>Walk through a <b>door</b> to go to the next room. While decorating, you can slide doors along the wall.</>,
      <>Click things in your room: lamps turn on, beds are for naps, and bowls are for eating.</>,
      <>Want a bigger home? The <b>Real Estate Office</b> sells the Sunny Cottage, Mushroom House, Sunset Ranch and Seaside Home.</>,
      <>The <b>Garage</b> is where you pick which ride waits outside.</>,
    ],
  },
  {
    id: 'farm',
    title: 'Farming',
    Icon: LeafIcon,
    color: 'var(--mint)',
    intro: 'Grow your own pet food in the Garden, and raise Puffhens at the Sunset Ranch.',
    tips: [
      <>Put a <b>Garden Patch</b> in your <b>Garden</b> room, then click it to plant seeds.</>,
      <><b>Carrot Seeds</b> grow in 2 minutes and <b>Moonberry Seeds</b> in 5. Click the patch again to pick them.</>,
      <>The <b>Sunset Ranch</b> has a <b>Barnyard</b>. Put <b>Puffhens</b> there and they wander around and lay eggs.</>,
      <>When a Puffhen has an egg ready, click it to collect the egg. Eggs make a yummy pet snack!</>,
    ],
  },
  {
    id: 'games',
    title: 'Sports & games',
    Icon: BallIcon,
    color: 'var(--berry)',
    intro: 'The Arcade is full of games that pay coins.',
    tips: [
      <><b>Pet Soccer:</b> score goals against the computer, or challenge a friend to a match.</>,
      <><b>Treat Match</b>, <b>Garden Dash</b> and <b>Animal Trivia</b> are quick rounds for coins.</>,
      <>Surf at the <b>Surf Shack</b> on the beach, or ski and snowboard at the <b>Ski Lodge</b>.</>,
      <>Each game has a daily coin limit, so try them all!</>,
      <>Spin the <b>Daily Spin</b> once a day for a prize.</>,
    ],
  },
  {
    id: 'fun',
    title: 'Fun in town',
    Icon: TreeIcon,
    color: 'var(--sky)',
    intro: "There's lots to see when you're not working.",
    tips: [
      <>Ride the <b>Ferris wheel</b> in the park.</>,
      <>Paint a picture at the <b>easel</b> in the park.</>,
      <>Walk along the <b>beach</b>, or zoom around on a ride from the Ride Shop.</>,
      <>Friends' homes are on the lots in <b>Maple Hollow</b>. Walk up to one to visit and look around inside.</>,
      <>Go through the <b>Farm Fields</b> gate in Sunny Acres to buy your own farm: plant rows, water them every hour, and build pens and barns for Puffhens.</>,
      <>Dress up for a theme and walk the runway at the <b>Fashion Show</b>.</>,
    ],
  },
  {
    id: 'friends',
    title: 'Friends',
    Icon: MailIcon,
    color: 'var(--grape)',
    intro: 'KKritters is more fun with friends!',
    tips: [
      <>Find friends on the <b>friend board</b> in the park.</>,
      <>At the <b>Post Office</b>, send notes and gifts, or trade items with a friend.</>,
      <>A number on the KKritters button means something new arrived for you.</>,
      <>Be kind! Everyone here is playing for fun.</>,
    ],
  },
  {
    id: 'challenges',
    title: 'Daily challenges',
    Icon: TrophyIcon,
    color: 'var(--sun)',
    intro: 'Every day there are new challenges with bonus coins.',
    tips: [
      <>Open them with the <b>trophy</b> button at the top of the map.</>,
      <>Finish one and the bonus coins are added to your coins right away.</>,
      <>New challenges arrive every day, so check back tomorrow!</>,
    ],
  },
];

export function GameGuide({ onClose }: { onClose: () => void }) {
  const [sectionId, setSectionId] = useState(SECTIONS[0]!.id);
  const [showOnStart, setShowOnStart] = useState(guideOnStart);
  const section = SECTIONS.find((s) => s.id === sectionId) ?? SECTIONS[0]!;
  const index = SECTIONS.indexOf(section);

  return (
    <Modal
      wide
      title={
        <span className="guide__title">
          <GuideIcon size={30} /> Game guide
        </span>
      }
      onClose={onClose}
      footer={
        <div className="guide__footer">
          <label className="guide__check">
            <input
              type="checkbox"
              checked={showOnStart}
              onChange={(e) => {
                setShowOnStart(e.target.checked);
                setGuideOnStart(e.target.checked);
              }}
            />
            Show this guide when I start
          </label>
          <button className="btn btn--sun" onClick={onClose}>
            Let's play!
          </button>
        </div>
      }
    >
      <div className="guide">
        <nav className="guide__nav" aria-label="Guide sections">
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              className={`guide__tab ${s.id === section.id ? 'is-active' : ''}`}
              style={{ '--guide-c': s.color } as CSSProperties}
              aria-current={s.id === section.id}
              onClick={() => setSectionId(s.id)}
            >
              <s.Icon size={22} />
              <span>{s.title}</span>
            </button>
          ))}
        </nav>

        <article className="guide__page" style={{ '--guide-c': section.color } as CSSProperties}>
          <header className="guide__page-head">
            <span className="guide__page-icon">
              <section.Icon size={40} />
            </span>
            <div>
              <h3>{section.title}</h3>
              <p>{section.intro}</p>
            </div>
          </header>
          <ul className="guide__tips">
            {section.tips.map((tip, i) => (
              <li key={i}>
                <span className="guide__num">{i + 1}</span>
                <span>{tip}</span>
              </li>
            ))}
          </ul>
          {index === 0 && (
            <div className="guide__mascot" aria-hidden>
              <PetAvatar speciesId="puffhen" colorId="cream" pose="hop" mood="happy" size={64} />
            </div>
          )}
          <div className="guide__pager">
            <button className="btn btn--small btn--plain" disabled={index === 0} onClick={() => setSectionId(SECTIONS[index - 1]!.id)}>
              Back
            </button>
            <span className="muted">
              {index + 1} of {SECTIONS.length}
            </span>
            <button
              className="btn btn--small btn--sky"
              disabled={index === SECTIONS.length - 1}
              onClick={() => setSectionId(SECTIONS[index + 1]!.id)}
            >
              Next
            </button>
          </div>
        </article>
      </div>
    </Modal>
  );
}
