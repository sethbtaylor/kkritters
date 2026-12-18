import { useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { registerSchema } from '@kk/shared';
import { useCatalog, useLogin, useRegister } from '../api/hooks.ts';
import { BirthdayPicker, type BirthdayDraft } from '../components/BirthdayPicker.tsx';
import { PetAvatar } from '../art/PetAvatar.tsx';
import { ErrorBox, Logo } from '../components/ui.tsx';

function AuthLayout({ children }: { children: ReactNode }) {
  const { data: catalog } = useCatalog();
  // A little parade of pets in random colors.
  const parade = useMemo(() => {
    if (!catalog) return [];
    const colors = catalog.colors;
    return catalog.species.slice(0, 3).map((s, i) => ({
      speciesId: s.id,
      colorId: colors[(i * 3 + Math.floor(Math.random() * colors.length)) % colors.length]!.id,
    }));
  }, [catalog]);

  return (
    <div className="auth">
      <div className="auth__hero">
        <Logo size="lg" />
        <p className="auth__tagline">{catalog?.game.tagline}</p>
        <div className="auth__parade">
          {parade.map((p, i) => (
            <PetAvatar key={p.speciesId} {...p} mood="happy" size={110} className={`parade-${i}`} />
          ))}
        </div>
      </div>
      {children}
    </div>
  );
}

export function LoginPage() {
  const login = useLogin();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate({ username, password });
  };

  return (
    <AuthLayout>
      <form className="card auth-card" onSubmit={submit}>
        <h1>Welcome back!</h1>
        <label className="field">
          <span>Username</span>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {login.error && <ErrorBox error={login.error} />}
        <button className="btn btn--sun btn--big" disabled={login.isPending}>
          {login.isPending ? 'Logging in...' : "Let's go!"}
        </button>
        <p className="auth-card__switch">
          Got an invite code? <Link to="/register">Join here</Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const register = useRegister();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ username: '', password: '', inviteCode: params.get('invite') ?? '' });
  const [birthday, setBirthday] = useState<BirthdayDraft>({ month: '', day: '' });
  const [problem, setProblem] = useState<string | null>(null);

  const set = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!birthday.month || !birthday.day) {
      setProblem('Pick your birthday (month and day).');
      return;
    }
    const parsed = registerSchema.safeParse({ ...form, birthday });
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? 'Please check the form.');
      return;
    }
    setProblem(null);
    register.mutate(parsed.data);
  };

  return (
    <AuthLayout>
      <form className="card auth-card" onSubmit={submit}>
        <h1>Join the fun!</h1>
        <label className="field">
          <span>Invite code</span>
          <input
            value={form.inviteCode}
            onChange={set('inviteCode')}
            placeholder="ABCD-EFGH"
            autoComplete="off"
            className="field__code"
            required
          />
        </label>
        <label className="field">
          <span>Pick a username</span>
          <input value={form.username} onChange={set('username')} autoComplete="username" required />
          <small>3-20 letters, numbers or _</small>
        </label>
        <label className="field">
          <span>Pick a password</span>
          <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" required />
          <small>At least 8 characters</small>
        </label>
        <div className="field">
          <span>Your birthday</span>
          <BirthdayPicker value={birthday} onChange={setBirthday} />
          <small>Just the month and day. You get a birthday present on the day!</small>
        </div>
        {(problem || register.error) && <ErrorBox error={problem ? new Error(problem) : register.error} />}
        <button className="btn btn--mint btn--big" disabled={register.isPending}>
          {register.isPending ? 'Creating account...' : 'Create my account'}
        </button>
        <p className="auth-card__switch">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
