import { describe, expect, it } from 'vitest';
import { getGameData } from '../src/gameData.ts';
import { clock, HOUR_MS } from '../src/lib/clock.ts';
import { findTextProblem } from '../src/lib/textFilter.ts';
import { getMail, markMailRead, sendMail } from '../src/services/mail.ts';
import { createPlayer } from './helpers.ts';

const note = (to: string, body = 'Want to visit my house later?') => ({ to, subject: 'Hi!', body });

describe('text filter', () => {
  const rules = () => getGameData().social;

  it('allows ordinary friendly messages, including words that contain a blocked word', () => {
    for (const ok of ['Hello there!', 'My class went to the park', 'Scunthorpe is a town', 'I passed my test', 'See you at 3pm']) {
      expect(findTextProblem(ok, rules())).toBeNull();
    }
  });

  it('blocks rude words, simple plurals and look-alike spellings', () => {
    for (const bad of ['you are a jerkoff', 'this is crap', 'SHIT happens', 'sh1t', 'what a bunch of craps']) {
      expect(findTextProblem(bad, rules())).toMatch(/kind/);
    }
  });

  it('blocks links, emails and phone numbers so kids do not share contact info', () => {
    expect(findTextProblem('go to www.example.com', rules())).toMatch(/links/);
    expect(findTextProblem('check coolgame.gg', rules())).toMatch(/links/);
    expect(findTextProblem('email me at kid@example.com', rules())).toMatch(/email/);
    expect(findTextProblem('call 555-123-4567', rules())).toMatch(/phone/);
  });
});

describe('mail', () => {
  it('delivers a note to the recipient inbox and the sender sent box, and tracks unread', async () => {
    const alice = await createPlayer('alice');
    const bob = await createPlayer('bob');
    await sendMail(alice.id, note('BOB'));

    const bobMail = await getMail(bob.id);
    expect(bobMail.unread).toBe(1);
    expect(bobMail.messages[0]).toMatchObject({ direction: 'inbox', from: 'alice', read: false });
    expect((await getMail(alice.id)).messages[0]).toMatchObject({ direction: 'sent', to: 'bob' });

    await markMailRead(bob.id, bobMail.messages[0]!.id);
    expect((await getMail(bob.id)).unread).toBe(0);
    // Only the recipient can mark it read.
    await expect(markMailRead(alice.id, bobMail.messages[0]!.id)).rejects.toMatchObject({ status: 404 });
  });

  it('refuses unknown players, yourself, and notes that fail the filter', async () => {
    const alice = await createPlayer('alice');
    await createPlayer('bob');
    await expect(sendMail(alice.id, note('nobody'))).rejects.toMatchObject({ code: 'recipient_not_found' });
    await expect(sendMail(alice.id, note('alice'))).rejects.toMatchObject({ code: 'self_mail' });
    await expect(sendMail(alice.id, note('bob', 'you are crap'))).rejects.toMatchObject({ code: 'blocked_text' });
    await expect(sendMail(alice.id, { to: 'bob', subject: 'my site www.example.com', body: 'hi' })).rejects.toMatchObject({
      code: 'blocked_text',
    });
  });

  it('limits how many notes a player can send per hour, even in a burst', async () => {
    const alice = await createPlayer('alice');
    await createPlayer('bob');
    const limit = getGameData().social.mailPerHour;
    const results = await Promise.allSettled(Array.from({ length: limit + 3 }, () => sendMail(alice.id, note('bob'))));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(limit);
    await expect(sendMail(alice.id, note('bob'))).rejects.toMatchObject({ code: 'mail_rate_limited' });

    clock.advance(HOUR_MS + 1000);
    await expect(sendMail(alice.id, note('bob'))).resolves.toBeTruthy();
  });
});
