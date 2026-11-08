// The Park chat box: everyone who is playing can talk here in real time.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { LobbyChat } from '../lib/chat.ts';

const STATUS_LINE = {
  connecting: 'Connecting...',
  live: '',
  offline: 'Chat is offline. Try reloading the page.',
};

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function ChatPanel({ chat, meId }: { chat: LobbyChat; meId: string | undefined }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Stay scrolled to the newest message, unless you scrolled up to read older ones.
  const stuck = useRef(true);
  useEffect(() => {
    const el = listRef.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    const reason = await chat.send(text);
    setSending(false);
    setProblem(reason);
    if (!reason) {
      setText('');
      stuck.current = true;
    }
    inputRef.current?.focus();
  };

  const names = chat.online.map((p) => p.displayName).join(', ');

  return (
    <section className="chat card" aria-label="Park chat">
      <header className="chat__head">
        <h2>Park chat</h2>
        <span className="chat__online" title={names}>
          <span className={`chat__dot chat__dot--${chat.status}`} aria-hidden />
          {chat.status === 'live' ? `${chat.online.length} here: ${names}` : STATUS_LINE[chat.status]}
        </span>
      </header>

      <ol
        className="chat__list"
        ref={listRef}
        aria-live="polite"
        onScroll={(e) => {
          const el = e.currentTarget;
          stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
        }}
      >
        {chat.messages.length === 0 && <li className="chat__empty muted">No one has said anything yet. Say hi!</li>}
        {chat.messages.map((m) => (
          <li key={m.id} className={`chat__msg${m.userId === meId ? ' chat__msg--me' : ''}`}>
            <span className="chat__who">{m.displayName}</span>
            <span className="chat__text">{m.text}</span>
            <time className="chat__time" dateTime={m.sentAt}>
              {timeOf(m.sentAt)}
            </time>
          </li>
        ))}
      </ol>

      <form className="chat__form" onSubmit={submit}>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (problem) setProblem(null);
          }}
          maxLength={chat.maxLength}
          placeholder="Say something nice..."
          aria-label="Chat message"
          disabled={chat.status !== 'live'}
          autoComplete="off"
        />
        <button className="btn btn--sun" type="submit" disabled={chat.status !== 'live' || sending || !text.trim()}>
          Send
        </button>
      </form>
      {problem && (
        <p className="chat__problem" role="alert">
          {problem}
        </p>
      )}
      <p className="chat__rules muted">Be kind! No links, emails or phone numbers.</p>
    </section>
  );
}
