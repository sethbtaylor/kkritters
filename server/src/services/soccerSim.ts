// The physics of a 2-player Pet Soccer match, run on the server so neither browser decides
// where the ball goes. Same pitch, ball and goalies as the 1-player game in the browser
// (client games/soccer/SoccerGame.tsx), minus the computer's catch-up help: both pets run at
// the same speed. Seat 0 attacks the right goal, seat 1 the left.
import { SOCCER, type SoccerStateDTO } from '@kk/shared';

const { PL, PR, PT, PB, CX, CY, GOAL_HALF, GOAL_DEPTH, POST_R, BALL_R, PET_R, KEEPER_R, KEEPER_X } = SOCCER;
/** How close a pet's feet must be to the ball to kick it. */
const REACH = PET_R + BALL_R + 22;
const KEEPER_SPEED = 115;
const PLAYER_SPEED = 255;
const KICK_SPEED = 660;
const BALL_FRICTION = 1.15;
const BOUNCE = 0.7;
const GRAVITY = 1100;
export const COUNTDOWN = 3;
const GOAL_PAUSE = 2.2;
const FULL_TIME_PAUSE = 2.5;
/** A kick press stays "live" this long, so pressing just before reaching the ball still works. */
const KICK_BUFFER = 0.2;

export type Seat = 0 | 1;
type SimPhase = 'countdown' | 'play' | 'goal' | 'over';

interface Vec {
  x: number;
  y: number;
}
interface Runner extends Vec {
  vx: number;
  vy: number;
  facing: 1 | -1;
  /** Seconds left of the little hop after a kick. */
  kickT: number;
}

const ZERO: Vec = { x: 0, y: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const clampToPitch = (p: Vec): Vec => ({ x: clamp(p.x, PL + 14, PR - 14), y: clamp(p.y, PT + 6, PB - 4) });
const round1 = (n: number) => Math.round(n * 10) / 10;
const runner = (x: number, facing: 1 | -1): Runner => ({ x, y: CY, vx: 0, vy: 0, facing, kickT: 0 });

export class SoccerSim {
  readonly pets: [Runner, Runner] = [runner(0, 1), runner(0, -1)];
  /** Seat 0's goalie guards the left goal, seat 1's the right. */
  readonly keepers: [Runner, Runner] = [runner(PL + KEEPER_X, 1), runner(PR - KEEPER_X, -1)];
  readonly ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 };
  readonly score: [number, number] = [0, 0];
  phase: SimPhase = 'countdown';
  pause = COUNTDOWN;
  clock: number;
  scorer: Seat | null = null;
  /** True once full time is over and the pause after it has run out. */
  done = false;
  private want: [Vec, Vec] = [ZERO, ZERO];
  private kickBuffer = [0, 0];
  private kickAim: [Vec | null, Vec | null] = [null, null];

  constructor(matchSeconds: number) {
    this.clock = matchSeconds;
    this.kickoff(null);
  }

  /** Which way a player wants to run. Longer than 1 is cut down to 1. */
  setInput(seat: Seat, x: number, y: number) {
    const d = Math.hypot(x, y);
    this.want[seat] = d > 1 ? { x: x / d, y: y / d } : { x, y };
  }

  /** Kick toward `aim` (a point on the pitch), or the way you're running. */
  kick(seat: Seat, aim: Vec | null) {
    this.kickBuffer[seat] = KICK_BUFFER;
    this.kickAim[seat] = aim;
  }

  step(dt: number) {
    if (this.done) return;
    if (this.phase === 'countdown' || this.phase === 'goal') {
      this.pause -= dt;
      if (this.pause <= 0) {
        if (this.phase === 'goal') this.kickoff(this.scorer === 0 ? 1 : 0);
        this.phase = 'play';
        this.pause = 0;
      }
    } else if (this.phase === 'play') {
      this.clock -= dt;
      if (this.clock <= 0) {
        this.clock = 0;
        this.phase = 'over';
        this.pause = FULL_TIME_PAUSE;
      }
    } else {
      this.pause -= dt;
      if (this.pause <= 0) this.done = true;
    }

    const live = this.phase === 'play';
    const [a, b] = this.pets;
    this.steer(a, live ? this.want[0] : ZERO, dt);
    this.steer(b, live ? this.want[1] : ZERO, dt);
    this.separatePets();
    this.moveKeeper(this.keepers[0], PL, dt);
    this.moveKeeper(this.keepers[1], PR, dt);
    for (const p of this.pets) for (const k of this.keepers) this.shove(p, k);

    for (const seat of [0, 1] as const) {
      if (this.kickBuffer[seat]! <= 0) continue;
      if (live && this.playerKick(seat)) this.kickBuffer[seat] = 0;
      else this.kickBuffer[seat]! -= dt;
      if (this.kickBuffer[seat]! <= 0) this.kickAim[seat] = null;
    }

    // Small steps so a fast ball can't skip through a post or a pet.
    const { ball } = this;
    const steps = Math.max(1, Math.ceil((Math.hypot(ball.vx, ball.vy) * dt) / 6));
    for (let i = 0; i < steps; i++) this.stepBall(dt / steps);
    this.unpin(a);
    this.unpin(b);

    if (live && ball.x > PR + BALL_R) this.goal(0);
    else if (live && ball.x < PL - BALL_R) this.goal(1);
  }

  state(): SoccerStateDTO {
    const pet = (r: Runner): [number, number, number, number, number] => [
      round1(r.x),
      round1(r.y),
      r.facing,
      Math.hypot(r.vx, r.vy) > 30 ? 1 : 0,
      r.kickT > 0 ? 1 : 0,
    ];
    const { ball } = this;
    return {
      phase: this.phase,
      pause: round1(this.pause),
      clock: round1(this.clock),
      score: [this.score[0], this.score[1]],
      scorer: this.scorer,
      pets: [pet(this.pets[0]), pet(this.pets[1]), pet(this.keepers[0]), pet(this.keepers[1])],
      ball: [round1(ball.x), round1(ball.y), round1(ball.z), Math.round(ball.spin * 100) / 100],
    };
  }

  /** The side that just let a goal in starts a little closer to the ball. */
  private kickoff(conceded: Seat | null) {
    Object.assign(this.ball, { x: CX, y: CY, z: 0, vx: 0, vy: 0, vz: 0 });
    Object.assign(this.pets[0], { x: CX - (conceded === 0 ? 70 : 120), y: CY, vx: 0, vy: 0, facing: 1 });
    Object.assign(this.pets[1], { x: CX + (conceded === 1 ? 70 : 120), y: CY, vx: 0, vy: 0, facing: -1 });
    this.keepers[0].y = CY;
    this.keepers[1].y = CY;
  }

  private goal(seat: Seat) {
    this.score[seat]++;
    this.scorer = seat;
    this.phase = 'goal';
    this.pause = GOAL_PAUSE;
    this.kickBuffer = [0, 0];
  }

  private steer(b: Runner, want: Vec, dt: number) {
    const k = Math.min(1, 12 * dt);
    b.vx += (want.x * PLAYER_SPEED - b.vx) * k;
    b.vy += (want.y * PLAYER_SPEED - b.vy) * k;
    const p = clampToPitch({ x: b.x + b.vx * dt, y: b.y + b.vy * dt });
    if (p.x !== b.x + b.vx * dt) b.vx = 0;
    if (p.y !== b.y + b.vy * dt) b.vy = 0;
    b.x = p.x;
    b.y = p.y;
    if (Math.abs(b.vx) > 25) b.facing = b.vx > 0 ? 1 : -1;
    b.kickT = Math.max(0, b.kickT - dt);
  }

  private kickBall(b: Runner, dx: number, dy: number, power: number) {
    const { ball } = this;
    if (Math.hypot(ball.x - b.x, ball.y - b.y) > REACH || ball.z > 24) return false;
    const n = Math.hypot(dx, dy) || 1;
    ball.vx = (dx / n) * power + b.vx * 0.2;
    ball.vy = (dy / n) * power + b.vy * 0.2;
    // Kept low, so a pet or goalie in the way blocks it instead of it sailing over.
    ball.vz = 110;
    b.kickT = 0.22;
    return true;
  }

  private playerKick(seat: Seat) {
    const { ball } = this;
    const me = this.pets[seat];
    const aim = this.kickAim[seat];
    if (aim && Math.hypot(aim.x - ball.x, aim.y - ball.y) > 30) return this.kickBall(me, aim.x - ball.x, aim.y - ball.y, KICK_SPEED);
    const want = this.want[seat];
    let dx = want.x || want.y ? want.x : ball.x - me.x;
    let dy = want.x || want.y ? want.y : ball.y - me.y;
    const n = Math.hypot(dx, dy) || 1;
    dx /= n;
    dy /= n;
    // A little help: a kick that's roughly toward the goal bends toward its far side.
    const far = ball.y > CY + 8 ? -1 : ball.y < CY - 8 ? 1 : dy >= 0 ? 1 : -1;
    const gx = (seat === 0 ? PR + GOAL_DEPTH / 2 : PL - GOAL_DEPTH / 2) - ball.x;
    const gy = CY + far * GOAL_HALF * 0.55 - ball.y;
    const gn = Math.hypot(gx, gy) || 1;
    if ((dx * gx + dy * gy) / gn > 0.35) {
      dx = dx * 0.72 + (gx / gn) * 0.28;
      dy = dy * 0.72 + (gy / gn) * 0.28;
    }
    return this.kickBall(me, dx, dy, KICK_SPEED);
  }

  /** Running into the ball nudges it along (dribbling). Goalies are bouncier, to parry shots. */
  private bump(b: Runner, r: number = PET_R, bounce = 1.4) {
    const { ball } = this;
    if (ball.z > 18) return;
    const dx = ball.x - b.x;
    const dy = ball.y - b.y;
    const d = Math.hypot(dx, dy);
    const min = r + BALL_R;
    if (d >= min) return;
    const nx = d > 0.01 ? dx / d : b.facing;
    const ny = d > 0.01 ? dy / d : 0;
    ball.x = b.x + nx * min;
    ball.y = b.y + ny * min;
    const rel = (ball.vx - b.vx) * nx + (ball.vy - b.vy) * ny;
    if (rel < 0) {
      ball.vx -= nx * rel * bounce;
      ball.vy -= ny * rel * bounce;
    }
  }

  /** If the boards pushed the ball back into a pet, move the pet instead. */
  private unpin(b: Runner) {
    const { ball } = this;
    if (ball.z > 18) return;
    const dx = b.x - ball.x;
    const dy = b.y - ball.y;
    const d = Math.hypot(dx, dy);
    const min = PET_R + BALL_R;
    if (d >= min || d < 0.01) return;
    Object.assign(b, clampToPitch({ x: ball.x + (dx / d) * min, y: ball.y + (dy / d) * min }));
  }

  /** A goalie follows the ball along its line, and jumps to where a shot is heading. */
  private moveKeeper(k: Runner, lineX: number, dt: number) {
    const { ball } = this;
    let ty = CY + (ball.y - CY) * 0.7;
    if ((lineX - ball.x) * ball.vx > 0 && Math.abs(ball.vx) > 60) {
      const tt = (lineX - ball.x) / ball.vx;
      if (tt < 0.6) ty = ball.y + ball.vy * tt;
    }
    ty = clamp(ty, CY - GOAL_HALF + 8, CY + GOAL_HALF - 8);
    const dy = clamp(ty - k.y, -KEEPER_SPEED * dt, KEEPER_SPEED * dt);
    k.vy = dt > 0 ? dy / dt : 0;
    k.y += dy;
  }

  /** Pets can't walk through a goalie. */
  private shove(b: Runner, k: Runner) {
    const dx = b.x - k.x;
    const dy = b.y - k.y;
    const d = Math.hypot(dx, dy);
    const min = PET_R + KEEPER_R - 6;
    if (d >= min) return;
    const nx = d > 0.01 ? dx / d : k.facing;
    const ny = d > 0.01 ? dy / d : 0;
    Object.assign(b, clampToPitch({ x: k.x + nx * min, y: k.y + ny * min }));
  }

  private separatePets() {
    const [a, b] = this.pets;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const min = PET_R * 1.8;
    if (d >= min || d < 0.01) return;
    const push = (min - d) / 2;
    Object.assign(a, clampToPitch({ x: a.x - (dx / d) * push, y: a.y - (dy / d) * push }));
    Object.assign(b, clampToPitch({ x: b.x + (dx / d) * push, y: b.y + (dy / d) * push }));
  }

  private stepBall(h: number) {
    const { ball } = this;
    this.bump(this.pets[0]);
    this.bump(this.pets[1]);
    this.bump(this.keepers[0], KEEPER_R, 1.7);
    this.bump(this.keepers[1], KEEPER_R, 1.7);
    ball.x += ball.vx * h;
    ball.y += ball.vy * h;
    if (ball.z > 0 || ball.vz > 0) {
      ball.vz -= GRAVITY * h;
      ball.z += ball.vz * h;
      if (ball.z <= 0) {
        ball.z = 0;
        ball.vz = ball.vz < -90 ? -ball.vz * 0.45 : 0;
      }
    }
    const inNet = ball.x < PL || ball.x > PR;
    const f = Math.exp(-(inNet ? 5 : ball.z > 0 ? 0.35 : BALL_FRICTION) * h);
    ball.vx *= f;
    ball.vy *= f;

    if (inNet) {
      // The side and back nets catch it.
      const top = CY - GOAL_HALF + BALL_R;
      const bottom = CY + GOAL_HALF - BALL_R;
      if (ball.y < top) {
        ball.y = top;
        ball.vy = Math.abs(ball.vy) * 0.3;
      } else if (ball.y > bottom) {
        ball.y = bottom;
        ball.vy = -Math.abs(ball.vy) * 0.3;
      }
      if (ball.x < PL - GOAL_DEPTH + BALL_R) {
        ball.x = PL - GOAL_DEPTH + BALL_R;
        ball.vx = Math.abs(ball.vx) * 0.2;
      } else if (ball.x > PR + GOAL_DEPTH - BALL_R) {
        ball.x = PR + GOAL_DEPTH - BALL_R;
        ball.vx = -Math.abs(ball.vx) * 0.2;
      }
    } else {
      if (ball.y < PT + BALL_R) {
        ball.y = PT + BALL_R;
        ball.vy = Math.abs(ball.vy) * BOUNCE;
      } else if (ball.y > PB - BALL_R) {
        ball.y = PB - BALL_R;
        ball.vy = -Math.abs(ball.vy) * BOUNCE;
      }
      const offMouth = Math.abs(ball.y - CY) >= GOAL_HALF;
      if (offMouth && ball.x < PL + BALL_R) {
        ball.x = PL + BALL_R;
        ball.vx = Math.abs(ball.vx) * BOUNCE;
      } else if (offMouth && ball.x > PR - BALL_R) {
        ball.x = PR - BALL_R;
        ball.vx = -Math.abs(ball.vx) * BOUNCE;
      }
      // The pitch tilts gently away from the boards, so the ball never gets stuck against them.
      const edge = 26;
      const push = 260 * h;
      if (ball.y < PT + edge) ball.vy += push;
      else if (ball.y > PB - edge) ball.vy -= push;
      if (Math.abs(ball.y - CY) > GOAL_HALF + BALL_R) {
        if (ball.x < PL + edge) ball.vx += push;
        else if (ball.x > PR - edge) ball.vx -= push;
      }
    }

    for (const px of [PL, PR]) {
      for (const py of [CY - GOAL_HALF, CY + GOAL_HALF]) {
        const dx = ball.x - px;
        const dy = ball.y - py;
        const d = Math.hypot(dx, dy);
        const min = POST_R + BALL_R;
        if (d >= min || d < 0.001) continue;
        const nx = dx / d;
        const ny = dy / d;
        ball.x = px + nx * min;
        ball.y = py + ny * min;
        const vn = ball.vx * nx + ball.vy * ny;
        if (vn < 0) {
          ball.vx -= (1 + BOUNCE) * vn * nx;
          ball.vy -= (1 + BOUNCE) * vn * ny;
        }
      }
    }
    ball.spin += (ball.vx * h) / BALL_R;
  }
}
