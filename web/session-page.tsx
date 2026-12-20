import { useEffect, useState } from 'react';

interface Session {device_label: string; created_at: string; last_seen_at: string}

export function SessionPage() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [message, setMessage] = useState('Loading sessions…');
  async function load() {
    try {
      const response = await fetch('/api/me/sessions');
      if (!response.ok) throw Error(response.status === 401 ? 'Sign-in required.' : 'Sessions unavailable.');
      const data = await response.json();
      setSessions(data.sessions);
      setMessage('');
    } catch (error) {
      setSessions([]);
      setMessage(error instanceof Error ? error.message : 'Sessions unavailable.');
    }
  }
  useEffect(() => { void load(); }, []);
  async function logout() {
    try {
      const result = await fetch('/api/me/logout', {method: 'POST'});
      if (!result.ok && result.status !== 401) throw Error();
      await load();
    } catch {
      setMessage('Could not confirm sign-out. Try again.');
    }
  }
  return <><h1>My browser sessions</h1><p role="status">{message}</p>
    <ul>{sessions.map((session,i) => <li key={i}><strong>{session.device_label}</strong><br />
      Signed in {new Date(session.created_at).toLocaleString()}<br />
      Last used {new Date(session.last_seen_at).toLocaleString()}</li>)}</ul>
    {sessions.length > 0 && <button onClick={logout}>Sign out of this browser</button>}
  </>;
}
