// Player-to-player notes. Every note goes through the kid-safety filter and a per-hour limit.
import type { MailboxDTO, MailDTO, SendMailRequest } from '@kk/shared';
import { prisma } from '../db.ts';
import { getGameData } from '../gameData.ts';
import { clock, HOUR_MS } from '../lib/clock.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { findTextProblem } from '../lib/textFilter.ts';

const MAILBOX_SIZE = 100;
const withNames = { sender: { select: { displayName: true } }, recipient: { select: { displayName: true } } } as const;

export async function getMail(userId: string): Promise<MailboxDTO> {
  const [inbox, sent, unread] = await Promise.all([
    prisma.mailMessage.findMany({ where: { recipientId: userId }, include: withNames, orderBy: { createdAt: 'desc' }, take: MAILBOX_SIZE }),
    prisma.mailMessage.findMany({ where: { senderId: userId }, include: withNames, orderBy: { createdAt: 'desc' }, take: MAILBOX_SIZE }),
    prisma.mailMessage.count({ where: { recipientId: userId, readAt: null } }),
  ]);
  const toDTO = (m: (typeof inbox)[number], direction: MailDTO['direction']): MailDTO => ({
    id: m.id,
    direction,
    from: m.sender.displayName,
    to: m.recipient.displayName,
    subject: m.subject,
    body: m.body,
    read: !!m.readAt,
    createdAt: m.createdAt.toISOString(),
  });
  const messages = [...inbox.map((m) => toDTO(m, 'inbox')), ...sent.map((m) => toDTO(m, 'sent'))];
  messages.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { messages, unread };
}

export async function sendMail(senderId: string, input: SendMailRequest) {
  const { social } = getGameData();
  const problem = findTextProblem(input.subject, social) ?? findTextProblem(input.body, social);
  if (problem) throw badRequest(problem, 'blocked_text');

  const recipient = await prisma.user.findUnique({ where: { username: input.to.toLowerCase() }, select: { id: true } });
  if (!recipient) throw notFound("We couldn't find a player with that username.", 'recipient_not_found');
  if (recipient.id === senderId) throw badRequest("You can't send a note to yourself.", 'self_mail');

  // Count and create in one transaction so a burst of requests can't slip past the limit.
  return prisma.$transaction(async (tx) => {
    const now = clock.now();
    const recent = await tx.mailMessage.count({
      where: { senderId, createdAt: { gte: new Date(now.getTime() - HOUR_MS) } },
    });
    if (recent >= social.mailPerHour) {
      throw badRequest(`You can send ${social.mailPerHour} notes an hour. Try again a bit later!`, 'mail_rate_limited');
    }
    return tx.mailMessage.create({
      data: { senderId, recipientId: recipient.id, subject: input.subject, body: input.body, createdAt: now },
      select: { id: true },
    });
  });
}

export async function markMailRead(userId: string, messageId: string) {
  const { count } = await prisma.mailMessage.updateMany({
    where: { id: messageId, recipientId: userId, readAt: null },
    data: { readAt: clock.now() },
  });
  if (count === 0) {
    const exists = await prisma.mailMessage.findFirst({ where: { id: messageId, recipientId: userId }, select: { id: true } });
    if (!exists) throw notFound('That note is no longer in your mailbox.');
  }
  return { ok: true };
}
