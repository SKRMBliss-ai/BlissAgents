import React, { useState } from 'react';

const API = import.meta.env.PROD ? '/api/login' : 'http://localhost:3001/api/login';
const field = 'w-full rounded-lg bg-gray-950 border border-gray-700 px-3 py-2 text-sm text-white focus:outline-none focus:border-purple-400';

function Login({ onSignIn }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const signIn = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) return setError(data.error);
      onSignIn(data);
    } catch {
      setError('Could not sign in. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white font-sans p-6">
      <form onSubmit={signIn} className="mx-auto mt-24 max-w-sm space-y-4 rounded-2xl border border-gray-800 bg-gray-950/60 p-6">
        <h1 className="text-xl font-bold">Sign in</h1>
        <label className="block space-y-1 text-sm text-gray-300">
          <span>Username or email</span>
          <input type="text" autoComplete="username" autoCapitalize="none" required className={field} value={username} onChange={e => setUsername(e.target.value)} />
        </label>
        <label className="block space-y-1 text-sm text-gray-300">
          <span>Password</span>
          <input type="password" autoComplete="current-password" required className={field} value={password} onChange={e => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <button className="w-full rounded-lg bg-purple-500 hover:bg-purple-600 py-2 text-sm font-semibold">Sign in</button>
      </form>
    </div>
  );
}

export default Login;
