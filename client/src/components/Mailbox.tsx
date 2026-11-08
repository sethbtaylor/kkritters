import { useState, type FormEvent } from 'react';
import type { MailDTO } from '@kk/shared';
import { useFriends, useMail, useMarkMailRead, useSendMail } from '../api/hooks.ts';
import { useToast } from './Toast.tsx';
import { ErrorBox, Loading } from './ui.tsx';

type Box = MailDTO['direction'];

/** Read and send notes. Opened from the counter in the town's Post Office. */
export function Mailbox() {
  const mail = useMail();
  const requests = useFriends().data?.incoming.length ?? 0;
  const send = useSendMail();
  const mark = useMarkMailRead();
  const toast = useToast();
  const [box, setBox] = useState<Box>('inbox');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  if (mail.isLoading) return <Loading />;
  if (mail.error || !mail.data) return <ErrorBox error={mail.error} />;
  const { messages, unread } = mail.data;
  const shown = messages.filter((m) => m.direction === box);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send.mutate(
      { to, subject, body },
      {
        onSuccess: () => {
          toast(`Note sent to ${to}!`);
          setTo('');
          setSubject('');
          setBody('');
        },
      },
    );
  };

  const toggle = (message: MailDTO) => {
    setOpen((id) => (id === message.id ? null : message.id));
    if (message.direction === 'inbox' && !message.read) mark.mutate(message.id);
  };

  return (
    <>
      <p className="muted">Send a friendly note to someone in your game group. Be kind!</p>
      {requests > 0 && (
        <p className="mail-friend-note">
          {requests === 1 ? 'Someone wants' : `${requests} players want`} to be your friend! Answer at the friend board in the park.
        </p>
      )}
      <div className="mail-layout">
        <form className="card mail-compose" onSubmit={submit}>
          <h2>Write a note</h2>
          <label>
            Player username
            <input value={to} onChange={(e) => setTo(e.target.value)} minLength={3} maxLength={20} autoComplete="off" required />
          </label>
          <label>
            Subject
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={60} required />
          </label>
          <label>
            Message
            <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={5} required />
          </label>
          {send.error && <ErrorBox error={send.error} />}
          <button className="btn btn--sun" disabled={send.isPending}>
            {send.isPending ? 'Sending...' : 'Send note'}
          </button>
        </form>
        <section className="card mail-list">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={box === 'inbox'} className={`tab ${box === 'inbox' ? 'is-active' : ''}`} onClick={() => setBox('inbox')}>
              Inbox{unread > 0 && ` (${unread})`}
            </button>
            <button role="tab" aria-selected={box === 'sent'} className={`tab ${box === 'sent' ? 'is-active' : ''}`} onClick={() => setBox('sent')}>
              Sent
            </button>
          </div>
          {shown.length ? (
            shown.map((message) => (
              <article className={`mail-message ${box === 'inbox' && !message.read ? 'is-unread' : ''}`} key={message.id}>
                <button className="mail-message__head" onClick={() => toggle(message)} aria-expanded={open === message.id}>
                  <strong>{message.subject}</strong>
                  <span>{box === 'inbox' ? `From ${message.from}` : `To ${message.to}`}</span>
                  <small>{new Date(message.createdAt).toLocaleString()}</small>
                </button>
                {open === message.id && <p className="mail-message__body">{message.body}</p>}
              </article>
            ))
          ) : (
            <p className="muted">{box === 'inbox' ? 'Your mailbox is empty.' : "You haven't sent any notes yet."}</p>
          )}
        </section>
      </div>
    </>
  );
}
