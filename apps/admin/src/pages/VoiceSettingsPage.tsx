import { FormEvent, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, KeyRound, LogOut, Mic, ShieldAlert, Trash2 } from 'lucide-react';
import {
  bootstrapFirstAdmin,
  clearAdminVoiceSettings,
  fetchAdminBootstrapStatus,
  fetchAdminVoiceSettings,
  getAdminAccessToken,
  loginAdmin,
  saveAdminVoiceSettings,
  setAdminAccessToken,
} from '../services/api';

export function VoiceSettingsPage() {
  const queryClient = useQueryClient();
  const [hasToken, setHasToken] = useState(() => Boolean(getAdminAccessToken()));

  // Auth form state
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Groq key form state
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const bootstrapQuery = useQuery({
    queryKey: ['admin-bootstrap-status'],
    queryFn: fetchAdminBootstrapStatus,
    enabled: !hasToken,
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-voice-settings'],
    queryFn: fetchAdminVoiceSettings,
    enabled: hasToken,
    retry: false,
  });

  useEffect(() => {
    if (settingsQuery.isError && !getAdminAccessToken()) {
      setHasToken(false);
    }
  }, [settingsQuery.isError]);

  const needsSetup = bootstrapQuery.data?.needsAdminSetup ?? false;

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      if (needsSetup) {
        await bootstrapFirstAdmin({
          name: name.trim(),
          phone: identifier.trim(),
          email: email.trim() || undefined,
          password,
        });
      } else {
        const trimmed = identifier.trim();
        await loginAdmin({
          ...(trimmed.includes('@') ? { email: trimmed } : { phone: trimmed }),
          password,
        });
      }
      setHasToken(true);
      setPassword('');
      void queryClient.invalidateQueries({ queryKey: ['admin-voice-settings'] });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveKey = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    if (apiKeyInput.trim().length < 10) {
      setErrorMsg('Enter a valid Groq API key (e.g. gsk_...).');
      return;
    }

    setSaving(true);
    try {
      const updated = await saveAdminVoiceSettings(apiKeyInput.trim());
      setApiKeyInput('');
      queryClient.setQueryData(['admin-voice-settings'], updated);
      setStatusMsg('Saved Android Speech-to-Text Groq API key securely.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Groq API key.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setSaving(true);
    try {
      const updated = await clearAdminVoiceSettings();
      queryClient.setQueryData(['admin-voice-settings'], updated);
      setStatusMsg('Cleared Admin Groq API key.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to clear Groq API key.');
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = () => {
    setAdminAccessToken(null);
    setHasToken(false);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const settings = settingsQuery.data;

  return (
    <div className="space-y-6 max-w-2xl">
      <header>
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-payme-text flex items-center gap-2">
              <Mic className="w-6 h-6 text-payme-orange" />
              Android Voice Speech-to-Text (Groq)
            </h2>
            <p className="text-sm text-payme-muted mt-1">
              Set the default Groq API key used exclusively for Android audio speech-to-text when a merchant has not configured their own Groq key. Web browser speech stays unchanged.
            </p>
          </div>
          {hasToken ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-[#DCECE2] bg-white text-payme-text hover:bg-payme-bg"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          ) : null}
        </div>
      </header>

      {!hasToken ? (
        <section className="bg-payme-surface rounded-xl p-6 border border-[#DCECE2] border-t-4 border-t-payme-orange space-y-4">
          <div>
            <h3 className="text-lg font-bold text-payme-text">
              {needsSetup ? 'Create First Admin Account' : 'Admin Sign In Required'}
            </h3>
            <p className="text-xs text-payme-muted mt-1">
              {needsSetup
                ? 'No admin user exists yet. Create the initial Super Admin account to manage platform settings.'
                : 'Sign in with an ADMIN or SUPER_ADMIN account to configure the Android Groq API key.'}
            </p>
          </div>

          {authError ? (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {authError}
            </div>
          ) : null}

          <form onSubmit={handleAuthSubmit} className="space-y-3">
            {needsSetup ? (
              <div>
                <label className="block text-xs font-semibold text-payme-text mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Platform Admin"
                  className="w-full px-3 py-2 rounded-lg border border-[#DCECE2] bg-payme-bg text-sm"
                />
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-semibold text-payme-text mb-1">
                {needsSetup ? 'Mobile Number (+91 / 10 digits)' : 'Mobile Number or Email'}
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={needsSetup ? '9876543210' : '9876543210 or admin@payme.in'}
                className="w-full px-3 py-2 rounded-lg border border-[#DCECE2] bg-payme-bg text-sm"
              />
            </div>

            {needsSetup ? (
              <div>
                <label className="block text-xs font-semibold text-payme-text mb-1">
                  Email (optional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@payme.in"
                  className="w-full px-3 py-2 rounded-lg border border-[#DCECE2] bg-payme-bg text-sm"
                />
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-semibold text-payme-text mb-1">Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full px-3 py-2 rounded-lg border border-[#DCECE2] bg-payme-bg text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="px-4 py-2.5 rounded-lg bg-payme-primary text-white text-sm font-semibold hover:bg-payme-secondary disabled:opacity-50"
            >
              {authLoading
                ? 'Please wait...'
                : needsSetup
                  ? 'Create Super Admin & Continue'
                  : 'Sign In to Admin'}
            </button>
          </form>
        </section>
      ) : (
        <section className="bg-payme-surface rounded-xl p-6 border border-[#DCECE2] border-t-4 border-t-payme-primary space-y-5">
          <div className="flex items-start justify-between gap-4 p-4 rounded-lg bg-payme-bg border border-[#DCECE2]">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {settings?.configured ? (
                  <CheckCircle2 className="w-5 h-5 text-payme-accent" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-payme-orange" />
                )}
                <span className="font-semibold text-sm text-payme-text">
                  {settingsQuery.isLoading
                    ? 'Checking Admin Groq configuration...'
                    : settings?.configured
                      ? `Active Admin Key: ${settings.maskedKey}`
                      : 'Admin Groq API Key Not Set'}
                </span>
              </div>
              <p className="text-xs text-payme-muted">
                Scope: <strong>Android devices only</strong> (Whisper `whisper-large-v3-turbo`).
                {settings?.updatedAt
                  ? ` · Updated ${new Date(settings.updatedAt).toLocaleString('en-IN')}`
                  : ''}
              </p>
              {!settings?.configured && settings?.envFallbackConfigured ? (
                <p className="text-xs text-payme-accent font-medium">
                  Server environment STT fallback key is active.
                </p>
              ) : null}
            </div>
          </div>

          {statusMsg ? (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800">
              {statusMsg}
            </div>
          ) : null}
          {errorMsg ? (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700">
              {errorMsg}
            </div>
          ) : null}

          <form onSubmit={handleSaveKey} className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-sm font-semibold text-payme-text">
                  Groq API Key (Android Speech-to-Text)
                </label>
                <a
                  href="https://console.groq.com/keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-payme-orangeDark hover:underline"
                >
                  Get Groq API Key
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-payme-muted absolute left-3 top-3" />
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="gsk_..."
                  autoComplete="off"
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-[#DCECE2] bg-payme-bg text-sm font-mono"
                />
              </div>
              <p className="text-xs text-payme-muted mt-1.5">
                Encrypted with AES-256-GCM before storing in PostgreSQL. If an individual merchant enters their own Groq key in app Settings, their account uses their own key first.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2.5 rounded-lg bg-payme-primary text-white text-sm font-semibold hover:bg-payme-secondary disabled:opacity-50"
              >
                {saving ? 'Saving...' : settings?.configured ? 'Update Admin Groq Key' : 'Save Admin Groq Key'}
              </button>

              {settings?.configured ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleClearKey()}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-payme-orangeSoft text-payme-orangeDark border border-payme-orange/40 text-sm font-semibold hover:bg-orange-100 disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  Clear Admin Key
                </button>
              ) : null}
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
