import { SessionPage } from './session-page';
import { useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';

function AccountPage() {
  const verify = location.pathname === '/verify';
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = verify ? {token: location.hash.slice(1)} : Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      const response = await fetch(verify ? '/api/verify' : '/api/register', {
        method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
      });
      const result = await response.json();
      setMessage(result.message);
      if (response.ok) form.reset();
    } catch {
      setMessage('BuySell could not be reached. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return <><h1>{verify ? 'Verify your email' : 'Create your account'}</h1>
    <form onSubmit={submit}>
      {!verify && <>
        <label>Name<input name="name" autoComplete="name" required /></label>
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" required /></label>
      </>}
      <button disabled={busy}>{verify ? 'Confirm verification' : 'Create account'}</button>
    </form><p role="status">{message}</p></>;
}
createRoot(document.getElementById('root')!).render(location.pathname === '/account' ? <SessionPage /> : <AccountPage />);
